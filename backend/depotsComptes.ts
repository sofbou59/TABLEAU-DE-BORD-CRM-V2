import fs from 'fs';
import path from 'path';
import { config } from './config';

/**
 * Suivi des dépôts de comptes annuels à partir des annonces BODACC (API publique de la DILA, sans identifiant).
 * Reprise fidèle de la requête Power Query « CA BODACC 2 » du classeur INPI_COMPTES_ANNUELS.xlsx du cabinet :
 * mêmes recherches (SIREN, SIREN avec espaces, recherche plein texte), mêmes règles (dépôt jugé manquant 8 mois
 * après la clôture, exercice de changement de clôture jusqu'à 18 mois, garde-fous), même présentation par année.
 */

const BASE = 'https://bodacc-datadila.opendatasoft.com/api/explore/v2.1/catalog/datasets/annonces-commerciales/records';
const DELAI_MOIS = 8; // délai après clôture avant de dire « manquant » (6 mois AG + 1 mois dépôt + marge de publication)
const DUREE_MAX_TRANSITION = 18; // durée max (en mois) d'un exercice de changement de clôture
const NB_ANNEES = 8; // nombre d'années affichées

export type StatutDepot = 'Déposé' | 'Déposé (changement de clôture)' | 'Manquant' | string;
export interface LigneDepot {
  /** Exercice clos le (AAAA-MM-JJ) */
  exercice: string;
  statut: StatutDepot;
  /** Date de parution au BODACC (AAAA-MM-JJ) */
  dateDepot?: string;
}
export interface DepotsComptes {
  siren: string;
  situation: string;
  lignes: LigneDepot[];
  /** Une cellule par année (fenêtre de 8 ans), comme dans le classeur */
  annees: { annee: number; cellule: string }[];
  nbManquants: number;
  controle: string;
  clotureActuelle: string;
  diagnostic: string;
  verifieLe: string;
}

// ─── Dates (jour calendaire, sans fuseau) ───────────────────────────────────
type D = { y: number; m: number; d: number }; // m : 1..12
const dim = (y: number, m: number) => new Date(Date.UTC(y, m, 0)).getUTCDate();
const toNum = (x: D) => Date.UTC(x.y, x.m - 1, x.d);
const fromNum = (n: number): D => {
  const t = new Date(n);
  return { y: t.getUTCFullYear(), m: t.getUTCMonth() + 1, d: t.getUTCDate() };
};
const iso = (x: D) => `${x.y}-${String(x.m).padStart(2, '0')}-${String(x.d).padStart(2, '0')}`;
const ddmm = (x: D) => `${String(x.d).padStart(2, '0')}/${String(x.m).padStart(2, '0')}`;
const ddmmyyyy = (x: D) => `${ddmm(x)}/${x.y}`;
const ddmmyy = (x: D) => `${ddmm(x)}/${String(x.y).slice(-2)}`;
const cmp = (a: D, b: D) => toNum(a) - toNum(b);
const addDays = (x: D, n: number) => fromNum(toNum(x) + n * 86_400_000);
const isEom = (x: D) => x.d === dim(x.y, x.m);
/** Date.AddMonths de Power Query : jour ramené au dernier jour du mois si besoin */
function addMonths(x: D, n: number): D {
  const t = x.y * 12 + (x.m - 1) + n;
  const y = Math.floor(t / 12);
  const m = (t % 12) + 1;
  return { y, m, d: Math.min(x.d, dim(y, m)) };
}
const eomOf = (x: D): D => ({ ...x, d: dim(x.y, x.m) });
/** Avance d'un exercice en gardant la fin de mois */
const avance = (x: D, n: number) => (isEom(x) ? eomOf(addMonths(x, n)) : addMonths(x, n));
const ecartMois = (a: D, b: D) => (b.y - a.y) * 12 + b.m - a.m;
const proche = (a: D, b: D) => Math.abs(cmp(a, b)) <= 31 * 86_400_000;

function parseDate(t: unknown): D | null {
  if (t === null || t === undefined) return null;
  const s = String(t).trim();
  let m = s.match(/^(\d{4})-(\d{2})-(\d{2})/);
  if (m) return valid({ y: +m[1], m: +m[2], d: +m[3] });
  m = s.match(/^(\d{1,2})[/.-](\d{1,2})[/.-](\d{4})/);
  if (m) return valid({ y: +m[3], m: +m[2], d: +m[1] });
  return null;
}
const valid = (x: D) => (x.m >= 1 && x.m <= 12 && x.d >= 1 && x.d <= dim(x.y, x.m) ? x : null);

