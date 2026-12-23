/**
 * Lecture d'un calendrier publié (.ics, RFC 5545) : événements simples et répétitifs (RRULE DAILY / WEEKLY / MONTHLY /
 * YEARLY avec INTERVAL, COUNT, UNTIL, BYDAY), exceptions (EXDATE) et occurrences déplacées (RECURRENCE-ID).
 * Heures rendues en heure locale de Paris, au format « AAAA-MM-JJTHH:MM ».
 * shortcut: un TZID autre que Paris (ex. rendez-vous saisi à Londres) est lu comme heure de Paris ; à revoir si le cabinet
 * travaille avec des fuseaux étrangers.
 */
export interface Evenement {
  uid: string;
  titre: string;
  lieu?: string;
  debut: string;
  fin: string;
  journee: boolean;
}

const pad = (n: number) => String(n).padStart(2, '0');
const parisFmt = new Intl.DateTimeFormat('fr-FR', { timeZone: 'Europe/Paris', year: 'numeric', month: '2-digit', day: '2-digit', hour: '2-digit', minute: '2-digit', hourCycle: 'h23' });
function parisLocal(d: Date): string {
  const p = Object.fromEntries(parisFmt.formatToParts(d).map((x) => [x.type, x.value]));
  return `${p.year}-${p.month}-${p.day}T${p.hour}:${p.minute}`;
}

/** Valeur ICS (20261015, 20261015T090000, 20261015T090000Z) → heure locale de Paris. */
function lireDate(v: string): { local: string; journee: boolean; utcMs?: number } | null {
  const m = v.match(/^(\d{4})(\d{2})(\d{2})(?:T(\d{2})(\d{2})(\d{2})(Z?))?$/);
  if (!m) return null;
  const [, y, mo, d, h, mi, , z] = m;
  if (h === undefined) return { local: `${y}-${mo}-${d}T00:00`, journee: true };
  if (z) {
    const utcMs = Date.UTC(+y, +mo - 1, +d, +h, +mi);
    return { local: parisLocal(new Date(utcMs)), journee: false, utcMs };
  }
  return { local: `${y}-${mo}-${d}T${h}:${mi}`, journee: false };
}

// Calcul sur les dates locales, en jours / minutes, sans fuseau (l'heure de Paris est déjà appliquée)
const toMs = (local: string) => Date.UTC(+local.slice(0, 4), +local.slice(5, 7) - 1, +local.slice(8, 10), +local.slice(11, 13), +local.slice(14, 16));
const fromMs = (ms: number) => {
  const d = new Date(ms);
  return `${d.getUTCFullYear()}-${pad(d.getUTCMonth() + 1)}-${pad(d.getUTCDate())}T${pad(d.getUTCHours())}:${pad(d.getUTCMinutes())}`;
};
const JOURS = ['SU', 'MO', 'TU', 'WE', 'TH', 'FR', 'SA'];

interface Brut {
  uid: string;
  titre: string;
  lieu?: string;
  debut: string;
  fin: string;
  journee: boolean;
  rrule?: Record<string, string>;
  exdates: Set<string>;
  recurrenceId?: string;
  /** DTSTART en UTC (« Z ») : la répétition suit l'heure UTC, donc l'heure de Paris change avec l'heure d'été */
  utcDebut?: number;
  utcDuree?: number;
}

const unescapeText = (v: string) => v.replace(/\\n/gi, ' ').replace(/\\([,;\\])/g, '$1').trim();

export function parseIcs(texte: string): Brut[] {
  const lignes = texte.replace(/\r\n[ \t]/g, '').replace(/\n[ \t]/g, '').split(/\r?\n/);
  const out: Brut[] = [];
  let cur: Partial<Brut> & { exdates?: Set<string> } | null = null;
  for (const l of lignes) {
    if (l === 'BEGIN:VEVENT') cur = { exdates: new Set() };
    else if (l === 'END:VEVENT' && cur) {
      if (cur.debut) {
        const fin = cur.fin || (cur.journee ? fromMs(toMs(cur.debut) + 86_400_000) : cur.debut);
        out.push({ uid: cur.uid || '', titre: cur.titre || '(sans titre)', lieu: cur.lieu, debut: cur.debut, fin, journee: Boolean(cur.journee), rrule: cur.rrule, exdates: cur.exdates!, recurrenceId: cur.recurrenceId, utcDebut: cur.utcDebut, utcDuree: cur.utcDuree });
      }
      cur = null;
    } else if (cur) {
      const i = l.indexOf(':');
      if (i < 0) continue;
      const [nom] = l.slice(0, i).split(';');
      const val = l.slice(i + 1);
      if (nom === 'UID') cur.uid = val;
      else if (nom === 'SUMMARY') cur.titre = unescapeText(val);
      else if (nom === 'LOCATION') cur.lieu = unescapeText(val) || undefined;
      else if (nom === 'DTSTART') {
        const d = lireDate(val);
        if (d) [cur.debut, cur.journee, cur.utcDebut] = [d.local, d.journee, d.utcMs];
      } else if (nom === 'DTEND') {
        const d = lireDate(val);
        cur.fin = d?.local;
        if (d?.utcMs !== undefined && cur.utcDebut !== undefined) cur.utcDuree = d.utcMs - cur.utcDebut;
      }
      else if (nom === 'RRULE') cur.rrule = Object.fromEntries(val.split(';').map((p) => p.split('=') as [string, string]));
      else if (nom === 'EXDATE') for (const v of val.split(',')) { const d = lireDate(v); if (d) cur.exdates!.add(d.local); }
      else if (nom === 'RECURRENCE-ID') cur.recurrenceId = lireDate(val)?.local;
    }
  }
  return out;
}

