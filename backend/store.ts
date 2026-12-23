import { identities } from './identities';
import fs from 'fs';
import path from 'path';
import { config } from './config';

/**
 * Base de données partagée du cabinet : un fichier JSON clé → valeur,
 * qui remplace le localStorage du navigateur pour que tous les collaborateurs
 * voient les mêmes prospects / clients / paramètres.
 */

/** Clés partagées entre tous les collaborateurs. */
export const SHARED_KEYS = [
  'q3_prospects_crm_v8',
  'q3_clients_docs_v1',
  'q3_missions_crm_v8',
  'q3_advanced_cabinet_settings_v1',
  'q3_team_collaborateurs_v1',
  'q3_pieces_demandees_catalog_v1',
  'q3_email_template_custom',
  'q3_outlook_folders_created_log',
  'q3_mail_queue',
] as const;

/** Clés que seuls les experts-comptables / administrateurs peuvent modifier. */
export const ADMIN_ONLY_KEYS = new Set<string>([
  'q3_advanced_cabinet_settings_v1',
  'q3_team_collaborateurs_v1',
  'q3_missions_crm_v8',
  'q3_pieces_demandees_catalog_v1',
]);

export const MAX_VALUE_BYTES = 10 * 1024 * 1024;

interface Entry {
  value: string | null;
  rev: number;
  updatedAt: string;
  updatedBy: string;
}

interface DbFile {
  rev: number;
  entries: Record<string, Entry>;
}

const dbFile = () => path.join(config.dataDir, 'crm-data.json');
const backupDir = () => path.join(config.dataDir, 'backups');

let db: DbFile = { rev: 0, entries: {} };
let lastBackupAt = 0;

export function loadStore() {
  fs.mkdirSync(config.dataDir, { recursive: true });
  try {
    db = JSON.parse(fs.readFileSync(dbFile(), 'utf8'));
  } catch (e: any) {
    if (e.code !== 'ENOENT') throw e; // fichier corrompu : on refuse de démarrer plutôt que d'écraser les données
  }
}

function persist() {
  const tmp = dbFile() + '.tmp';
  fs.writeFileSync(tmp, JSON.stringify(db), { mode: 0o600 });
  fs.renameSync(tmp, dbFile());

  // Sauvegarde horaire, 7 jours glissants (168 fichiers)
  if (Date.now() - lastBackupAt > 3600_000) {
    lastBackupAt = Date.now();
    fs.mkdirSync(backupDir(), { recursive: true });
    const stamp = new Date().toISOString().replace(/[:.]/g, '-');
    fs.copyFileSync(dbFile(), path.join(backupDir(), `crm-data-${stamp}.json`));
    const files = fs.readdirSync(backupDir()).filter((f) => f.startsWith('crm-data-')).sort();
    files.slice(0, Math.max(0, files.length - 168)).forEach((f) => fs.unlinkSync(path.join(backupDir(), f)));
  }
}

export function isSharedKey(key: string) {
  return (SHARED_KEYS as readonly string[]).includes(key);
}

export function getRevision() {
  const key='q3_prospects_crm_v8', prior=db.entries[key]?.value;
  if(prior){const next=identities(prior,prior,true);if(next!==prior){db.entries[key]={value:next,rev:++db.rev,updatedAt:new Date().toISOString(),updatedBy:'identité commune'};persist()}}
  return db.rev;
}

/** Renvoie les entrées modifiées après la révision `since` (toutes si since = 0). */
export function getEntriesSince(since: number) {
  const out: Record<string, { value: string | null; rev: number }> = {};
  for (const [key, entry] of Object.entries(db.entries)) {
    if (entry.rev > since) out[key] = { value: entry.value, rev: entry.rev };
  }
  return out;
}

export function setEntry(key: string, value: string | null, login: string) {
  if(key === 'q3_prospects_crm_v8' && value) value=identities(value,db.entries[key]?.value,false);
  db.rev += 1;
  db.entries[key] = { value, rev: db.rev, updatedAt: new Date().toISOString(), updatedBy: login };
  persist();
  return db.rev;
}

export function getEntryValue(key: string): string | null {
  return db.entries[key]?.value ?? null;
}
