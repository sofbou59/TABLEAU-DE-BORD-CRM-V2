import crypto from 'crypto';
import express, { Router } from 'express';
import * as XLSX from 'xlsx';
import { getRevision, setEntry } from './store';
import { PROSPECTS_KEY, getDossiers } from './dossiers';
import { encryptPlainRibs, isIbanValid } from './access';
import { audit } from './audit';

/**
 * Import des dossiers clients existants depuis le classeur BDD du cabinet (BDD.xlsm ou un export .xlsx).
 * Le classeur est seulement LU (les macros ne sont ni exécutées ni conservées). Deux temps : analyse avec aperçu,
 * puis confirmation par l'administrateur. Un client déjà présent (même N° de dossier ou même SIREN) n'est pas dupliqué.
 */

/** En-tête normalisé : majuscules, sans accents, séparateurs → « _ ». */
const norm = (h: string) =>
  String(h || '')
    .normalize('NFD')
    .replace(/[̀-ͯ]/g, '')
    .toUpperCase()
    .replace(/[^A-Z0-9]+/g, '_')
    .replace(/^_+|_+$/g, '');

// Colonnes reconnues (noms du classeur BDD, des champs de fusion et des exports du CRM)
const COLONNES: Record<string, string[]> = {
  numClient: ['N_CLIENT', 'NUM_CLIENT', 'NUMERO_CLIENT', 'N_DOSSIER', 'NUM_DOSSIER', 'NUMERO_DOSSIER', 'CODE_CLIENT', 'N'],
  statut: ['STATUT'],
  forme: ['FORME', 'FORME_JURIDIQUE'],
  raisonSociale: ['RAISON_SOCIALE', 'DENOMINATION', 'SOCIETE', 'NOM_SOCIETE', 'CLIENT', 'NOM_DU_CLIENT'],
  collaborateur: ['COLLABORATEUR', 'NOM_CHEF_MISSION', 'CHEF_DE_MISSION'],
  expertComptable: ['EXPERT_COMPTABLE', 'NOM_EXPERT_COMPTABLE'],
  honoHT: ['HONO_HT', 'HONO_HT_AN', 'HONORAIRES_HT', 'HONORAIRES'],
  ttcMois: ['TTC_MOIS', 'TTC_MENSUEL', 'MENSUALITE_TTC'],
  periodicite: ['PERIODICITE'],
  exercice: ['EXERCICE', 'CLOTURE', 'DATE_CLOTURE', 'DATE_DE_CLOTURE'],
  tva: ['TVA', 'REGIME_TVA'],
  repCiv: ['REP_CIV', 'CIVILITE', 'CIV'],
  repNom: ['REP_NOM', 'NOM_DIRIGEANT', 'DIRIGEANT', 'NOM'],
  repPrenom: ['REP_PRENOM', 'PRENOM_DIRIGEANT', 'PRENOM'],
  repTel: ['REP_TEL', 'TEL_CONTACT', 'TELEPHONE', 'TEL', 'PORTABLE', 'MOBILE'],
  repMail: ['REP_MAIL', 'MAIL_CONTACT', 'EMAIL', 'E_MAIL', 'MAIL', 'COURRIEL'],
  capital: ['CAPITAL'],
  siegeSociale: ['SIEGE_SOCIAL', 'SIEGE_SOCIALE', 'ADRESSE', 'ADRESSE_SIEGE'],
  cpSiege: ['CP_SIEGE', 'CODE_POSTAL', 'CP'],
  villeSiege: ['VILLE_SIEGE', 'VILLE'],
  siret: ['SIRET'],
  siren: ['SIREN'],
  rcs: ['RCS'],
  codeApe: ['CODE_APE', 'APE', 'NAF', 'CODE_NAF'],
  activite: ['ACTIVITE'],
  caEstime: ['CA_ESTIME', 'CA', 'CHIFFRE_D_AFFAIRES'],
  effectif: ['EFFECTIF'],
  nbrEcritures: ['NBR_ECRITURES', 'NB_ECRITURES'],
  dateLM: ['DATE_LM'],
  dateCrea: ['DATE_CREA', 'DATE_CREATION'],
  debutFacturation: ['DEBUT_FACTURATION'],
  datePrlv: ['DATE_PRLV'],
  paysBq: ['PAYS_BQ'],
  iban: ['IBAN'],
  codeBic: ['CODE_BIC', 'BIC'],
  banqueNom: ['BANQUE_N_1', 'BANQUE', 'NOM_BANQUE'],
  dateMandatSepa: ['DATE_MANDAT_SEPA'],
  dateMandatInpi: ['DATE_MANDAT_INPI'],
  dateMandatTdfc: ['DATE_MANDAT_TDFC'],
};
const NUMERIQUES = new Set(['honoHT', 'ttcMois', 'capital', 'caEstime', 'effectif', 'nbrEcritures']);
const DATES = new Set(['dateLM', 'dateCrea', 'debutFacturation', 'datePrlv', 'dateMandatSepa', 'dateMandatInpi', 'dateMandatTdfc']);