/** Occurrences comprises entre `du` et `au` (dates AAAA-MM-JJ incluses). */
export function evenementsEntre(bruts: Brut[], du: string, au: string): Evenement[] {
  const deb = toMs(`${du}T00:00`);
  const fin = toMs(`${au}T23:59`);
  // Occurrences déplacées ou modifiées : remplacent l'occurrence d'origine
  const deplacees = new Set(bruts.filter((b) => b.recurrenceId).map((b) => `${b.uid}|${b.recurrenceId}`));
  const out: Evenement[] = [];
  const local = (b: Brut, ms: number) => (b.utcDebut !== undefined ? parisLocal(new Date(ms)) : fromMs(ms));
  const garder = (b: Brut, ms: number) => {
    const duree = b.utcDebut !== undefined ? b.utcDuree ?? 0 : toMs(b.fin) - toMs(b.debut);
    const d = local(b, ms);
    const f = local(b, ms + duree);
    if (toMs(d) <= fin && toMs(f) > deb - (duree ? 0 : 1)) out.push({ uid: b.uid, titre: b.titre, lieu: b.lieu, debut: d, fin: f, journee: b.journee });
  };
  for (const b of bruts) {
    const base = b.utcDebut ?? toMs(b.debut);
    if (!b.rrule) {
      garder(b, base);
      continue;
    }
    const r = b.rrule;
    const freq = r.FREQ;
    const pas = Math.max(1, Number(r.INTERVAL) || 1);
    const count = r.COUNT ? Number(r.COUNT) : Infinity;
    const u = r.UNTIL ? lireDate(r.UNTIL) : null;
    // UNTIL sans heure : le dernier jour est inclus en entier
    const until = u ? (b.utcDebut !== undefined ? u.utcMs ?? toMs(u.local) : toMs(u.local)) + (u.journee ? 86_399_999 : 0) : Infinity;
    const finRef = fin + 2 * 86_400_000; // marge : l'heure de référence peut différer de l'heure de Paris
    const jours = r.BYDAY ? r.BYDAY.split(',').map((j) => JOURS.indexOf(j.slice(-2))).filter((j) => j >= 0) : [];
    const d0 = new Date(base);
    let n = 0;
    const essai = (ms: number) => {
      if (ms > until || n >= count) return false;
      n++;
      const l = local(b, ms);
      if (!b.exdates.has(l) && !deplacees.has(`${b.uid}|${l}`)) garder(b, ms);
      return true;
    };
    // Garde-fou : jamais plus de 2 000 occurrences calculées par événement
    for (let k = 0, guard = 0; guard < 2000; k += pas, guard++) {
      let ms: number;
      if (freq === 'DAILY') ms = base + k * 86_400_000;
      else if (freq === 'WEEKLY') {
        const semaine = base - d0.getUTCDay() * 86_400_000 + k * 7 * 86_400_000;
        const liste = (jours.length ? jours : [d0.getUTCDay()]).map((j) => semaine + j * 86_400_000)
          .filter((x) => x >= base).sort((a, c) => a - c);
        let stop = false;
        for (const x of liste) if (!essai(x)) { stop = true; break; }
        if (stop || liste[0] > finRef) break;
        continue;
      } else if (freq === 'MONTHLY' && (r.BYSETPOS || /\d/.test(r.BYDAY || ''))) {
        // « n-ième jour du mois » (1MO = 1er lundi, -1FR = dernier vendredi, ou BYDAY=MO;BYSETPOS=1)
        const m = (r.BYDAY || '').match(/^([+-]?\d)?([A-Z]{2})$/);
        const rang = Number(m?.[1] || r.BYSETPOS);
        const wd = JOURS.indexOf(m?.[2] || '');
        if (!rang || wd < 0) { garder(b, base); break; } // règle non gérée : première occurrence seulement
        const y = d0.getUTCFullYear(), mo = d0.getUTCMonth() + k;
        const jour = rang > 0
          ? 1 + ((wd - new Date(Date.UTC(y, mo, 1)).getUTCDay() + 7) % 7) + (rang - 1) * 7
          : new Date(Date.UTC(y, mo + 1, 0)).getUTCDate() - ((new Date(Date.UTC(y, mo + 1, 0)).getUTCDay() - wd + 7) % 7) + (rang + 1) * 7;
        ms = Date.UTC(y, mo, jour, d0.getUTCHours(), d0.getUTCMinutes());
        if (new Date(ms).getUTCMonth() !== new Date(Date.UTC(y, mo, 1)).getUTCMonth() || ms < base) continue; // 5e lundi absent
        if (ms > finRef || !essai(ms)) break;
        continue;
      } else if (freq === 'MONTHLY') ms = Date.UTC(d0.getUTCFullYear(), d0.getUTCMonth() + k, d0.getUTCDate(), d0.getUTCHours(), d0.getUTCMinutes());
      else if (freq === 'YEARLY') ms = Date.UTC(d0.getUTCFullYear() + k, d0.getUTCMonth(), d0.getUTCDate(), d0.getUTCHours(), d0.getUTCMinutes());
      else break;
      // 31 du mois / 29 février absents : occurrence sautée (RFC 5545)
      if (freq !== 'DAILY' && new Date(ms).getUTCDate() !== d0.getUTCDate()) continue;
      if (ms > finRef || !essai(ms)) break;
    }
  }
  return out.sort((a, c) => a.debut.localeCompare(c.debut));
}
