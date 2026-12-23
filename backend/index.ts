import crypto from 'crypto';
import fs from 'fs';
import path from 'path';
import express, { Request, Response, NextFunction } from 'express';
import { config } from './config';
import { installSafety } from './safety';
import { LOGIN_PAGE, RESET_PAGE } from './loginPage';
import { passerellePublicRouter, passerelleRouter } from './passerelle';
import { adminAccountsRouter, publicAccountsRouter, SETUP_CODE } from './accounts';
import { filesRouter } from './files';
import { documentsRouter } from './documents';
import { aiRouter } from './aiSynthesis';
import { clientsRouter } from './clients';
import { initCrypto } from './crypto';
import { migrateRibs } from './dossiers';
import { audit, readAudit } from './audit';
import { filterEntriesForUser, mergeIncomingForUser } from './storeAccess';
import { esignRouter } from './esign';
import { importBddRouter } from './importBdd';
import { pennylaneRouter } from './pennylane';
import { agoRouter } from './ago';
import { runRelanceCloture, startRelanceScheduler } from './relanceCloture';
import { posteOf, seesAll } from './access';
import { getServerSettings, idleMinutes, saveServerSettings } from './serverSettings';
import { onboardingRouter } from './onboarding';
import { ticketsRouter, viderTickets } from './tickets';
import { completerGrille, tempsRouter, viderTemps } from './temps';
import { agendaRouter } from './agenda';
import { silaeRouter } from './silae';
import { sitesAdminRouter, sitesPublicRouter } from './sites';
import { appelsPublicRouter, appelsRouter } from './appels';
import { rechercheRouter } from './recherche';
import {
  createSessionCookie,
  destroySession,
  destroyUserSessions,
  getSessionUser,
  mustSetup2fa,
  requireAuth,
  requireCsrfHeader,
} from './session';
import { generateTotpSecret, totpUri, verifyTotp } from './totp';
import {
  ADMIN_ONLY_KEYS,
  MAX_VALUE_BYTES,
  getEntriesSince,
  getEntryValue,
  getRevision,
  isSharedKey,
  loadStore,
  setEntry,
} from './store';
import {
  DUMMY_HASH,
  findUser,
  hashPassword,
  loadUsers,
  saveUsers,
  validatePasswordStrength,
  verifyPassword,
} from './users';

loadStore();
initCrypto();
migrateRibs();
startRelanceScheduler();

installSafety();
const app = express();
app.disable('x-powered-by');
if (config.trustProxy) app.set('trust proxy', 1);

// ─── En-têtes de sécurité ────────────────────────────────────────────────────
const CSP = [
  "default-src 'self'",
  "script-src 'self'",
  "style-src 'self' 'unsafe-inline' https://fonts.googleapis.com",
  "font-src 'self' https://fonts.gstatic.com",
  "img-src 'self' data: blob:",
  "connect-src 'self' https://recherche-entreprises.api.gouv.fr https://api-adresse.data.gouv.fr https://login.microsoftonline.com https://graph.microsoft.com",
  "frame-src https://login.microsoftonline.com blob:",
  "frame-ancestors 'none'",
  "base-uri 'self'",
  "form-action 'self'",
  "object-src 'none'",
].join('; ');

app.use((req, res, next) => {
  res.setHeader('X-Content-Type-Options', 'nosniff');
  res.setHeader('X-Frame-Options', 'DENY');
  res.setHeader('Referrer-Policy', 'same-origin');
  res.setHeader('X-Robots-Tag', 'noindex, nofollow');
  res.setHeader('Permissions-Policy', 'microphone=(self), camera=(), geolocation=()');
  // Isole la fenêtre du site des autres onglets (les fenêtres de connexion Microsoft restent possibles)
  res.setHeader('Cross-Origin-Opener-Policy', 'same-origin-allow-popups');
  if (config.isProd) {
    res.setHeader('Strict-Transport-Security', 'max-age=31536000; includeSubDomains');
    res.setHeader('Content-Security-Policy', CSP);
  }
  next();
});