const espaces = (s: string) => `${s.slice(0, 3)} ${s.slice(3, 6)} ${s.slice(6, 9)}`;

// ─── Appel BODACC ───────────────────────────────────────────────────────────
async function requete(filtre: string): Promise<{ code: number; liste: any[] }> {
  const url = `${BASE}?${new URLSearchParams({ where: filtre, limit: '100', order_by: 'dateparution desc' })}`;
  let r: Response;
  try {
    r = await fetch(url, { signal: AbortSignal.timeout(20_000), headers: { Accept: 'application/json' } });
  } catch {
    return { code: 0, liste: [] };
  }
  if (r.status !== 200) return { code: r.status, liste: [] };
  const corps: any = await r.json().catch(() => null);
  const liste = !corps ? [] : Array.isArray(corps.results) ? corps.results : Array.isArray(corps.records) ? corps.records.map((x: any) => x?.record?.fields || {}) : [];
  return { code: 200, liste };
}

async function chercher(siren: string) {
  const e1 = await requete(`registre="${siren}"`);
  if (e1.liste.length) return e1;
  const e2 = await requete(`registre="${espaces(siren)}"`);
  if (e2.liste.length) return e2;
  return requete(`search(registre, "${siren}")`);
}

const estDepotComptes = (r: any) => r?.familleavis === 'dpc' || String(r?.familleavis_lib ?? '').toLowerCase().includes('compte');

function lireCloture(r: any): D | null {
  let j = r?.depot;
  if (typeof j === 'string') {
    try {
      j = JSON.parse(j);
    } catch {
      j = null;
    }
  }
  if (!j || typeof j !== 'object') return null;
  const cle = Object.keys(j).find((k) => k.toLowerCase().includes('cloture'));
  return cle ? parseDate(j[cle]) : null;
}

// ─── Analyse (fonction pure, testable) ──────────────────────────────────────
/** Clôture habituelle lue dans la BDD du cabinet (« 31/12 », « 31/12/2025 », date) — même lecture que LireRef */
function lireRef(v: unknown): { m: number; d: number; fin: boolean } | null {
  const s = String(v ?? '').trim();
  let jour: number | null = null;
  let mois: number | null = null;
  const iso = s.match(/^(\d{4})-(\d{1,2})-(\d{1,2})/);
  const fr = s.match(/^(\d{1,2})\s*[/.\- ]\s*(\d{1,2})/);
  if (iso) {
    jour = +iso[3];
    mois = +iso[2];
  } else if (fr) {
    jour = +fr[1];
    mois = +fr[2];
  }
  if (!jour || !mois || mois < 1 || mois > 12) return null;
  return { m: mois, d: jour, fin: jour >= dim(2001, mois) };
}

