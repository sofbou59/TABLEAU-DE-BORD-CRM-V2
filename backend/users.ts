import crypto from 'crypto';
import fs from 'fs';
import path from 'path';
import { config } from './config';

export type Role = 'admin' | 'user';
/** Poste dans le cabinet ; le droit d'administration (role = admin) se coche en plus, sur n'importe quel poste. */
export type Poste = 'expert' | 'chef_mission' | 'collaborateur';

export interface StoredUser {
  /** Identifiant de connexion (adresse e-mail en minuscules). */
  login: string;
  /** Identifiant du profil collaborateur dans l'application (ex : "rdhainaut"). */
  profileId: string;
  role: Role;
  /** Expert-comptable et chef de mission voient tous les dossiers ; un collaborateur, seulement les siens */
  poste?: Poste;
  passwordHash: string;
  /** Incrémenté à chaque changement de mot de passe : invalide les sessions existantes. */
  sessionVersion: number;
  disabled?: boolean;
  createdAt: string;
  /** Secret de double authentification (code à 6 chiffres), si activée */
  totpSecret?: string;
  /** Secret en cours d'activation (pas encore confirmé par un code) */
  pendingTotpSecret?: string;
  /** Lien d'activation / de réinitialisation du mot de passe (empreinte SHA-256 du jeton) */
  resetTokenHash?: string;
  resetTokenExpiresAt?: number;
  /** Demande « mot de passe oublié » en attente de traitement par un administrateur */
  resetRequestedAt?: string;
}

const usersFile = () => path.join(config.dataDir, 'users.json');

export function loadUsers(): StoredUser[] {
  try {
    return JSON.parse(fs.readFileSync(usersFile(), 'utf8'));
  } catch {
    return [];
  }
}

export function saveUsers(users: StoredUser[]) {
  fs.mkdirSync(config.dataDir, { recursive: true });
  const tmp = usersFile() + '.tmp';
  fs.writeFileSync(tmp, JSON.stringify(users, null, 2), { mode: 0o600 });
  fs.renameSync(tmp, usersFile());
}

export function findUser(login: string): StoredUser | undefined {
  const l = login.trim().toLowerCase();
  return loadUsers().find((u) => u.login === l);
}

const SCRYPT_PARAMS = { N: 16384, r: 8, p: 1 };

export function hashPassword(password: string): string {
  const salt = crypto.randomBytes(16);
  const hash = crypto.scryptSync(password, salt, 64, SCRYPT_PARAMS);
  return `scrypt$${salt.toString('hex')}$${hash.toString('hex')}`;
}

export function verifyPassword(password: string, stored: string): boolean {
  const [scheme, saltHex, hashHex] = stored.split('$');
  if (scheme !== 'scrypt' || !saltHex || !hashHex) return false;
  const expected = Buffer.from(hashHex, 'hex');
  const actual = crypto.scryptSync(password, Buffer.from(saltHex, 'hex'), expected.length, SCRYPT_PARAMS);
  return crypto.timingSafeEqual(expected, actual);
}

// Hash factice pour que la vérification prenne le même temps que l'utilisateur existe ou non.
export const DUMMY_HASH = hashPassword(crypto.randomBytes(16).toString('hex'));

export function validatePasswordStrength(password: string): string | null {
  if (password.length < 12) return 'Le mot de passe doit contenir au moins 12 caractères.';
  if (!/[a-z]/.test(password) || !/[A-Z]/.test(password) || !/\d/.test(password)) {
    return 'Le mot de passe doit contenir au moins une minuscule, une majuscule et un chiffre.';
  }
  return null;
}
