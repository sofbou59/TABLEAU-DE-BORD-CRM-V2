/** Heures de rendez-vous : saisies variées (« 10 », « 10h00 », « 10:30 ») affichées au format français « 10 h ». */

export function parseHour(value?: string): { h: number; m: number } | null {
  const m = /^\s*(\d{1,2})\s*(?:[h:]\s*(\d{2})?)?\s*$/i.exec(value || '');
  if (!m) return null;
  const h = Number(m[1]);
  const min = Number(m[2] || 0);
  if (h > 23 || min > 59) return null;
  return { h, m: min };
}

export function formatHour(value?: string): string {
  const p = parseHour(value);
  if (!p) return value || '';
  return p.m ? `${p.h} h ${String(p.m).padStart(2, '0')}` : `${p.h} h`;
}

/** « 10 h – 11 h » pour un créneau d'une heure. */
export function slotLabel(value?: string): string {
  const p = parseHour(value);
  if (!p) return value || '';
  const end = { h: p.h + 1, m: p.m };
  const hm = (h: number, m: number) => `${h}:${String(m).padStart(2, '0')}`;
  return `${formatHour(hm(p.h, p.m))} – ${formatHour(hm(end.h, end.m))}`;
}

/** Format « HH:mm » attendu par le fichier d'invitation calendrier. */
export function toIcsTime(value?: string): string {
  const p = parseHour(value);
  return p ? `${String(p.h).padStart(2, '0')}:${String(p.m).padStart(2, '0')}` : '';
}

/** Créneaux d'une heure proposés, de 9 h à 17 h. */
export const HOUR_SLOTS = [9, 10, 11, 12, 13, 14, 15, 16].map((h) => ({ id: `${String(h).padStart(2, '0')}h00`, h }));

export const sameHour = (a?: string, b?: string) => {
  const pa = parseHour(a);
  const pb = parseHour(b);
  return Boolean(pa && pb && pa.h === pb.h && pa.m === pb.m);
};
