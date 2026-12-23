import crypto from 'crypto';
import fs from 'fs';
import path from 'path';
import type { Request, Response, NextFunction } from 'express';
import { config } from './config';
import { findUser, StoredUser } from './users';
import { idleMinutes } from './serverSettings';
import { audit } from './audit';

// Un cookie par espace : plusieurs espaces sur la même machine (ports différents) ne se déconnectent pas l'un l'autre
export const COOKIE_NAME = `q3_session_${config.structure}`;

/**
 * Sessions enregistrées côté serveur : une déconnexion (ou un compte désactivé,
 * un mot de passe changé) rend le cookie immédiatement inutilisable, même s'il a été volé.
 */
interface SessionRecord {
  login: string;
  version: number;
  expiresAt: number;
  createdAt: number;
  ip: string;
  /** Dernière activité réelle de l'utilisateur (les vérifications automatiques en arrière-plan ne comptent pas) */
  lastSeen?: number;
}

const sessionsFile = () => path.join(config.dataDir, 'sessions.json');
let sessions: Record<string, SessionRecord> = {};
let loaded = false;
let lastPersist = 0;

function load() {
  if (loaded) return;
  loaded = true;
  try {
    sessions = JSON.parse(fs.readFileSync(sessionsFile(), 'utf8'));
  } catch {
    sessions = {};
  }
}

function persist() {
  const now = Date.now();
  for (const [id, s] of Object.entries(sessions)) if (s.expiresAt < now) delete sessions[id];
  fs.mkdirSync(config.dataDir, { recursive: true });
  const tmp = sessionsFile() + '.tmp';
  fs.writeFileSync(tmp, JSON.stringify(sessions), { mode: 0o600 });
  fs.renameSync(tmp, sessionsFile());
}

// L'identifiant de session est stocké haché : une fuite du fichier ne permet pas d'usurper une session.
const hashId = (id: string) => crypto.createHash('sha256').update(id).digest('hex');
const sign = (data: string) => crypto.createHmac('sha256', config.sessionSecret).update(data).digest('base64url');

const cookieOptions = () => ({
  httpOnly: true,
  secure: config.secureCookies,
  sameSite: 'strict' as const,
  path: '/',
});

export function createSessionCookie(req: Request, res: Response, user: StoredUser) {
  load();
  const id = crypto.randomBytes(32).toString('base64url');
  sessions[hashId(id)] = {
    login: user.login,
    version: user.sessionVersion,
    expiresAt: Date.now() + config.sessionHours * 3600_000,
    createdAt: Date.now(),
    lastSeen: Date.now(),
    ip: req.ip || '',
  };
  persist();
  res.cookie(COOKIE_NAME, `${id}.${sign(id)}`, { ...cookieOptions(), maxAge: config.sessionHours * 3600_000 });
}

function parseCookies(header?: string): Record<string, string> {
  const out: Record<string, string> = {};
  (header || '').split(';').forEach((part) => {
    const i = part.indexOf('=');
    if (i > 0) {
      try {
        out[part.slice(0, i).trim()] = decodeURIComponent(part.slice(i + 1).trim());
      } catch {
        /* cookie mal formé : ignoré */
      }
    }
  });
  return out;
}

function sessionIdFromRequest(req: Request): string | null {
  const raw = parseCookies(req.headers.cookie)[COOKIE_NAME];
  if (!raw) return null;
  const [id, sig] = raw.split('.');
  if (!id || !sig) return null;
  const expected = Buffer.from(sign(id));
  const actual = Buffer.from(sig);
  if (expected.length !== actual.length || !crypto.timingSafeEqual(expected, actual)) return null;
  return id;
}

export function destroySession(req: Request, res: Response) {
  load();
  const id = sessionIdFromRequest(req);
  if (id && sessions[hashId(id)]) {
    delete sessions[hashId(id)];
    persist();
  }
  res.clearCookie(COOKIE_NAME, cookieOptions());
}

/** Ferme toutes les sessions d'un utilisateur (mot de passe changé, compte désactivé…). */
export function destroyUserSessions(login: string) {
  load();
  for (const [id, s] of Object.entries(sessions)) if (s.login === login) delete sessions[id];
  persist();
}

export function getSessionUser(req: Request): StoredUser | null {
  load();
  const id = sessionIdFromRequest(req);
  if (!id) return null;
  const record = sessions[hashId(id)];
  if (!record || record.expiresAt < Date.now()) return null;
  const now = Date.now();
  // Déconnexion automatique après la durée d'inactivité réglée par l'administrateur (30 min par défaut)
  if (now - (record.lastSeen || record.createdAt) > idleMinutes() * 60_000) {
    delete sessions[hashId(id)];
    persist();
    audit({ login: record.login, action: 'session.expiree_inactivite', ip: req.ip });
    return null;
  }
  const user = findUser(record.login);
  if (!user || user.disabled || user.sessionVersion !== record.version) return null;
  // Les relevés automatiques (synchronisation toutes les 4 s) portent X-Q3-Poll et ne prolongent pas la session
  if (req.get('X-Q3-Poll') !== '1') {
    record.lastSeen = now;
    if (now - lastPersist > 60_000) {
      lastPersist = now;
      persist();
    }
  }
  return user;
}

declare global {
  // eslint-disable-next-line @typescript-eslint/no-namespace
  namespace Express {
    interface Request {
      user?: StoredUser;
    }
  }
}

/** Le compte doit-il encore activer la double authentification avant d'accéder aux données ? */
export const mustSetup2fa = (user: StoredUser) => config.require2fa && !user.totpSecret;

const SETUP_ALLOWED = new Set(['/api/me', '/api/logout', '/api/2fa/setup', '/api/2fa/enable']);

/** Bloque toute requête non authentifiée : 401 pour l'API, redirection vers /login pour les pages. */
export function requireAuth(req: Request, res: Response, next: NextFunction) {
  const user = getSessionUser(req);
  if (!user) {
    if (req.path.startsWith('/api/')) {
      res.status(401).json({ error: 'Non authentifié' });
    } else {
      res.redirect('/login');
    }
    return;
  }
  // Double authentification obligatoire et pas encore activée : seules les pages et l'activation sont accessibles
  if (mustSetup2fa(user) && req.path.startsWith('/api/') && !SETUP_ALLOWED.has(req.path)) {
    res.status(403).json({ error: 'Activez la double authentification pour continuer.', need2faSetup: true });
    return;
  }
  req.user = user;
  next();
}

/** Protection CSRF : les requêtes qui modifient des données doivent porter cet en-tête (impossible à forger cross-site). */
export function requireCsrfHeader(req: Request, res: Response, next: NextFunction) {
  if (req.method !== 'GET' && req.method !== 'HEAD' && req.get('X-Q3-Request') !== '1') {
    res.status(403).json({ error: 'Requête refusée' });
    return;
  }
  next();
}
