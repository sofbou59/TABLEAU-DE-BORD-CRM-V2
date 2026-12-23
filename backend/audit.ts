import fs from 'fs';
import path from 'path';
import { config } from './config';

/**
 * Journal d'audit en ajout seul (aucune route ne permet de le modifier ou de l'effacer) :
 * connexions, affichages de RIB, changements de droits, documents générés, e-mails, exports.
 */

export interface AuditEntry {
  at: string;
  login: string;
  action: string;
  dossier?: number | string;
  detail?: string;
  ip?: string;
}

const file = () => path.join(config.dataDir, 'audit.log');

export function audit(entry: Omit<AuditEntry, 'at'>) {
  const line = JSON.stringify({ at: new Date().toISOString(), ...entry, detail: entry.detail?.slice(0, 500) });
  try {
    fs.mkdirSync(config.dataDir, { recursive: true });
    // Au-delà de 50 Mo, le journal est archivé tel quel (audit-AAAA-MM-JJ.log, conservé) et un nouveau commence
    if ((fs.statSync(file(), { throwIfNoEntry: false })?.size || 0) > 50 * 1024 * 1024) {
      fs.renameSync(file(), path.join(config.dataDir, `audit-${new Date().toISOString().slice(0, 10)}.log`));
    }
    fs.appendFileSync(file(), line + '\n', { mode: 0o600 });
  } catch (e) {
    console.error('[audit] écriture impossible', e);
  }
}

/** Dernières entrées (les plus récentes d'abord), filtrables par dossier, utilisateur ou action. */
export function readAudit(opts: { limit?: number; dossier?: string; login?: string; action?: string; q?: string; du?: string; au?: string } = {}): AuditEntry[] {
  const q = (opts.q || '').toLowerCase();
  let lines: string[] = [];
  try {
    lines = fs.readFileSync(file(), 'utf8').trim().split('\n');
  } catch {
    return [];
  }
  const out: AuditEntry[] = [];
  for (let i = lines.length - 1; i >= 0 && out.length < (opts.limit || 500); i--) {
    try {
      const e: AuditEntry = JSON.parse(lines[i]);
      if (opts.dossier && String(e.dossier) !== opts.dossier) continue;
      if (opts.login && e.login !== opts.login) continue;
      if (opts.action && !e.action.startsWith(opts.action)) continue;
      // Période (dates AAAA-MM-JJ incluses) et recherche libre (utilisateur, action, dossier, détail, IP)
      if (opts.du && e.at.slice(0, 10) < opts.du) continue;
      if (opts.au && e.at.slice(0, 10) > opts.au) continue;
      if (q && !JSON.stringify(e).toLowerCase().includes(q)) continue;
      out.push(e);
    } catch {
      /* ligne illisible ignorée */
    }
  }
  return out;
}