const pad = (n: number) => String(n).padStart(2, '0');
const isoOf = (d: Date) => `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`;
function toIsoDate(v: unknown): string {
  if (v instanceof Date && !isNaN(v.getTime())) return isoOf(v);
  const s = String(v ?? '').trim();
  const m = s.match(/^(\d{1,2})[/.-](\d{1,2})[/.-](\d{4})$/);
  if (m) return `${m[3]}-${pad(+m[2])}-${pad(+m[1])}`;
  return /^\d{4}-\d{2}-\d{2}/.test(s) ? s.slice(0, 10) : s;
}
function toNumber(v: unknown): number {
  if (typeof v === 'number') return v;
  const n = Number(String(v ?? '').replace(/[€\s ]/g, '').replace(',', '.'));
  return Number.isFinite(n) ? n : 0;
}

interface Analyse {
  feuille: string;
  reconnues: { colonne: string; champ: string }[];
  ignorees: string[];
  dossiers: any[];
  lignes: { ligne: number; numClient?: number; nom: string; siren: string; contact: string; statut: string; etat: 'nouveau' | 'deja_present' | 'invalide'; motif?: string }[];
}

function analyser(buf: Buffer, social = false): Analyse {
  const wb = XLSX.read(buf, { type: 'buffer', cellDates: true, bookVBA: false });
  const feuille = wb.SheetNames.find((n) => norm(n) === 'BDD') || wb.SheetNames[0];
  if (!feuille) throw new Error('Classeur vide.');
  const rows: Record<string, unknown>[] = XLSX.utils.sheet_to_json(wb.Sheets[feuille], { defval: '', raw: true });
  const entetes = rows.length ? Object.keys(rows[0]) : [];
  // En-tête du classeur → champ du CRM (première colonne trouvée pour chaque champ)
  const map = new Map<string, string>();
  const reconnues: Analyse['reconnues'] = [];
  for (const [champ, alias] of Object.entries(COLONNES)) {
    const h = entetes.find((e) => alias.includes(norm(e)) && !map.has(e));
    if (h) {
      map.set(h, champ);
      reconnues.push({ colonne: h, champ });
    }
  }
  if (!reconnues.some((r) => r.champ === 'raisonSociale') && !reconnues.some((r) => r.champ === 'repNom')) {
    throw new Error(`Colonnes « RAISON SOCIALE » ou « REP NOM » introuvables dans la feuille « ${feuille} ».`);
  }
  const existants = getDossiers();
  // Base paie : numéros de la structure sociale ; un client déjà présent (même SIREN) est relié à la paie au lieu d'être recréé
  const nums = new Set(existants.map((p) => String((social ? p.numClientSocial : p.numClient) ?? '')).filter(Boolean));
  const parSiren = new Map(existants.filter((p) => String(p.siren || '').replace(/\D/g, '').length === 9).map((p) => [String(p.siren).replace(/\D/g, ''), p]));
  const sirens = new Set(parSiren.keys());
  const vus = new Set<string>();
  const dossiers: any[] = [];
  const lignes: Analyse['lignes'] = [];

  rows.forEach((row, i) => {
    const p: any = {};
    for (const [h, champ] of map) {
      const v = row[h];
      if (v === '' || v === null || v === undefined) continue;
      if (NUMERIQUES.has(champ)) p[champ] = toNumber(v);
      else if (DATES.has(champ)) p[champ] = toIsoDate(v);
      else if (champ === 'numClient') p.numClient = Number(String(v).replace(/\D/g, '')) || undefined;
      else if (champ === 'exercice') p.exercice = v instanceof Date ? `${pad(v.getDate())}/${pad(v.getMonth() + 1)}` : String(v).trim().slice(0, 10);
      else p[champ] = String(v).trim();
    }
    const nom = p.raisonSociale || [p.repPrenom, p.repNom].filter(Boolean).join(' ');
    if (!nom) return; // ligne vide
    p.siret = String(p.siret || '').replace(/\D/g, '');
    p.siren = String(p.siren || p.siret.slice(0, 9)).replace(/\D/g, '');
    const ligne = {
      ligne: i + 2,
      numClient: p.numClient,
      nom,
      siren: p.siren,
      contact: [p.repTel, p.repMail].filter(Boolean).join(' · '),
      statut: !p.statut || String(p.statut).trim().toUpperCase() === 'ACTIF' ? 'ACTIF' : 'ARCHIVE',
    };
    const cle = p.numClient ? `n${p.numClient}` : p.siren.length === 9 ? `s${p.siren}` : '';
    const existant = p.siren.length === 9 ? parSiren.get(p.siren) : undefined;
    if (social && existant && !existant.structures?.social && !(p.numClient && nums.has(String(p.numClient)))) {
      if (cle && vus.has(cle)) return void lignes.push({ ...ligne, etat: 'invalide', motif: 'Doublon dans le classeur' });
      if (cle) vus.add(cle);
      dossiers.push({ ...p, _lierA: existant.id });
      lignes.push({ ...ligne, etat: 'nouveau', motif: `Client déjà présent : la paie sera reliée à son dossier (${existant.raisonSociale || existant.repNom})` });
      return;
    }
    if ((p.numClient && nums.has(String(p.numClient))) || (p.siren.length === 9 && sirens.has(p.siren) && (!social || existant?.structures?.social))) {
      lignes.push({ ...ligne, etat: 'deja_present', motif: 'Déjà dans le CRM (même N° de dossier ou SIREN)' });
      return;
    }
    if (cle && vus.has(cle)) {
      lignes.push({ ...ligne, etat: 'invalide', motif: 'Doublon dans le classeur' });
      return;
    }
    if (cle) vus.add(cle);
    const remarques: string[] = [];
    if (p.iban && !isIbanValid(p.iban)) {
      remarques.push('IBAN invalide non importé');
      delete p.iban;
    }
    dossiers.push(p);
    lignes.push({ ...ligne, etat: 'nouveau', motif: remarques.join(' ; ') || undefined });
  });
  return { feuille, reconnues, ignorees: entetes.filter((e) => !map.has(e)), dossiers, lignes };
}

