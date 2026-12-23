import { ProspectClient } from '../types';
import { UserProfile } from './userSession';
import { formatIban } from './calculations';

/**
 * Valeurs des champs de fusion des modèles Word du cabinet (mêmes noms que les colonnes de BDD.xlsm).
 */

const MONTHS = ['janvier', 'février', 'mars', 'avril', 'mai', 'juin', 'juillet', 'août', 'septembre', 'octobre', 'novembre', 'décembre'];

function parseDate(v?: string): Date | null {
  if (!v) return null;
  const fr = /^(\d{1,2})\/(\d{1,2})\/(\d{4})$/.exec(v.trim());
  if (fr) return new Date(Number(fr[3]), Number(fr[2]) - 1, Number(fr[1]));
  if (/^\d{4}-\d{2}(-\d{2})?/.test(v)) return new Date(v.length === 7 ? `${v}-01T12:00:00` : `${v.slice(0, 10)}T12:00:00`);
  return null;
}

const toIso = (d: Date) => `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
const monthLabel = (v?: string) => {
  const d = parseDate(v);
  return d ? `${MONTHS[d.getMonth()]} ${d.getFullYear()}` : v || '';
};
const money = (n?: number) =>
  n || n === 0 ? n.toLocaleString('fr-FR', { minimumFractionDigits: 2, maximumFractionDigits: 2 }).replace(/ | /g, ' ') : '';
const int = (n?: number) => (n || n === 0 ? n.toLocaleString('fr-FR').replace(/ | /g, ' ') : '');
const yesNo = (b?: boolean) => (b === undefined ? '' : b ? 'Oui' : 'Non');
const formatSiret = (s?: string) => (s || '').replace(/\D/g, '').replace(/^(\d{3})(\d{3})(\d{3})(\d{5})$/, '$1 $2 $3 $4');

/** Retrouve « Prénom NOM » d'un collaborateur à partir d'un libellé comme « F. Morouche ». */
function fullName(label: string | undefined, team: UserProfile[]): string {
  if (!label) return '';
  const nom = label.replace(/^[A-Z]\.\s*/i, '').trim().toUpperCase();
  const p = team.find((t) => t.nom.toUpperCase() === nom || `${t.prenom} ${t.nom}`.toUpperCase() === label.toUpperCase());
  return p ? `${p.prenom} ${p.nom}` : label;
}

/** Date de fin par défaut du 1er exercice : prochaine date de clôture (ex. « 31/12 »). */
function defaultFin1erExo(p: ProspectClient): string {
  const m = /^(\d{1,2})\/(\d{1,2})/.exec(p.exercice || '31/12');
  if (!m) return '';
  const now = new Date();
  let d = new Date(now.getFullYear(), Number(m[2]) - 1, Number(m[1]));
  if (d < now) d = new Date(now.getFullYear() + 1, Number(m[2]) - 1, Number(m[1]));
  return toIso(d);
}

/** Raison sociale sans la forme juridique en tête (« SARL Dupont » → « Dupont » quand la forme est SARL). */
export function raisonSansForme(p: ProspectClient): string {
  const rs = (p.raisonSociale || '').trim();
  const f = (p.forme || '').trim();
  return f && rs.toUpperCase().startsWith(`${f.toUpperCase()} `) ? rs.slice(f.length).trim() : rs;
}

export function buildLmValues(p: ProspectClient, team: UserProfile[]): Record<string, string> {
  const lm = p.lm || {};
  const debutFact = p.debutFacturation;
  const prlvIsDate = Boolean(parseDate(p.datePrlv));
  return {
    RAISON_SOCIALE: raisonSansForme(p),
    FORME: p.forme || '',
    REP_CIV: p.repCiv || '',
    REP_NOM: (p.repNom || '').toUpperCase(),
    REP_PRENOM: p.repPrenom || '',
    SIEGE_SOCIALE: p.siegeSociale || '',
    CP_SIEGE: p.cpSiege || '',
    VILLE_SIEGE: (p.villeSiege || '').toUpperCase(),
    SIRET: formatSiret(p.siret),
    // Greffe d'immatriculation (« R.C.S LILLE METROPOLE ») : mandat INPI
    RCS: (p.rcs || '').toUpperCase(),
    TEL_CONTACT: p.repTel || '',
    MAIL_CONTACT: p.repMail || '',
    DATE_LM: frDate(p.dateLM) || frDate(toIso(new Date())),
    DATE_CREA: frDate(p.dateCrea),
    CA_ESTIME: int(p.caEstime),
    EFFECTIF: int(p.effectif ?? 0),
    ACTIVITE: p.activite || '',
    CODE_APE: p.codeApe || '',
    NBR_ECRITURES: int(p.nbrEcritures),
    SUIVI_PAR_CAB_: yesNo(lm.suiviParCabinet),
    RAISON_SOC_ANCIEN_COMPTABLE: lm.suiviParCabinet ? lm.ancienComptableNom || '' : '',
    ADRESSE_ANCIEN_COMPTABLE: lm.suiviParCabinet ? lm.ancienComptableAdresse || '' : '',
    TEL_ANCIEN_COMPTABLE: lm.suiviParCabinet ? lm.ancienComptableTel || '' : '',
    MAIL_ANCIEN_COMPTABLE: lm.suiviParCabinet ? lm.ancienComptableMail || '' : '',
    BILAN_ANCIEN_EXO_: yesNo(lm.bilanAncienExo),
    RETARD_BILAN_: lm.bilanAncienExo ? yesNo(lm.retardBilan) : lm.bilanAncienExo === false ? 'Non' : '',
    DIFF_FINANCIERES_: yesNo(lm.difficultesFinancieres),
    CIV_EXPERT_COMPTABLE: lm.expertCiv || 'M.',
    NOM_EXPERT_COMPTABLE: fullName(p.expertComptable, team),
    CIV_CHEF_MISSION: lm.chefMissionCiv || 'M.',
    NOM_CHEF_MISSION: fullName(p.collaborateur, team),
    DEBUT_1ER_EXO: frDate(lm.debut1erExo),
    FIN_1ER_EXO: frDate(lm.fin1erExo || defaultFin1erExo(p)),
    HONO_HT: money(p.honoHT),
    TTC__MOIS: money(p.ttcMois),
    DEBUT_FACTURATION: monthLabel(debutFact),
    DATE_PRLV: prlvIsDate ? monthLabel(p.datePrlv) : monthLabel(debutFact),
    PAYS_BQ: p.paysBq || 'FRANCE',
    IBAN: formatIban(p.iban || ''),
    CODE_BIC: (p.codeBic || '').toUpperCase(),
  };
}

/** Libellés lisibles des champs, pour signaler ce qui manque avant génération. */
export const LM_FIELD_LABELS: Record<string, string> = {
  RAISON_SOCIALE: 'Raison sociale',
  SIEGE_SOCIALE: 'Adresse du siège',
  SIRET: 'SIRET',
  RCS: 'Greffe (RCS)',
  DATE_CREA: 'Date de création',
  CA_ESTIME: 'CA estimé',
  ACTIVITE: 'Activité',
  CODE_APE: 'Code APE',
  NBR_ECRITURES: 'Nombre d’écritures',
  SUIVI_PAR_CAB_: 'Déjà suivie par un cabinet ?',
  BILAN_ANCIEN_EXO_: 'Bilan d’un exercice écoulé ?',
  DIFF_FINANCIERES_: 'Difficultés financières ?',
  NOM_EXPERT_COMPTABLE: 'Expert-comptable',
  NOM_CHEF_MISSION: 'Chef de mission',
  DEBUT_1ER_EXO: 'Début du 1er exercice',
  FIN_1ER_EXO: 'Fin du 1er exercice',
  HONO_HT: 'Honoraires HT',
  TTC__MOIS: 'Mensualité TTC',
  DEBUT_FACTURATION: 'Début de facturation',
  IBAN: 'IBAN',
  CODE_BIC: 'BIC',
  REP_NOM: 'Nom du dirigeant',
  MAIL_CONTACT: 'E-mail du dirigeant',
  TEL_CONTACT: 'Téléphone du dirigeant',
};

// ─── Structure sociale (Q3 Social) ──────────────────────────────────────

export const SOCIAL_EMAIL_DEFAULT = 'centralepaye@outlook.fr';

/**
 * Structure d'un dossier = celle de l'espace : chaque structure (Q3 Expertise, Q3 Social, Consulting) a son propre
 * espace, avec sa base ; un dossier de l'espace paie est un dossier paie.
 */
let structureEspace: 'compta' | 'social' | 'conseil' = 'compta';
/** Fixée au démarrage : par le serveur (variable STRUCTURE) et par le navigateur (identité reçue du serveur). */
export const fixerStructureEspace = (s: 'compta' | 'social' | 'conseil') => {
  structureEspace = s;
};
export const structuresOf = (_p?: ProspectClient) => ({ compta: structureEspace !== 'social', social: structureEspace === 'social' });

const frDate = (v?: string) => {
  const d = parseDate(v);
  return d ? `${String(d.getDate()).padStart(2, '0')}/${String(d.getMonth() + 1).padStart(2, '0')}/${d.getFullYear()}` : v || '';
};

/** Champs du contrat Q3 Social (mêmes noms que la base de la structure sociale). */
export function buildSocialValues(p: ProspectClient, team: UserProfile[], socialEmail = SOCIAL_EMAIL_DEFAULT): Record<string, string> {
  const s = p.social || {};
  const gp = team.find((t) => t.id === s.gestionnaireId);
  return {
    RAISON_SOCIALE: raisonSansForme(p),
    FORME: p.forme || '',
    REP_CIV: p.repCiv || '',
    REP_NOM: (p.repNom || '').toUpperCase(),
    REP_PRENOM: p.repPrenom || '',
    SIEGE_SOCIALE: p.siegeSociale || '',
    CP_SIEGE: p.cpSiege || '',
    VILLE_SIEGE: (p.villeSiege || '').toUpperCase(),
    SIREN: (p.siren || p.siret || '').replace(/\D/g, '').slice(0, 9).replace(/^(\d{3})(\d{3})(\d{3})$/, '$1 $2 $3'),
    N_CONTRAT: s.numContrat || (p.numClientSocial ? `${new Date().getFullYear()}-${String(p.numClientSocial).padStart(3, '0')}` : ''),
    DATE_CONTRAT: frDate(s.dateContrat) || frDate(toIso(new Date())),
    DEBUT_MISSION: monthLabel(s.debutMission),
    NB_ETAB: s.nbEtablissements !== undefined ? String(s.nbEtablissements) : '1',
    NB_SAL: s.nbSalaries !== undefined ? String(s.nbSalaries) : String(p.effectif ?? ''),
    CCN: s.conventionCollective || '',
    CIV_GP: s.gestionnaireCiv || (gp ? 'Mme' : ''),
    NOM_GP: (gp?.nom || '').toUpperCase(),
    PRE_GP: gp?.prenom || '',
    TEL_GP: gp?.tel || '',
    MAIL_GP: socialEmail,
  };
}

export const SOCIAL_FIELD_LABELS: Record<string, string> = {
  N_CONTRAT: 'N° de contrat',
  DEBUT_MISSION: 'Mois de démarrage de la paie',
  NB_SAL: 'Nombre de salariés',
  CCN: 'Convention collective',
  NOM_GP: 'Gestionnaire de paie',
  REP_NOM: 'Nom du dirigeant',
  SIEGE_SOCIALE: 'Adresse du siège',
};

/**
 * Informations nécessaires à la lettre de mission encore vides, adaptées à la situation du dossier :
 * pas de SIRET / date de création pour une société en création, pas d'ancien exercice si non suivi, etc.
 */
export function lmMissingFields(p: ProspectClient, team: UserProfile[]): string[] {
  const st = structuresOf(p);
  const out: string[] = [];
  if (st.compta) {
    const v = buildLmValues(p, team);
    const required = ['RAISON_SOCIALE', 'SIEGE_SOCIALE', 'ACTIVITE', 'NOM_EXPERT_COMPTABLE', 'DEBUT_1ER_EXO', 'FIN_1ER_EXO', 'HONO_HT', 'TTC__MOIS', 'DEBUT_FACTURATION', 'REP_NOM', 'MAIL_CONTACT'];
    if (!p.isSocieteACreer) required.push('SIRET', 'DATE_CREA');
    // Prélèvement : IBAN et BIC demandés seulement une fois le RIB reçu ou validé
    const rib = p.pieces?.rib_societe?.statut;
    if (rib === 'validee' || rib === 'a_controler' || rib === 'recue') required.push('IBAN', 'CODE_BIC');
    for (const k of required) {
      const val = String(v[k] ?? '').trim();
      if (!val || val === '0' || val === '0,00') out.push(LM_FIELD_LABELS[k] || k);
    }
    if (!(p.missionsSelectionnees || []).length) out.push('Missions (étape 3)');
  }
  if (st.social) {
    const s = p.social || {};
    if (!s.debutMission) out.push('Paie : mois de démarrage');
    if (!s.nbSalaries) out.push('Paie : nombre de salariés');
    if (!s.conventionCollective) out.push('Paie : convention collective');
  }
  return out;
}
