import type { ProspectClient } from '../types';
import { REMOTE_UPDATE_EVENT } from '../serverSync';

const KEY = 'q3_prospects_crm_v8';

/** Date du dernier appel connue pour un dossier (synthèse transmise, validée, ou création de la fiche). */
function lastCallDate(p: ProspectClient): Date | null {
  const iso = p.synthesisSentAt || p.callSyntheseValideeAt;
  if (iso) return new Date(iso);
  const m = /^(\d{2})\/(\d{2})\/(\d{4})/.exec(p.dateCrea || '');
  return m ? new Date(Number(m[3]), Number(m[2]) - 1, Number(m[1])) : null;
}

/**
 * Limitation de la conservation : efface les notes brutes d'appel (transcriptions) de plus de `months` mois.
 * La synthèse, relue par le collaborateur, reste dans le dossier. `dryRun` : compte seulement.
 */
export function purgeOldCallNotes(months: number, dryRun: boolean): number {
  const limit = new Date();
  limit.setMonth(limit.getMonth() - months);
  let list: ProspectClient[] = [];
  try {
    list = JSON.parse(localStorage.getItem(KEY) || '[]');
  } catch {
    return 0;
  }
  let n = 0;
  const next = list.map((p) => {
    const d = lastCallDate(p);
    if (!(p.callNotes || '').trim() || !d || d > limit) return p;
    n += 1;
    return {
      ...p,
      callNotes: '',
      historique: [...(p.historique || []), { at: new Date().toLocaleString('fr-FR'), msg: `Notes brutes d'appel effacées (conservation limitée à ${months} mois)` }],
    };
  });
  if (!dryRun && n) {
    localStorage.setItem(KEY, JSON.stringify(next));
    window.dispatchEvent(new CustomEvent(REMOTE_UPDATE_EVENT, { detail: [KEY] }));
  }
  return n;
}