// ─── Anti force brute sur la connexion ──────────────────────────────────────
const attempts = new Map<string, { count: number; resetAt: number }>();
const WINDOW_MS = 15 * 60_000;

function tooManyAttempts(key: string, max: number) {
  const now = Date.now();
  const a = attempts.get(key);
  if (!a || a.resetAt < now) return false;
  return a.count >= max;
}
function recordFailure(key: string) {
  const now = Date.now();
  const a = attempts.get(key);
  if (!a || a.resetAt < now) attempts.set(key, { count: 1, resetAt: now + WINDOW_MS });
  else a.count += 1;
}
setInterval(() => {
  const now = Date.now();
  for (const [k, v] of attempts) if (v.resetAt < now) attempts.delete(k);
}, 60_000).unref();

// ─── Routes publiques ───────────────────────────────────────────────────────
// Logo du cabinet : public, car il est affiché dans les e-mails reçus par les clients
// Logo personnalisé (déposé par un administrateur dans les paramètres) prioritaire sur le logo livré
const LOGO_TYPES: Record<string, string> = { png: 'image/png', jpg: 'image/jpeg', webp: 'image/webp' };
const brandingDir = () => path.join(config.dataDir, 'branding');
// Deux logos : Q3 Expertise (« logo ») et la structure paie Q3 Social (« logo-social »)
type LogoKind = 'logo' | 'logo-social';
const logoKind = (v: unknown): LogoKind => (v === 'social' ? 'logo-social' : 'logo');
function currentLogoFile(kind: LogoKind = 'logo'): { file: string; type: string } | null {
  for (const [ext, type] of Object.entries(LOGO_TYPES)) {
    const file = path.join(brandingDir(), `${kind}.${ext}`);
    if (fs.existsSync(file)) return { file, type };
  }
  const bundled = path.resolve(config.isProd ? 'dist' : 'frontend/public', kind === 'logo' ? 'logo-q3.png' : 'logo-social.png');
  return fs.existsSync(bundled) ? { file: bundled, type: 'image/png' } : null;
}
function detectImageExt(buf: Buffer): string | null {
  if (buf.subarray(0, 8).equals(Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]))) return 'png';
  if (buf[0] === 0xff && buf[1] === 0xd8 && buf[2] === 0xff) return 'jpg';
  if (buf.subarray(0, 4).toString('latin1') === 'RIFF' && buf.subarray(8, 12).toString('latin1') === 'WEBP') return 'webp';
  return null;
}

for (const [route, kind] of [['/logo-q3.png', 'logo'], ['/logo-social.png', 'logo-social']] as const) {
  app.get(route, (_req, res) => {
    const logo = currentLogoFile(kind);
    if (!logo) return res.status(404).end();
    res.setHeader('Cache-Control', 'public, max-age=3600');
    res.type(logo.type);
    res.sendFile(logo.file);
  });
}

app.get('/healthz', (_req, res) => {
  res.type('text').send('ok');
});

