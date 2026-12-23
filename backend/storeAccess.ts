import type { StoredUser } from './users';
import { getEntryValue, getRevision } from './store';
import { mergeDossiers, seesAll, visibleDossiers, visibleIds } from './access';
import { PROSPECTS_KEY, getDossiers } from './dossiers';

/**
 * Données partagées filtrées selon les droits de chaque utilisateur :
 * - dossiers : seulement ceux qu'il voit, RIB masqués ;
 * - pièces du contrôle documentaire et file des e-mails : seulement pour ces dossiers.
 */
const DOCS_KEY = 'q3_clients_docs_v1';
const QUEUE_KEY = 'q3_mail_queue';

const parse = (v: string | null, fallback: any) => {
  try {
    return v ? JSON.parse(v) : fallback;
  } catch {
    return fallback;
  }
};

export function filterEntriesForUser(entries: Record<string, { value: string | null; rev: number }>, user: StoredUser) {
  const out: typeof entries = {};
  let ids: Set<string> | null = null;
  const allowed = () => (ids ??= visibleIds(getDossiers(), user));
  for (const [key, entry] of Object.entries(entries)) {
    if (entry.value === null) {
      out[key] = entry;
      continue;
    }
    if (key === PROSPECTS_KEY) {
      out[key] = { ...entry, value: JSON.stringify(visibleDossiers(parse(entry.value, []), user)) };
    } else if (key === DOCS_KEY && !seesAll(user)) {
      const map = parse(entry.value, {});
      out[key] = { ...entry, value: JSON.stringify(Object.fromEntries(Object.entries(map).filter(([id]) => allowed().has(id)))) };
    } else if (key === QUEUE_KEY && !seesAll(user)) {
      out[key] = { ...entry, value: JSON.stringify(parse(entry.value, []).filter((m: any) => allowed().has(String(m.clientId)))) };
    } else out[key] = entry;
  }
  return out;
}

const SETTINGS_KEY = 'q3_advanced_cabinet_settings_v1';
/** Champs secrets jamais conservés dans la base partagée (lisible par tous les navigateurs) : les clés restent côté serveur. */
const SECRET_SETTINGS = ['pennylaneApiKey', 'apiAiKey', 'anthropicApiKey', 'openaiApiKey'];
export function scrubSettings(value: string | null): string | null {
  if (!value) return value;
  const obj = parse(value, null);
  if (!obj || typeof obj !== 'object') return value;
  let changed = false;
  for (const k of SECRET_SETTINGS) if (k in obj) {
    delete obj[k];
    changed = true;
  }
  return changed ? JSON.stringify(obj) : value;
}

export function mergeIncomingForUser(key: string, value: string | null, user: StoredUser, baseRev?: number): string | null {
  if (key === SETTINGS_KEY) return scrubSettings(value);
  if (key === PROSPECTS_KEY) {
    if (value === null) throw new Error('suppression interdite');
    const incoming = JSON.parse(value);
    if (!Array.isArray(incoming)) throw new Error('format');
    return JSON.stringify(mergeDossiers(getDossiers(), incoming, user, baseRev, getRevision() + 1));
  }
  if (key === QUEUE_KEY) {
    if (value === null) throw new Error('suppression interdite');
    const incoming = JSON.parse(value);
    if (!Array.isArray(incoming)) throw new Error('format');
    return JSON.stringify(mergeQueue(parse(getEntryValue(key), []), incoming, seesAll(user) ? null : visibleIds(getDossiers(), user)));
  }
  if (key === DOCS_KEY && !seesAll(user)) {
    if (value === null) throw new Error('suppression interdite');
    const ids = visibleIds(getDossiers(), user);
    const server = parse(getEntryValue(key), {});
    const incoming = JSON.parse(value);
    for (const [id, docs] of Object.entries(incoming || {})) if (ids.has(id)) server[id] = docs;
    return JSON.stringify(server);
  }
  return value;
}

/**
 * File des e-mails à envoyer : jamais de suppression (un navigateur en retard ne peut pas effacer une relance créée
 * par le serveur), et un e-mail déjà envoyé ne repasse jamais « à envoyer » (pas de double envoi pour une même clôture).
 */
function mergeQueue(server: any[], incoming: any[], ids: Set<string> | null): any[] {
  const byId = new Map(server.filter((m) => m && m.id).map((m) => [m.id, m]));
  for (const m of incoming) {
    if (!m || typeof m.id !== 'string') continue;
    if (ids && !ids.has(String(m.clientId))) continue;
    const prev = byId.get(m.id);
    if (prev && ids && !ids.has(String(prev.clientId))) continue;
    if (prev?.statut === 'envoye' && m.statut !== 'envoye') continue;
    byId.set(m.id, prev ? { ...prev, ...m, clientId: prev.clientId, cloture: prev.cloture, type: prev.type } : m);
  }
  return [...byId.values()];
}