export function analyserDepots(siren: string, code: number, liste: any[], today: D, clotureBDD?: unknown): DepotsComptes {
  const annonces = liste.filter(estDepotComptes);
  const diagnostic = `HTTP ${code} | annonces: ${liste.length} | dépôts de comptes: ${annonces.length}`;
  const paires = annonces.map((a) => ({ clot: lireCloture(a), pub: parseDate(a?.dateparution) }));
  const tri = paires.filter((p): p is { clot: D; pub: D | null } => !!p.clot).sort((a, b) => (a.pub && b.pub ? cmp(a.pub, b.pub) : a.pub ? 1 : b.pub ? -1 : 0)); // comme Value.Compare : date absente en premier
  // Une seule annonce par date de clôture (la première publiée), triées par clôture
  const vus = new Set<string>();
  const uniques = tri.filter((p) => (vus.has(iso(p.clot)) ? false : (vus.add(iso(p.clot)), true))).sort((a, b) => cmp(a.clot, b.clot));
  // Clôtures à moins de 31 jours d'un dépôt déjà retenu : même exercice
  const depots: typeof uniques = [];
  for (const p of uniques) if (!depots.some((q) => proche(q.clot, p.clot))) depots.push(p);
  const nb = depots.length;
  const base = { siren, verifieLe: new Date().toISOString() };

  if (nb === 0) {
    const situation = liste.length === 0 && code !== 200 ? 'Erreur de connexion' : annonces.length === 0 ? 'Aucun dépôt trouvé' : 'Dépôt trouvé (clôture illisible)';
    return { ...base, situation, lignes: [], annees: [], nbManquants: 0, controle: '-', clotureActuelle: '-', diagnostic };
  }

  const lignes: { exercice: D; statut: string; dateDepot: D | null }[] = [{ exercice: depots[0].clot, statut: 'Déposé', dateDepot: depots[0].pub }];
  const infos: string[] = [];
  const alertes: string[] = [];
  for (let i = 1; i < nb; i++) {
    const A = depots[i - 1].clot;
    const P = depots[i];
    const B = P.clot;
    const m = ecartMois(A, B);
    if (m % 12 === 0) {
      for (let k = 1; k <= Math.floor(m / 12) - 1; k++) lignes.push({ exercice: avance(A, 12 * k), statut: 'Manquant', dateDepot: null });
      lignes.push({ exercice: B, statut: 'Déposé', dateDepot: P.pub });
    } else if (m <= DUREE_MAX_TRANSITION) {
      lignes.push({ exercice: B, statut: 'Déposé (changement de clôture)', dateDepot: P.pub });
      infos.push(`changement de clôture ${ddmm(A)} → ${ddmmyyyy(B)} (exercice de ${m} mois)`);
    } else {
      lignes.push({ exercice: B, statut: `À vérifier (écart de ${m} mois)`, dateDepot: P.pub });
      alertes.push(`écart de ${m} mois entre ${ddmmyyyy(A)} et ${ddmmyyyy(B)} (exercice peut-être manquant)`);
    }
  }
  // Exercices suivant le dernier dépôt dont l'échéance est dépassée
  const dernier = depots[nb - 1].clot;
  // Clôture de référence : celle de la BDD du cabinet si elle est renseignée, sinon celle du dernier dépôt
  const refBDD = lireRef(clotureBDD);
  const ref = refBDD || { m: dernier.m, d: dernier.d, fin: isEom(dernier) };
  const dateRef = (y: number): D => (ref.fin ? { y, m: ref.m, d: dim(y, ref.m) } : { y, m: ref.m, d: Math.min(ref.d, dim(y, ref.m)) });
  for (let y = dernier.y; y <= today.y; y++) {
    const d = dateRef(y);
    if (cmp(d, addDays(dernier, 31)) > 0 && cmp(addMonths(d, DELAI_MOIS), today) < 0) lignes.push({ exercice: d, statut: 'Manquant', dateDepot: null });
  }
  lignes.sort((a, b) => cmp(a.exercice, b.exercice));

  // Garde-fous
  const dates = lignes.map((l) => iso(l.exercice));
  if (refBDD && refBDD.m !== dernier.m) alertes.push(`clôture BDD (${ddmm(dateRef(2001))}) différente du dernier dépôt (${ddmm(dernier)})`);
  if (new Set(dates).size !== dates.length) alertes.push('exercice en double');
  if (lignes.filter((l) => l.statut !== 'Manquant').length !== nb) alertes.push('dépôt non reporté');
  const controle = alertes.length ? `À vérifier : ${alertes.join(' ; ')}` : infos.length ? `OK (${infos.join(' ; ')})` : 'OK';
  const nbManquants = lignes.filter((l) => l.statut === 'Manquant').length;
  const situation = nbManquants > 0 ? 'Dépôt manquant' : controle.startsWith('À vérifier') ? 'À vérifier' : 'OK';

  // Présentation : une cellule par année
  const annees: { annee: number; cellule: string }[] = [];
  for (let y = today.y - NB_ANNEES + 1; y <= today.y; y++) {
    const cel = lignes
      .filter((l) => l.exercice.y === y)
      .map((l) =>
        l.statut === 'Manquant'
          ? 'MANQUANT'
          : l.statut === 'Déposé'
            ? `Déposé ${l.dateDepot ? ddmmyy(l.dateDepot) : ''}`.trim()
            : l.statut === 'Déposé (changement de clôture)'
              ? `Déposé ${l.dateDepot ? ddmmyy(l.dateDepot) : ''} (changement clôture)`
              : `À VÉRIFIER clôt. ${ddmm(l.exercice)}${l.dateDepot ? ` dép. ${ddmmyy(l.dateDepot)}` : ''}`,
      )
      .join(' + ');
    annees.push({ annee: y, cellule: cel });
  }

  return {
    ...base,
    situation,
    lignes: lignes.map((l) => ({ exercice: iso(l.exercice), statut: l.statut, ...(l.dateDepot ? { dateDepot: iso(l.dateDepot) } : {}) })),
    annees,
    nbManquants,
    controle,
    clotureActuelle: `${ddmm(dateRef(2001))} (${refBDD ? 'BDD cabinet' : 'dernier dépôt'})`,
    diagnostic,
  };
}

