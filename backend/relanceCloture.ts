import { getEntryValue, setEntry } from './store';
import { getDossiers } from './dossiers';
import { audit } from './audit';

/**
 * Relance avant clôture (J-15 par défaut, réglable dans Paramètres) : chaque jour, le serveur ajoute dans la file
 * « E-mails à envoyer » une relance par client dont la clôture approche. Rien n'est envoyé automatiquement :
 * le collaborateur fixe valide l'envoi en un clic depuis sa messagerie. Une seule relance par clôture.
 */
const SETTINGS_KEY = 'q3_advanced_cabinet_settings_v1';
const QUEUE_KEY = 'q3_mail_queue';

export interface QueueItem {
  id: string;
  type: 'relance_cloture';
  clientId: number;
  /** Date de clôture visée (AAAA-MM-JJ) */
  cloture: string;
  createdAt: string;
  statut: 'a_envoyer' | 'envoye' | 'ignore';
  /** Collaborateur fixe au moment de la création (celui qui valide l'envoi) */
  collabFixe?: string;
  envoyeAt?: string;
  envoyePar?: string;
}

const parse = (v: string | null, fallback: any) => {
  try {
    return v ? JSON.parse(v) : fallback;
  } catch {
    return fallback;
  }
};
const iso = (d: Date) => `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;

/** Prochaine clôture à partir de « 31/12 » (ou « 31/12/2026 ») : aujourd'hui compris. */
export function nextClosing(exercice: string, today: Date): Date | null {
  const m = String(exercice || '').match(/^\s*(\d{1,2})\s*[/.-]\s*(\d{1,2})(?:\s*[/.-]\s*(\d{4}))?/);
  if (!m) return null;
  const day = Number(m[1]);
  const month = Number(m[2]) - 1;
  if (month < 0 || month > 11 || day < 1 || day > 31) return null;
  const start = new Date(today.getFullYear(), today.getMonth(), today.getDate());
  const build = (y: number) => {
    const last = new Date(y, month + 1, 0).getDate(); // 29/02 les années non bissextiles → 28/02
    return new Date(y, month, Math.min(day, last));
  };
  if (m[3]) {
    const d = build(Number(m[3]));
    return d >= start ? d : null;
  }
  const d = build(start.getFullYear());
  return d >= start ? d : build(start.getFullYear() + 1);
}

export function runRelanceCloture(now = new Date()): number {
  const settings = parse(getEntryValue(SETTINGS_KEY), {});
  const cfg = settings.relanceCloture || {};
  if (cfg.enabled === false) return 0;
  const jours = Math.min(Math.max(Number(cfg.joursAvant) || 15, 1), 120);
  const queue: QueueItem[] = parse(getEntryValue(QUEUE_KEY), []);
  const existing = new Set(queue.map((q) => q.id));
  const added: QueueItem[] = [];
  const today = new Date(now.getFullYear(), now.getMonth(), now.getDate());
  for (const p of getDossiers()) {
    if (p.statut !== 'ACTIF' || p.isTestClient) continue;
    const c = nextClosing(p.exercice, today);
    if (!c) continue;
    const days = Math.round((c.getTime() - today.getTime()) / 86_400_000);
    if (days < 0 || days > jours) continue;
    const id = `cloture-${p.id}-${iso(c)}`;
    if (existing.has(id)) continue;
    added.push({ id, type: 'relance_cloture', clientId: p.id, cloture: iso(c), createdAt: now.toISOString(), statut: 'a_envoyer', collabFixe: p.collabFixe });
  }
  if (!added.length) return 0;
  setEntry(QUEUE_KEY, JSON.stringify([...queue, ...added]), 'relance-automatique');
  audit({ login: 'systeme', action: 'mail.relance_cloture_preparee', detail: added.map((a) => `${a.clientId}:${a.cloture}`).join(', ').slice(0, 480) });
  return added.length;
}

/** Au démarrage puis toutes les heures (une relance n'est créée qu'une fois par clôture). */
export function startRelanceScheduler() {
  const tick = () => {
    try {
      const n = runRelanceCloture();
      if (n) console.log(`[relance] ${n} relance(s) avant clôture ajoutée(s) à la file`);
    } catch (e) {
      console.error('[relance] erreur', e);
    }
  };
  setTimeout(tick, 5_000).unref();
  setInterval(tick, 3600_000).unref();
}
