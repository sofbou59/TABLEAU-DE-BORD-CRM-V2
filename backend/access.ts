import type { StoredUser } from './users';
import { decrypt, encrypt, isEncrypted } from './crypto';
import { audit } from './audit';

/**
 * Droits par dossier, appliqués par le serveur (et non simplement masqués à l'écran) :
 * - administrateurs, experts-comptables et chefs de mission : tous les dossiers ;
 * - collaborateurs : les dossiers où ils sont collaborateur fixe ou suppléant, plus les prospects
 *   pas encore attribués (accueil téléphonique commun).
 * Seuls les administrateurs modifient l'attribution (fixe / suppléant).
 */

type Dossier = Record<string, any> & { id: number };

export const posteOf = (u: StoredUser) => u.poste || (u.role === 'admin' ? 'expert' : 'collaborateur');
export const isAdmin = (u: StoredUser) => u.role === 'admin';
export const seesAll = (u: StoredUser) => isAdmin(u) || posteOf(u) === 'expert' || posteOf(u) === 'chef_mission';

export function canSee(u: StoredUser, p: Dossier | undefined): boolean {
  if (!p) return false;
  if (seesAll(u)) return true;
  if (p.isTestClient) return true;
  if (u.profileId && (p.collabFixe === u.profileId || p.collabSuppleant === u.profileId)) return true;
  return !p.collabFixe && !p.collabSuppleant && p.statut !== 'ACTIF';
}

// ─── RIB : chiffrés au repos, masqués dans les réponses ─────────────────────
const RIB_FIELDS = ['iban', 'lastIbanSepa', 'codeBic'] as const;
const compact = (v: string) => v.replace(/\s+/g, '').toUpperCase();

/** « FR76 •••• •••• •••• •••• •••• 123 » */
export function maskIban(plain: string): string {
  const s = compact(plain || '');
  if (!s) return '';
  if (s.length < 8) return '••••';
  return `${s.slice(0, 4)} •••• •••• •••• •••• •••• ${s.slice(-3)}`;
}
export const isMasked = (v: unknown) => typeof v === 'string' && v.includes('•');
const plainOf = (v: unknown) => (typeof v === 'string' && v ? decrypt(v) : '');

/** Version envoyée au navigateur : IBAN masqués, BIC en clair (non secret). */
export function maskDossier(p: Dossier): Dossier {
  const out: Dossier = { ...p };
  out.iban = p.iban ? maskIban(plainOf(p.iban)) : '';
  out.lastIbanSepa = p.lastIbanSepa ? maskIban(plainOf(p.lastIbanSepa)) : p.lastIbanSepa;
  out.codeBic = p.codeBic ? plainOf(p.codeBic) : p.codeBic;
  delete out.ribHistorique;
  return out;
}

/** Version complète (serveur uniquement) : génération de la lettre de mission, du mandat SEPA, BDD Excel. */
export function decryptDossier(p: Dossier): Dossier {
  return { ...p, iban: plainOf(p.iban), lastIbanSepa: plainOf(p.lastIbanSepa), codeBic: plainOf(p.codeBic) };
}

/** Chiffre les RIB encore en clair (migration des anciennes données). Renvoie true si la liste a changé. */
export function encryptPlainRibs(list: Dossier[]): boolean {
  let changed = false;
  for (const p of list) {
    for (const f of RIB_FIELDS) {
      if (typeof p[f] === 'string' && p[f] && !isEncrypted(p[f]) && !isMasked(p[f])) {
        p[f] = encrypt(f === 'codeBic' ? compact(p[f]) : compact(p[f]));
        changed = true;
      }
    }
  }
  return changed;
}

/**
 * Valeur reçue du navigateur pour un champ RIB : masquée = inchangée (on garde la valeur chiffrée existante,
 * ou celle de l'IBAN courant pour « dernier IBAN du mandat SEPA ») ; vide = effacée ; sinon nouvelle valeur chiffrée.
 */
function incomingRib(field: (typeof RIB_FIELDS)[number], incoming: unknown, prev: Dossier | undefined, next: Dossier): string {
  if (typeof incoming !== 'string' || !incoming.trim()) return '';
  if (isEncrypted(incoming)) return prev?.[field] === incoming ? incoming : prev?.[field] || ''; // pas de valeur chiffrée forgée
  if (isMasked(incoming)) {
    if (prev?.[field] && maskIban(plainOf(prev[field])) === incoming) return prev[field];
    if (field === 'lastIbanSepa' && next.iban && maskIban(plainOf(next.iban)) === incoming) return next.iban;
    return prev?.[field] || '';
  }
  if (field === 'iban' && !isIbanValid(incoming)) return prev?.[field] || ''; // contrôle mod 97 : un IBAN faux n'est pas enregistré
  return encrypt(compact(incoming));
}