// ─── Cache des réponses BODACC (24 h par SIREN) ; l'analyse est refaite à chaque fois avec la fiche à jour ──
interface Brut {
  code: number;
  liste: any[];
  at: string;
}
const cacheFile = () => path.join(config.dataDir, 'depots-comptes-bodacc.json');
let cache: Record<string, Brut> | null = null;
const loadCache = () => {
  if (cache) return cache;
  try {
    cache = JSON.parse(fs.readFileSync(cacheFile(), 'utf8'));
  } catch {
    cache = {};
  }
  return cache!;
};
const saveCache = () => {
  fs.mkdirSync(config.dataDir, { recursive: true });
  fs.writeFileSync(cacheFile(), JSON.stringify(cache), { mode: 0o600 });
};

/** Formes sans dépôt de comptes au registre (comme « FormesNonConcernees » du classeur) */
export const FORMES_NON_CONCERNEES = ['BNC', 'EI', 'ASSOCIATION', 'MICRO-ENTREPRISE', 'EIRL'];

/** SIREN = 9 premiers chiffres du SIRET (accepte aussi un SIREN seul) */
export function sirenDe(siren: unknown, siret?: unknown): string | null {
  for (const v of [siren, siret]) {
    const d = String(v ?? '').replace(/\D/g, '');
    if (d.length === 9) return d;
    if (d.length > 9) return d.padStart(14, '0').slice(0, 9);
  }
  return null;
}

type DossierRef = { siren?: string; siret?: string; forme?: string; exercice?: string };
const todayD = (): D => {
  const n = new Date();
  return { y: n.getFullYear(), m: n.getMonth() + 1, d: n.getDate() };
};
const sansAppel = (situation: string, diagnostic: string, siren = ''): DepotsComptes => ({
  siren,
  situation,
  lignes: [],
  annees: [],
  nbManquants: 0,
  controle: '-',
  clotureActuelle: '-',
  diagnostic,
  verifieLe: new Date().toISOString(),
});

function preControle(p: DossierRef): DepotsComptes | string {
  const forme = String(p.forme || '').trim().toUpperCase();
  if (FORMES_NON_CONCERNEES.includes(forme)) return sansAppel('Non concerné', `Forme ${p.forme} : pas de dépôt de comptes au registre du commerce`);
  const siren = sirenDe(p.siren, p.siret);
  if (!siren) return sansAppel('SIRET manquant dans la BDD', 'Renseignez le SIRET (ou le SIREN) dans la fiche du client');
  return siren;
}

/** Dernier résultat connu, sans nouvel appel (null si jamais vérifié). */
export function cachedDepots(p: DossierRef): DepotsComptes | null {
  const pre = preControle(p);
  if (typeof pre !== 'string') return pre;
  const b = loadCache()[pre];
  if (!b) return null;
  return { ...analyserDepots(pre, b.code, b.liste, todayD(), p.exercice), verifieLe: b.at };
}

export async function depotsComptes(p: DossierRef, refresh = false): Promise<DepotsComptes> {
  const pre = preControle(p);
  if (typeof pre !== 'string') return pre;
  const siren = pre;
  const c = loadCache()[siren];
  if (!refresh && c && Date.now() - Date.parse(c.at) < 24 * 3600_000) return { ...analyserDepots(siren, c.code, c.liste, todayD(), p.exercice), verifieLe: c.at };
  const r = await chercher(siren);
  if (r.code !== 200 && r.liste.length === 0) {
    // Erreur de connexion : jamais mise en cache ; le dernier résultat valide reste affiché s'il existe
    if (c) return { ...analyserDepots(siren, c.code, c.liste, todayD(), p.exercice), verifieLe: c.at, diagnostic: `BODACC injoignable (HTTP ${r.code}) — dernier résultat connu du ${new Date(c.at).toLocaleDateString('fr-FR')}` };
    return analyserDepots(siren, r.code, r.liste, todayD(), p.exercice);
  }
  const at = new Date().toISOString();
  loadCache()[siren] = { code: r.code, liste: r.liste, at };
  saveCache();
  return { ...analyserDepots(siren, r.code, r.liste, todayD(), p.exercice), verifieLe: at };
}
