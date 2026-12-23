import crypto from 'crypto';
import express, { Request, Response, Router } from 'express';
import { destroyUserSessions, createSessionCookie } from './session';
import { hashPassword, loadUsers, Poste, Role, saveUsers, StoredUser, validatePasswordStrength } from './users';
import { audit } from './audit';
import { posteOf } from './access';

const POSTES: Poste[] = ['expert', 'chef_mission', 'collaborateur'];
const asPoste = (v: unknown): Poste | undefined => (POSTES.includes(v as Poste) ? (v as Poste) : undefined);
/** Au moins un administrateur actif doit toujours rester. */
const activeAdmins = (users: StoredUser[]) => users.filter((u) => u.role === 'admin' && !u.disabled && u.passwordHash).length;

/**
 * Gestion des comptes sans terminal :
 * - premier lancement : création du compte administrateur depuis la page de connexion ;
 * - « Mot de passe oublié » : la demande est transmise aux administrateurs ;
 * - liens d'activation / de réinitialisation (à usage unique, durée limitée) ;
 * - gestion des comptes par les administrateurs dans Paramètres.
 */

/** Code exigé pour créer le premier compte : sans lui, le premier visiteur du site deviendrait administrateur. */
export const SETUP_CODE = process.env.SETUP_TOKEN || crypto.randomBytes(5).toString('hex');
const INVITE_HOURS = 72;
const RESET_HOURS = 24;

const sha256 = (v: string) => crypto.createHash('sha256').update(v).digest('hex');
const isEmail = (v: string) => /^[^@\s]{1,64}@[^@\s]{1,190}\.[a-z]{2,}$/i.test(v);

/** Génère un lien à usage unique ; seule son empreinte est conservée. */
function issueResetToken(user: StoredUser, hours: number): string {
  const token = crypto.randomBytes(32).toString('base64url');
  user.resetTokenHash = sha256(token);
  user.resetTokenExpiresAt = Date.now() + hours * 3600_000;
  return token;
}

function findByToken(users: StoredUser[], token: string): StoredUser | undefined {
  if (!/^[A-Za-z0-9_-]{40,60}$/.test(token)) return undefined;
  const h = sha256(token);
  return users.find(
    (u) =>
      u.resetTokenHash &&
      u.resetTokenHash.length === h.length &&
      crypto.timingSafeEqual(Buffer.from(u.resetTokenHash), Buffer.from(h)) &&
      (u.resetTokenExpiresAt || 0) > Date.now(),
  );
}