// Analyses en attente de confirmation (15 min), jamais écrites sur disque
const enAttente = new Map<string, { at: number; login: string; dossiers: any[]; fichier: string; social: boolean }>();
setInterval(() => {
  for (const [k, v] of enAttente) if (Date.now() - v.at > 15 * 60_000) enAttente.delete(k);
}, 60_000).unref();

export function importBddRouter(): Router {
  const r = express.Router();
  r.use((req, res, next) => (req.user?.role === 'admin' ? next() : res.status(403).json({ error: 'Import réservé aux administrateurs.' })));

  r.post('/analyse', express.raw({ type: () => true, limit: 25 * 1024 * 1024 }), (req, res) => {
    const buf = req.body as Buffer;
    if (!Buffer.isBuffer(buf) || buf.subarray(0, 2).toString('latin1') !== 'PK') {
      return res.status(400).json({ error: 'Déposez le classeur Excel (.xlsm ou .xlsx).' });
    }
    try {
      const social = req.query.structure === 'social';
      const a = analyser(buf, social);
      const token = crypto.randomBytes(16).toString('hex');
      const fichier = String(req.query.nom || 'classeur').slice(0, 120);
      enAttente.set(token, { at: Date.now(), login: req.user!.login, dossiers: a.dossiers, fichier, social });
      res.json({ token, feuille: a.feuille, reconnues: a.reconnues, ignorees: a.ignorees, lignes: a.lignes });
    } catch (e: any) {
      res.status(400).json({ error: `Classeur illisible : ${e.message}` });
    }
  });

  r.post('/confirmer', (req, res) => {
    const job = enAttente.get(String(req.body?.token || ''));
    if (!job || job.login !== req.user!.login) return res.status(410).json({ error: 'Analyse expirée : déposez à nouveau le classeur.' });
    enAttente.delete(String(req.body.token));
    const statut = req.body?.statut === 'ARCHIVE' ? 'ARCHIVE' : 'ACTIF';
    const liste = getDossiers();
    const social = job.social;
    const nums = new Set(liste.map((p) => String((social ? p.numClientSocial : p.numClient) ?? '')).filter(Boolean));
    const sirens = new Set(liste.filter((p) => !social || p.structures?.social).map((p) => String(p.siren || '')).filter((s) => s.length === 9));
    let relies = 0;
    let id = Math.max(Date.now(), ...liste.map((p) => Number(p.id) || 0)) + 1;
    const now = new Date();
    const nouveaux: any[] = [];
    for (const d of job.dossiers) {
      // Revérification au moment de l'import (un collègue a pu créer le dossier entre-temps)
      if ((d.numClient && nums.has(String(d.numClient))) || (d.siren?.length === 9 && sirens.has(d.siren))) continue;
      if (d._lierA) {
        // Client comptable existant : on le relie à la paie (structure sociale + N° de dossier paie), sans toucher au reste
        const i = liste.findIndex((p) => p.id === d._lierA);
        if (i < 0 || liste[i].structures?.social) continue;
        liste[i] = {
          ...liste[i],
          structures: { compta: liste[i].structures?.compta ?? true, social: true },
          numClientSocial: d.numClient || liste[i].numClientSocial,
          historique: [...(liste[i].historique || []), { at: now.toLocaleString('fr-FR'), msg: `Paie reliée depuis ${job.fichier} (N° paie ${d.numClient || '—'}) par ${req.user!.login}` }],
        };
        relies++;
        if (d.numClient) nums.add(String(d.numClient));
        continue;
      }
      const { numClient, _lierA, ...reste } = d;
      nouveaux.push({
        stage: 9,
        forme: '',
        raisonSociale: '',
        collaborateur: '',
        expertComptable: '',
        source: 'Import BDD',
        caEstime: 0,
        effectif: 0,
        nbrEcritures: 0,
        honoHT: 0,
        ttcMois: 0,
        periodicite: 'Mensuelle',
        exercice: '',
        tva: '',
        repCiv: '',
        repNom: '',
        repPrenom: '',
        repTel: '',
        repMail: '',
        siegeSociale: '',
        cpSiege: '',
        villeSiege: '',
        capital: 0,
        siret: '',
        siren: '',
        rcs: '',
        codeApe: '',
        activite: '',
        dateLM: '',
        dateCrea: '',
        debutFacturation: '',
        datePrlv: '',
        paysBq: '',
        iban: '',
        codeBic: '',
        banqueNom: '',
        missionsSelectionnees: [],
        circuitSignature: 'yousign_q3',
        ...reste,
        ...(social ? { numClientSocial: numClient, structures: { compta: false, social: true } } : { numClient }),
        // Colonne STATUT de la BDD : ACTIF (ou vide) → client actif ; toute autre valeur (ARCHIVE, PARTI, RADIÉ…) → archivé
        statut: !d.statut || String(d.statut).trim().toUpperCase() === 'ACTIF' ? statut : 'ARCHIVE',
        id: id++,
        importeLe: now.toISOString(),
        creeRev: getRevision() + 1,
        historique: [{ at: now.toLocaleString('fr-FR'), msg: `Dossier importé depuis ${job.fichier} par ${req.user!.login}` }],
      });
      if (d.numClient) nums.add(String(d.numClient));
      if (d.siren?.length === 9) sirens.add(d.siren);
    }
    encryptPlainRibs(nouveaux);
    if (nouveaux.length || relies) setEntry(PROSPECTS_KEY, JSON.stringify([...liste, ...nouveaux]), req.user!.login);
    audit({ login: req.user!.login, action: 'dossier.import', detail: `${social ? 'Paie' : 'Compta'} : ${nouveaux.length} dossier(s) importé(s), ${relies} relié(s) depuis ${job.fichier}` });
    res.json({ importes: nouveaux.length, relies, ignores: job.dossiers.length - nouveaux.length - relies });
  });

  return r;
}