/** Contrôle de l'IBAN : format, longueur par pays, clé mod 97. */
export function isIbanValid(v: string): boolean {
  const s = compact(v).replace(/[^A-Z0-9]/g, '');
  if (!/^[A-Z]{2}\d{2}[A-Z0-9]{10,30}$/.test(s)) return false;
  const lengths: Record<string, number> = { FR: 27, MC: 27, BE: 16, DE: 22, ES: 24, IT: 27, CH: 21, GB: 22, LU: 20, NL: 18 };
  if (lengths[s.slice(0, 2)] && lengths[s.slice(0, 2)] !== s.length) return false;
  const digits = (s.slice(4) + s.slice(0, 4)).replace(/[A-Z]/g, (c) => String(c.charCodeAt(0) - 55));
  let r = 0;
  for (const d of digits) r = (r * 10 + Number(d)) % 97;
  return r === 1;
}

function protectRibs(prev: Dossier | undefined, item: Dossier, login: string): Dossier {
  const next: Dossier = { ...item };
  next.iban = incomingRib('iban', item.iban, prev, next);
  next.lastIbanSepa = incomingRib('lastIbanSepa', item.lastIbanSepa, prev, next);
  next.codeBic = incomingRib('codeBic', item.codeBic, prev, next);
  next.ribHistorique = prev?.ribHistorique || [];
  const before = prev?.iban ? plainOf(prev.iban) : '';
  const after = next.iban ? plainOf(next.iban) : '';
  if (before !== after) {
    if (before) next.ribHistorique = [...next.ribHistorique, { at: new Date().toISOString(), by: login, iban: prev!.iban }].slice(-20);
    audit({ login, action: 'rib.modification', dossier: item.id, detail: `${maskIban(before) || '(vide)'} → ${maskIban(after) || '(vide)'}` });
  }
  return next;
}

/**
 * Fusion d'une liste de dossiers envoyée par un navigateur avec la liste du serveur :
 * - un utilisateur ne modifie que les dossiers qu'il voit ; les autres restent intacts ;
 * - seuls les administrateurs changent l'attribution (fixe / suppléant) ;
 * - suppression possible seulement d'un brouillon (nouvel appel abandonné), sauf administrateur ;
 * - RIB toujours stockés chiffrés.
 */
/**
 * baseRev : dernière révision de la base connue du navigateur. Un dossier créé après (par un collègue, un import,
 * le serveur) est inconnu de ce navigateur : son absence dans la liste envoyée n'est pas une suppression.
 */
export function mergeDossiers(serverList: Dossier[], incoming: Dossier[], user: StoredUser, baseRev?: number, nextRev?: number): Dossier[] {
  const byId = new Map(serverList.map((p) => [p.id, p]));
  const incomingIds = new Set<number>();
  const result: Dossier[] = [];
  for (const raw of incoming) {
    if (!raw || typeof raw !== 'object' || !Number.isSafeInteger(raw.id) || incomingIds.has(raw.id)) continue;
    incomingIds.add(raw.id);
    const prev = byId.get(raw.id);
    if (prev && !canSee(user, prev)) {
      result.push(prev); // dossier non attribué : modification ignorée, version du serveur conservée
      continue;
    }
    let item: Dossier = { ...raw };
    if (prev) item.creeRev = prev.creeRev;
    else if (nextRev) item.creeRev = nextRev;
    if (!isAdmin(user)) {
      item.collabFixe = prev?.collabFixe;
      item.collabSuppleant = prev?.collabSuppleant;
      // Identifiants de facturation et statut « brouillon » : un dossier existant ne redevient jamais brouillon
      // (sinon un collaborateur pourrait le supprimer), et seuls les administrateurs changent la facturation
      if (prev) {
        item.brouillon = Boolean(prev.brouillon && item.brouillon) || undefined;
        item.pennylaneClientId = prev.pennylaneClientId;
        item.pennylaneClientIdSocial = prev.pennylaneClientIdSocial;
      }
    } else if (prev && (prev.collabFixe !== item.collabFixe || prev.collabSuppleant !== item.collabSuppleant)) {
      audit({ login: user.login, action: 'droits.attribution', dossier: item.id, detail: `fixe ${item.collabFixe || '—'} / suppléant ${item.collabSuppleant || '—'}` });
    }
    item = protectRibs(prev, item, user.login);
    result.push(item);
  }
  for (const p of serverList) {
    if (incomingIds.has(p.id)) continue;
    const inconnu = baseRev !== undefined && typeof p.creeRev === 'number' && p.creeRev > baseRev;
    // Prospect (jamais un client : ni actif ni numéroté) supprimable par qui le voit ; client : administrateurs seulement
    const deletable = !inconnu && canSee(user, p) && (isAdmin(user) || (p.statut !== 'ACTIF' && !p.numClient && !p.numClientSocial));
    if (!deletable) result.push(p); // non visible ou non supprimable : conservé
    else audit({ login: user.login, action: 'dossier.suppression', dossier: p.id, detail: p.raisonSociale || p.repNom || '' });
  }
  // Ordre : celui du navigateur, puis les dossiers conservés
  return result;
}

/** Liste visible par l'utilisateur, RIB masqués. */
export const visibleDossiers = (list: Dossier[], user: StoredUser) => list.filter((p) => canSee(user, p)).map(maskDossier);

export function visibleIds(list: Dossier[], user: StoredUser): Set<string> {
  return new Set(list.filter((p) => canSee(user, p)).map((p) => String(p.id)));
}