// ─── Routes publiques (avant connexion) ─────────────────────────────────────
export function publicAccountsRouter(isLimited: (req: Request, key: string, max: number) => boolean): Router {
  const r = express.Router();

  r.get('/setup-status', (_req, res) => {
    res.setHeader('Cache-Control', 'no-store');
    res.json({ needsSetup: loadUsers().length === 0 });
  });

  /** Premier lancement uniquement : création du compte administrateur. */
  r.post('/setup', (req, res) => {
    const users = loadUsers();
    if (users.length > 0) return res.status(403).json({ error: 'Le site est déjà configuré.' });
    const code = String(req.body?.code || '').trim();
    if (code.length !== SETUP_CODE.length || !crypto.timingSafeEqual(Buffer.from(code), Buffer.from(SETUP_CODE))) {
      return res.status(403).json({ error: 'Code de démarrage invalide (voir le journal du serveur, ou SETUP_TOKEN du fichier .env).' });
    }
    const login = String(req.body?.login || '').trim().toLowerCase();
    const password = String(req.body?.password || '');
    if (!isEmail(login)) return res.status(400).json({ error: 'Adresse e-mail invalide.' });
    const weak = validatePasswordStrength(password);
    if (weak) return res.status(400).json({ error: weak });
    const user: StoredUser = {
      login,
      profileId: String(req.body?.profileId || 'sbouzyarsit').replace(/[^a-z0-9_-]/gi, '').slice(0, 40) || 'admin',
      role: 'admin',
      poste: 'expert',
      passwordHash: hashPassword(password),
      sessionVersion: 1,
      createdAt: new Date().toISOString(),
    };
    saveUsers([user]);
    console.log(`[auth] compte administrateur initial créé : ${login}`);
    createSessionCookie(req, res, user);
    res.json({ ok: true });
  });

  /** « Mot de passe oublié » : réponse identique que le compte existe ou non. */
  r.post('/password-forgot', (req, res) => {
    if (isLimited(req, 'forgot', 10)) return res.status(429).json({ error: 'Trop de demandes, réessayez plus tard.' });
    const login = String(req.body?.login || '').trim().toLowerCase();
    const users = loadUsers();
    const user = users.find((u) => u.login === login && !u.disabled);
    if (user) {
      user.resetRequestedAt = new Date().toISOString();
      saveUsers(users);
      console.log(`[auth] demande de mot de passe oublié pour ${login}`);
    }
    res.json({
      ok: true,
      message:
        'Si ce compte existe, votre demande a été transmise à l’administrateur du cabinet. Il vous enverra un lien pour choisir un nouveau mot de passe.',
    });
  });

  /** Vérifie un lien d'activation / de réinitialisation. */
  r.post('/password-reset/check', (req, res) => {
    if (isLimited(req, 'reset', 30)) return res.status(429).json({ error: 'Trop de tentatives.' });
    const user = findByToken(loadUsers(), String(req.body?.token || ''));
    if (!user) return res.status(400).json({ error: 'Lien invalide ou expiré. Demandez-en un nouveau à l’administrateur.' });
    res.json({ login: user.login });
  });

  /** Choix du nouveau mot de passe à partir du lien. */
  r.post('/password-reset', (req, res) => {
    if (isLimited(req, 'reset', 30)) return res.status(429).json({ error: 'Trop de tentatives.' });
    const users = loadUsers();
    const user = findByToken(users, String(req.body?.token || ''));
    if (!user) return res.status(400).json({ error: 'Lien invalide ou expiré. Demandez-en un nouveau à l’administrateur.' });
    const password = String(req.body?.password || '');
    const weak = validatePasswordStrength(password);
    if (weak) return res.status(400).json({ error: weak });
    user.passwordHash = hashPassword(password);
    user.sessionVersion += 1;
    delete user.resetTokenHash;
    delete user.resetTokenExpiresAt;
    delete user.resetRequestedAt;
    saveUsers(users);
    destroyUserSessions(user.login);
    console.log(`[auth] mot de passe défini via lien pour ${user.login}`);
    // La double authentification reste exigée à la connexion : on ne crée pas de session ici.
    res.json({ ok: true });
  });

  return r;
}

// ─── Routes administrateur ──────────────────────────────────────────────────
const publicView = (u: StoredUser) => ({
  login: u.login,
  profileId: u.profileId,
  role: u.role,
  poste: posteOf(u),
  disabled: Boolean(u.disabled),
  twoFactorEnabled: Boolean(u.totpSecret),
  hasPassword: Boolean(u.passwordHash),
  resetRequestedAt: u.resetRequestedAt || null,
  linkPending: Boolean(u.resetTokenHash && (u.resetTokenExpiresAt || 0) > Date.now()),
  createdAt: u.createdAt,
});