function sendAccessPage(res: Response, html: string) {
  const nonce = crypto.randomBytes(16).toString('base64');
  if (config.isProd) {
    res.setHeader('Content-Security-Policy', CSP.replace("script-src 'self'", `script-src 'self' 'nonce-${nonce}'`));
  }
  res.setHeader('Cache-Control', 'no-store');
  // Nom et logo de l'espace (Q3 Expertise, Q3 Social, Consulting) sur la page de connexion
  const nom = config.structureNom.replace(/[<>&"]/g, '');
  const page = html
    .replace(/— Q3 Expertise<\/title>/, `— ${nom}</title>`)
    .replace('src="/logo-q3.png" alt="Q3 Expertise"', `src="${config.structure === 'social' ? '/logo-social.png' : '/logo-q3.png'}" alt="${nom}"`)
    .replace('Espace interne —', `${nom} — espace interne,`);
  res.type('html').send(page.replace('<script>', `<script nonce="${nonce}">`));
}

app.get('/login', (req, res) => {
  if (getSessionUser(req)) return res.redirect('/');
  sendAccessPage(res, LOGIN_PAGE);
});

// Lien d'activation / de réinitialisation du mot de passe
app.get('/reset', (_req, res) => {
  res.setHeader('Referrer-Policy', 'no-referrer');
  sendAccessPage(res, RESET_PAGE);
});

// Formulaires des sites internet du cabinet (sans connexion, clé par site, limite par IP)
app.use('/public', sitesPublicRouter());
app.use('/public', appelsPublicRouter());
// Messages signés des autres espaces (Q3 Expertise / Q3 Social / Consulting)
app.use('/passerelle', passerellePublicRouter());

// Corps JSON limité à 1 Mo avant connexion ; seule l'écriture de la base (après connexion) accepte 10 Mo
const jsonSmall = express.json({ limit: '1mb' });
app.use('/api', (req, res, next) => (req.method === 'PUT' && req.path.startsWith('/store/') ? next() : jsonSmall(req, res, next)), requireCsrfHeader);

// Création du premier compte, mot de passe oublié, liens de réinitialisation (sans connexion)
app.use(
  '/api',
  publicAccountsRouter((req, key, max) => {
    const k = `${key}:${req.ip}`;
    if (tooManyAttempts(k, max)) return true;
    recordFailure(k);
    return false;
  }),
);

app.post('/api/login', (req, res) => {
  const login = String(req.body?.login || '').trim().toLowerCase();
  const password = String(req.body?.password || '');
  const ipKey = `ip:${req.ip}`;
  const loginKey = `login:${login}:${req.ip}`;

  if (tooManyAttempts(ipKey, 20) || tooManyAttempts(loginKey, 5)) {
    return res.status(429).json({ error: 'Trop de tentatives. Réessayez dans 15 minutes.' });
  }

  const user = findUser(login);
  const ok = verifyPassword(password, user?.passwordHash || DUMMY_HASH) && !!user && !user.disabled;
  if (!ok || !user) {
    recordFailure(ipKey);
    recordFailure(loginKey);
    console.warn(`[auth] échec de connexion pour "${login}" depuis ${req.ip}`);
    audit({ login: login.slice(0, 120) || '(vide)', action: 'connexion.echec', ip: req.ip });
    return res.status(401).json({ error: 'Identifiants incorrects.' });
  }

  // Double authentification : le mot de passe seul ne suffit pas
  if (user.totpSecret) {
    const code = String(req.body?.code || '');
    if (!code) return res.status(401).json({ need2fa: true, error: 'Saisissez le code à 6 chiffres de votre application.' });
    if (!verifyTotp(user.totpSecret, code, user.login)) {
      recordFailure(ipKey);
      recordFailure(loginKey);
      console.warn(`[auth] code de double authentification invalide pour "${login}" depuis ${req.ip}`);
      audit({ login: user.login, action: 'connexion.echec_2fa', ip: req.ip });
      return res.status(401).json({ need2fa: true, error: 'Code incorrect ou expiré.' });
    }
  }

  attempts.delete(loginKey);
  createSessionCookie(req, res, user);
  console.log(`[auth] connexion de ${user.login} depuis ${req.ip}`);
  audit({ login: user.login, action: 'connexion', ip: req.ip });
  res.json({ ok: true });
});

app.post('/api/logout', (req, res) => {
  const u = getSessionUser(req);
  if (u) audit({ login: u.login, action: 'deconnexion', ip: req.ip });
  destroySession(req, res);
  res.json({ ok: true });
});

// ─── Tout ce qui suit exige une session valide ──────────────────────────────
app.use(requireAuth);

// ─── Limite de requêtes par session (anti-abus / extraction massive) ────────
const apiHits = new Map<string, { count: number; resetAt: number }>();
app.use('/api', (req, res, next) => {
  const key = req.user!.login;
  const now = Date.now();
  const h = apiHits.get(key);
  if (!h || h.resetAt < now) apiHits.set(key, { count: 1, resetAt: now + 60_000 });
  else if (++h.count > 600) return res.status(429).json({ error: 'Trop de requêtes, patientez une minute.' });
  next();
});


app.get('/api/me', (req, res) => {
  const u = req.user!;
  res.setHeader('Cache-Control', 'no-store');
  res.json({
    login: u.login,
    profileId: u.profileId,
    role: u.role,
    poste: posteOf(u),
    seesAll: seesAll(u),
    idleMinutes: idleMinutes(),
    twoFactorEnabled: Boolean(u.totpSecret),
    twoFactorRequired: mustSetup2fa(u),
    // Pour les administrateurs : demandes « mot de passe oublié » en attente
    pendingPasswordRequests: u.role === 'admin' ? loadUsers().filter((x) => x.resetRequestedAt).length : 0,
    // Espace de ce serveur et liens vers les autres (adresses publiques seulement)
    espace: {
      structure: config.structure,
      nom: config.structureNom,
      autres: config.espaces.filter((e) => e.structure !== config.structure).map((e) => ({ structure: e.structure, nom: e.nom, url: e.url })),
      passerelle: Boolean(config.passerelleSecret),
    },
  });
});

app.post('/api/password', (req, res) => {
  const current = String(req.body?.current || '');
  const next = String(req.body?.next || '');
  const users = loadUsers();
  const user = users.find((u) => u.login === req.user!.login);
  if (!user || !verifyPassword(current, user.passwordHash)) {
    return res.status(400).json({ error: 'Mot de passe actuel incorrect.' });
  }
  const weak = validatePasswordStrength(next);
  if (weak) return res.status(400).json({ error: weak });
  user.passwordHash = hashPassword(next);
  user.sessionVersion += 1;
  saveUsers(users);
  destroyUserSessions(user.login);
  createSessionCookie(req, res, user);
  res.json({ ok: true });
});

// ─── Double authentification (activation par l'utilisateur lui-même) ────────
app.post('/api/2fa/setup', (req, res) => {
  const users = loadUsers();
  const user = users.find((u) => u.login === req.user!.login)!;
  if (user.totpSecret) return res.status(400).json({ error: 'La double authentification est déjà active.' });
  // Mot de passe redemandé : une session volée ne peut pas verrouiller le compte de son titulaire
  if (!verifyPassword(String(req.body?.password || ''), user.passwordHash)) {
    return res.status(400).json({ error: 'Mot de passe incorrect.' });
  }
  user.pendingTotpSecret = generateTotpSecret();
  saveUsers(users);
  res.setHeader('Cache-Control', 'no-store');
  res.json({ secret: user.pendingTotpSecret, uri: totpUri(user.pendingTotpSecret, user.login) });
});

app.post('/api/2fa/enable', (req, res) => {
  const users = loadUsers();
  const user = users.find((u) => u.login === req.user!.login)!;
  if (!user.pendingTotpSecret) return res.status(400).json({ error: 'Recommencez l’activation.' });
  if (!verifyTotp(user.pendingTotpSecret, String(req.body?.code || ''), user.login)) {
    return res.status(400).json({ error: 'Code incorrect : vérifiez l’heure de votre téléphone et réessayez.' });
  }
  user.totpSecret = user.pendingTotpSecret;
  delete user.pendingTotpSecret;
  user.sessionVersion += 1; // les autres sessions (sans 2FA) sont fermées
  saveUsers(users);
  destroyUserSessions(user.login);
  createSessionCookie(req, res, user);
  console.log(`[auth] double authentification activée pour ${user.login}`);
  res.json({ ok: true });
});

app.get('/api/store', (req, res) => {
  const since = Number(req.query.since) || 0;
  res.setHeader('Cache-Control', 'no-store');
  const entries = since >= getRevision() ? {} : getEntriesSince(since);
  res.json({ rev: getRevision(), entries: filterEntriesForUser(entries, req.user!) });
});

app.put('/api/store/:key', express.json({ limit: MAX_VALUE_BYTES + 1024 }), (req, res) => {
  const key = req.params.key;
  if (!isSharedKey(key)) return res.status(404).json({ error: 'Clé inconnue' });
  if (ADMIN_ONLY_KEYS.has(key) && req.user!.role !== 'admin') {
    return res.status(403).json({ error: 'Modification réservée aux experts-comptables (administrateurs).' });
  }
  const value = req.body?.value;
  if (value !== null && typeof value !== 'string') return res.status(400).json({ error: 'Valeur invalide' });
  if (typeof value === 'string' && value.length > MAX_VALUE_BYTES) {
    return res.status(413).json({ error: 'Données trop volumineuses' });
  }
  const base = Number(req.get('X-Q3-Base-Rev'));
  // Après une remise à zéro, un onglet resté ouvert ne doit pas renvoyer les anciens dossiers
  const resetRev = Number((getServerSettings() as any).resetRev) || 0;
  if (resetRev && RESET_KEYS.includes(key) && !(base >= resetRev)) {
    return res.status(409).json({ error: 'La base a été remise à zéro : page rechargée avec les nouvelles données.' });
  }
  let stored = value;
  try {
    stored = mergeIncomingForUser(key, value, req.user!, Number.isSafeInteger(base) && base >= 0 ? base : undefined);
  } catch {
    return res.status(400).json({ error: 'Données illisibles' });
  }
  const rev = setEntry(key, stored, req.user!.login);
  res.json({ rev });
});

app.put(
  '/api/branding/logo',
  express.raw({ type: () => true, limit: 2 * 1024 * 1024 }),
  (req, res) => {
    if (req.user!.role !== 'admin') return res.status(403).json({ error: 'Réservé aux administrateurs.' });
    const buf = req.body as Buffer;
    const ext = Buffer.isBuffer(buf) ? detectImageExt(buf) : null;
    if (!ext) return res.status(400).json({ error: 'Format non reconnu : utilisez une image PNG, JPG ou WEBP.' });
    const kind = logoKind(req.query.kind);
    fs.mkdirSync(brandingDir(), { recursive: true });
    for (const e of Object.keys(LOGO_TYPES)) fs.rmSync(path.join(brandingDir(), `${kind}.${e}`), { force: true });
    fs.writeFileSync(path.join(brandingDir(), `${kind}.${ext}`), buf);
    console.log(`[branding] ${kind} remplacé par ${req.user!.login}`);
    res.json({ ok: true });
  },
);

app.delete('/api/branding/logo', (req, res) => {
  if (req.user!.role !== 'admin') return res.status(403).json({ error: 'Réservé aux administrateurs.' });
  const kind = logoKind(req.query.kind);
  for (const e of Object.keys(LOGO_TYPES)) fs.rmSync(path.join(brandingDir(), `${kind}.${e}`), { force: true });
  res.json({ ok: true });
});

// Activité de l'utilisateur sans enregistrement (saisie longue, lecture) : prolonge la session
app.post('/api/ping', (_req, res) => res.json({ ok: true }));

/** Événements constatés dans le navigateur (e-mail réellement envoyé, export) : ajoutés au journal d'audit. */
const CLIENT_EVENTS = new Set(['mail.envoi', 'mail.preparation', 'export.excel', 'export.pdf', 'export.csv', 'export.code']);
app.post('/api/audit/event', (req, res) => {
  const action = String(req.body?.action || '');
  if (!CLIENT_EVENTS.has(action)) return res.status(400).json({ error: 'Événement inconnu' });
  const dossier = Number(req.body?.dossier);
  audit({
    login: req.user!.login,
    action,
    dossier: Number.isSafeInteger(dossier) ? dossier : undefined,
    detail: String(req.body?.detail || '').slice(0, 300),
    ip: req.ip,
  });
  res.json({ ok: true });
});

// ─── Administration : journal d'audit et sécurité ───────────────────────────
app.get('/api/admin/audit', (req, res) => {
  if (req.user!.role !== 'admin') return res.status(403).json({ error: 'Réservé aux administrateurs.' });
  res.setHeader('Cache-Control', 'no-store');
  res.json(
    readAudit({
      limit: Math.min(Number(req.query.limit) || 300, 2000),
      dossier: req.query.dossier ? String(req.query.dossier) : undefined,
      login: req.query.login ? String(req.query.login) : undefined,
      action: req.query.action ? String(req.query.action) : undefined,
      q: req.query.q ? String(req.query.q).slice(0, 100) : undefined,
      du: /^\d{4}-\d{2}-\d{2}$/.test(String(req.query.du || '')) ? String(req.query.du) : undefined,
      au: /^\d{4}-\d{2}-\d{2}$/.test(String(req.query.au || '')) ? String(req.query.au) : undefined,
    }),
  );
});
app.get('/api/admin/security', (req, res) => {
  if (req.user!.role !== 'admin') return res.status(403).json({ error: 'Réservé aux administrateurs.' });
  res.json({ idleMinutes: idleMinutes() });
});
app.put('/api/admin/security', (req, res) => {
  if (req.user!.role !== 'admin') return res.status(403).json({ error: 'Réservé aux administrateurs.' });
  const n = Math.round(Number(req.body?.idleMinutes));
  if (!Number.isFinite(n) || n < 5 || n > 480) return res.status(400).json({ error: 'Durée entre 5 et 480 minutes.' });
  saveServerSettings({ ...getServerSettings(), idleMinutes: n });
  audit({ login: req.user!.login, action: 'parametres.securite', detail: `inactivité ${n} min` });
  res.json({ idleMinutes: n });
});

/**
 * Remise à zéro des clients et prospects (administrateurs, phrase de confirmation exigée) : seul le client test reste ;
 * tickets, temps, file d'e-mails et pièces suivies sont vidés. Comptes, réglages, modèles et fichiers GED sont conservés,
 * et une copie complète est faite avant dans DATA_DIR/backups/avant-remise-a-zero-<date>/.
 */
const RESET_KEYS = ['q3_prospects_crm_v8', 'q3_clients_docs_v1', 'q3_mail_queue'];
app.post('/api/admin/remise-a-zero', (req, res) => {
  if (req.user!.role !== 'admin') return res.status(403).json({ error: 'Réservé aux administrateurs.' });
  if (req.body?.confirmation !== 'REMISE A ZERO') return res.status(400).json({ error: 'Phrase de confirmation incorrecte.' });
  const dir = path.join(config.dataDir, 'backups', `avant-remise-a-zero-${new Date().toISOString().replace(/[:.]/g, '-')}`);
  fs.mkdirSync(dir, { recursive: true });
  for (const f of ['crm-data.json', 'tickets.json', 'temps.json']) {
    if (fs.existsSync(path.join(config.dataDir, f))) fs.copyFileSync(path.join(config.dataDir, f), path.join(dir, f));
  }
  const login = req.user!.login;
  const tests = (JSON.parse(getEntryValue('q3_prospects_crm_v8') || '[]') as any[]).filter((p) => p?.isTestClient);
  const resetRev = setEntry('q3_prospects_crm_v8', JSON.stringify(tests), login);
  const docs = JSON.parse(getEntryValue('q3_clients_docs_v1') || '{}');
  setEntry('q3_clients_docs_v1', JSON.stringify(Object.fromEntries(tests.filter((p) => docs[p.id]).map((p) => [p.id, docs[p.id]]))), login);
  setEntry('q3_mail_queue', '[]', login);
  setEntry('q3_outlook_folders_created_log', null, login);
  viderTickets();
  viderTemps();
  saveServerSettings({ ...getServerSettings(), resetRev } as any);
  audit({ login, action: 'base.remise_a_zero', detail: `sauvegarde : ${path.basename(dir)}`, ip: req.ip });
  res.json({ ok: true, sauvegarde: path.relative(config.dataDir, dir) });
});

/** Relances avant clôture : vérification immédiate (sinon automatique toutes les heures). */
app.post('/api/admin/relance-cloture/run', (req, res) => {
  if (req.user!.role !== 'admin') return res.status(403).json({ error: 'Réservé aux administrateurs.' });
  res.json({ ajoutees: runRelanceCloture() });
});

app.use('/api/files', filesRouter());
app.use('/api/documents', documentsRouter());
app.use('/api/ai', aiRouter());
app.use('/api/onboarding', onboardingRouter());
app.use('/api/clients/import', importBddRouter());
app.use('/api/pennylane', pennylaneRouter());
app.use('/api/ago', agoRouter());
app.use('/api/clients', clientsRouter());
app.use('/api/esign', esignRouter());
app.use('/api/tickets', ticketsRouter());
completerGrille();
app.use('/api/temps', tempsRouter());
app.use('/api/passerelle', passerelleRouter());
app.use('/api/silae', silaeRouter());
app.use('/api/sites', sitesAdminRouter());
app.use('/api/appels', appelsRouter());
app.use('/api/recherche', rechercheRouter());
app.use('/api/agenda', agendaRouter());
app.use('/api/admin/users', adminAccountsRouter());

app.use('/api', (_req, res) => {
  res.status(404).json({ error: 'Introuvable' });
});

// ─── Application React ──────────────────────────────────────────────────────
async function mountFrontend() {
  if (!config.isProd) {
    const { createServer } = await import('vite');
    const vite = await createServer({ server: { middlewareMode: true }, appType: 'spa' });
    app.use(vite.middlewares);
    return;
  }
  const dist = path.resolve('dist');
  if (!fs.existsSync(path.join(dist, 'index.html'))) {
    console.error('[server] dossier dist/ introuvable : lancez "npm run build" avant "npm start".');
    process.exit(1);
  }
  app.use(express.static(dist, { index: false, maxAge: '7d', immutable: true }));
  app.get('*', (_req, res) => {
    res.setHeader('Cache-Control', 'no-store');
    res.sendFile(path.join(dist, 'index.html'));
  });
}

app.use((err: any, _req: Request, res: Response, _next: NextFunction) => {
  if (err?.type === 'entity.too.large') return res.status(413).json({ error: 'Données trop volumineuses' });
  // Corps de requête illisible (JSON mal formé…) : erreur du client, pas du serveur
  if (err?.type === 'entity.parse.failed' || err?.status === 400) return res.status(400).json({ error: 'Requête invalide' });
  console.error('[server] erreur', err);
  if (res.headersSent) return res.end();
  // Pas de détail technique renvoyé au navigateur (il reste dans le journal du serveur)
  res.status(500).json({ error: 'Erreur interne du serveur' });
});

mountFrontend().then(() => {
  app.listen(config.port, process.env.CODESPACES ? '127.0.0.1' : '0.0.0.0', () => {
    const count = loadUsers().length;
    console.log(`[server] Q3 Expertise CRM démarré sur le port ${config.port} (${config.isProd ? 'production' : 'développement'})`);
    if (count === 0) {
      console.warn('[server] Aucun compte : ouvrez le site, la page de connexion propose de créer le compte administrateur.');
      console.warn(`[server] Code de démarrage à saisir : ${SETUP_CODE}`);
    }
  });
});
