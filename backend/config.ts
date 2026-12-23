import crypto from 'crypto';
import fs from 'fs';
import path from 'path';

const isProd = process.env.NODE_ENV === 'production';

const dataDir = path.resolve(process.env.DATA_DIR || './data');

/**
 * Secret de signature des sessions : SESSION_SECRET s'il est fourni, sinon un secret aléatoire
 * généré une seule fois et conservé dans DATA_DIR (plus besoin de le saisir au démarrage).
 */
function resolveSessionSecret(): string {
  const fromEnv = process.env.SESSION_SECRET || '';
  if (fromEnv) {
    if (fromEnv.length < 32) {
      console.error('[config] SESSION_SECRET trop court (32 caractères minimum).');
      process.exit(1);
    }
    return fromEnv;
  }
  const file = path.join(dataDir, '.session-secret');
  try {
    const existing = fs.readFileSync(file, 'utf8').trim();
    if (existing.length >= 32) return existing;
  } catch {
    /* premier démarrage */
  }
  const secret = crypto.randomBytes(48).toString('hex');
  fs.mkdirSync(dataDir, { recursive: true });
  fs.writeFileSync(file, secret, { mode: 0o600 });
  return secret;
}

const sessionSecret = resolveSessionSecret();

/**
 * Espace de ce serveur : chaque structure (Q3 Expertise, Q3 Social, Consulting) tourne dans son propre serveur,
 * avec ses données, ses réglages et ses clés (DATA_DIR distinct). Même code, même présentation.
 */
export type Structure = 'compta' | 'social' | 'conseil';
const structure: Structure = process.env.STRUCTURE === 'social' ? process.env.STRUCTURE : 'compta';
const NOMS: Record<Structure, string> = { compta: 'Q3 Expertise', social: 'Q3 Social', conseil: 'Non disponible' };

/**
 * Autres espaces, pour passer de l'un à l'autre et s'envoyer documents et tickets :
 * ESPACES="compta|Q3 Expertise|https://q3.exemple.fr|http://crm-q3:3000;social|Q3 Social|https://paie.exemple.fr"
 * (structure | nom | adresse publique | adresse interne entre serveurs, facultative).
 */
export interface Espace {
  structure: Structure;
  nom: string;
  url: string;
  urlInterne: string;
}
const espaces: Espace[] = String(process.env.ESPACES || '')
  .split(';')
  .map((x) => x.split('|').map((v) => v.trim()))
  .filter(([st, nom, url]) => ['compta', 'social'].includes(st) && nom && /^https?:\/\//.test(url || ''))
  .map(([st, nom, url, interne]) => ({ structure: st as Structure, nom, url: url.replace(/\/$/, ''), urlInterne: (interne || url).replace(/\/$/, '') }));

export const config = {
  isProd,
  port: Number(process.env.PORT) || 3000,
  dataDir,
  sessionSecret,
  sessionHours: Number(process.env.SESSION_HOURS) || 12,
  // À activer derrière un reverse proxy (Caddy, Nginx, Cloud Run, Render…) pour lire la vraie IP client.
  trustProxy: process.env.TRUST_PROXY === '1',
  // Cookies "Secure" (HTTPS uniquement). Désactivable pour un test local en http.
  secureCookies: process.env.COOKIE_SECURE ? process.env.COOKIE_SECURE === '1' : isProd,
  // 1 = chaque collaborateur doit activer la double authentification (code sur téléphone)
  require2fa: process.env.REQUIRE_2FA === '1',
  structure,
  structureNom: process.env.STRUCTURE_NOM || espaces.find((e) => e.structure === structure)?.nom || NOMS[structure],
  espaces,
  /** Secret partagé entre les espaces (passerelle : documents, tickets, connexion d'un espace à l'autre) ; vide = passerelle fermée */
  passerelleSecret: (process.env.PASSERELLE_SECRET || '').length >= 32 ? String(process.env.PASSERELLE_SECRET) : '',
};
/** Réglages « Q3 Social » (clés …Social du serveur) pour l'espace paie ; ceux de Q3 sinon. */
export const entiteEspace = () => (config.structure === 'social' ? 'social' : 'compta');