export function adminAccountsRouter(): Router {
  const r = express.Router();

  r.use((req, res, next) => {
    if (req.user?.role !== 'admin') return res.status(403).json({ error: 'Réservé aux administrateurs.' });
    next();
  });

  const target = (req: Request, res: Response) => {
    const users = loadUsers();
    const user = users.find((u) => u.login === String(req.params.login || '').toLowerCase());
    if (!user) {
      res.status(404).json({ error: 'Compte introuvable.' });
      return null;
    }
    return { users, user };
  };
  const isSelf = (req: Request, user: StoredUser) => req.user!.login === user.login;

  r.get('/', (_req, res) => {
    res.setHeader('Cache-Control', 'no-store');
    res.json(loadUsers().map(publicView));
  });

  /** Invitation : le collaborateur reçoit un lien pour choisir lui-même son mot de passe. */
  r.post('/', (req, res) => {
    const login = String(req.body?.login || '').trim().toLowerCase();
    if (!isEmail(login)) return res.status(400).json({ error: 'Adresse e-mail invalide.' });
    const users = loadUsers();
    if (users.some((u) => u.login === login)) return res.status(400).json({ error: 'Ce compte existe déjà.' });
    const role: Role = req.body?.role === 'admin' ? 'admin' : 'user';
    const user: StoredUser = {
      login,
      profileId: String(req.body?.profileId || '').replace(/[^a-z0-9_-]/gi, '').slice(0, 40),
      role,
      poste: asPoste(req.body?.poste) || (role === 'admin' ? 'expert' : 'collaborateur'),
      passwordHash: '',
      sessionVersion: 1,
      createdAt: new Date().toISOString(),
    };
    const token = issueResetToken(user, INVITE_HOURS);
    users.push(user);
    saveUsers(users);
    console.log(`[admin] ${req.user!.login} a invité ${login} (${role})`);
    audit({ login: req.user!.login, action: 'droits.creation_compte', detail: `${login} : ${user.poste}${role === 'admin' ? ' + administrateur' : ''}` });
    res.json({ token, hours: INVITE_HOURS, user: publicView(user) });
  });

  /** Nouveau lien de réinitialisation (mot de passe oublié). */
  r.post('/:login/reset-link', (req, res) => {
    const t = target(req, res);
    if (!t) return;
    const token = issueResetToken(t.user, t.user.passwordHash ? RESET_HOURS : INVITE_HOURS);
    saveUsers(t.users);
    console.log(`[admin] ${req.user!.login} a généré un lien de réinitialisation pour ${t.user.login}`);
    res.json({ token, hours: t.user.passwordHash ? RESET_HOURS : INVITE_HOURS });
  });

  r.patch('/:login', (req, res) => {
    const t = target(req, res);
    if (!t) return;
    if (isSelf(req, t.user)) return res.status(400).json({ error: 'Vous ne pouvez pas modifier votre propre compte ici.' });
    const before = `${posteOf(t.user)}${t.user.role === 'admin' ? ' + admin' : ''}${t.user.disabled ? ' (désactivé)' : ''} [${t.user.profileId}]`;
    if (typeof req.body?.disabled === 'boolean') t.user.disabled = req.body.disabled;
    if (req.body?.role === 'admin' || req.body?.role === 'user') t.user.role = req.body.role;
    if (asPoste(req.body?.poste)) t.user.poste = asPoste(req.body.poste);
    if (typeof req.body?.profileId === 'string') t.user.profileId = req.body.profileId.replace(/[^a-z0-9_-]/gi, '').slice(0, 40);
    if (activeAdmins(t.users) < 1) return res.status(400).json({ error: 'Il doit toujours rester au moins un administrateur actif.' });
    audit({ login: req.user!.login, action: 'droits.modification', detail: `${t.user.login} : ${before} → ${posteOf(t.user)}${t.user.role === 'admin' ? ' + admin' : ''}${t.user.disabled ? ' (désactivé)' : ''} [${t.user.profileId}]` });
    t.user.sessionVersion += 1;
    saveUsers(t.users);
    destroyUserSessions(t.user.login);
    console.log(`[admin] ${req.user!.login} a modifié ${t.user.login}`);
    res.json(publicView(t.user));
  });

  r.post('/:login/2fa-reset', (req, res) => {
    const t = target(req, res);
    if (!t) return;
    delete t.user.totpSecret;
    delete t.user.pendingTotpSecret;
    t.user.sessionVersion += 1;
    saveUsers(t.users);
    destroyUserSessions(t.user.login);
    console.log(`[admin] ${req.user!.login} a réinitialisé la double authentification de ${t.user.login}`);
    audit({ login: req.user!.login, action: 'droits.reinit_2fa', detail: t.user.login });
    res.json(publicView(t.user));
  });

  r.post('/:login/dismiss-request', (req, res) => {
    const t = target(req, res);
    if (!t) return;
    delete t.user.resetRequestedAt;
    saveUsers(t.users);
    res.json(publicView(t.user));
  });

  r.delete('/:login', (req, res) => {
    const t = target(req, res);
    if (!t) return;
    if (isSelf(req, t.user)) return res.status(400).json({ error: 'Vous ne pouvez pas supprimer votre propre compte.' });
    const rest = t.users.filter((u) => u.login !== t.user.login);
    if (activeAdmins(rest) < 1) return res.status(400).json({ error: 'Il doit toujours rester au moins un administrateur actif.' });
    saveUsers(rest);
    audit({ login: req.user!.login, action: 'droits.suppression_compte', detail: t.user.login });
    destroyUserSessions(t.user.login);
    console.log(`[admin] ${req.user!.login} a supprimé ${t.user.login}`);
    res.json({ ok: true });
  });

  return r;
}
