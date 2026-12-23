import type { MissionPole } from '../types';
import { POLE_ORDER, getPoleName } from './poles';
/**
 * Gestion du catalogue paramétrable des pièces demandées aux clients & prospects
 * Q3 Expertise
 */

export interface PieceDemandeeConfig {
  id: string;
  label: string;
  category: 'compta' | 'social';
  categoryLabel: string;
  detail: string;
  mandatory: boolean;
  isCustom?: boolean;
  /** entree : demandé à l'entrée en relation (défaut) ; cloture : demandé pour la préparation des comptes annuels */
  contexte?: 'entree' | 'cloture';
  /** Seulement pour la reprise d'une société existante (pas pour une société en création) */
  siReprise?: boolean;
  /** Famille = un des 4 pôles métiers (nom modifiable dans Paramètres › 8, repris partout) */
  pole?: MissionPole;
}

/** Pôle (famille) d'une pièce : celui enregistré, sinon déduit de l'ancienne famille. */
export function poleOfPiece(p: Pick<PieceDemandeeConfig, 'pole' | 'category' | 'categoryLabel'>): MissionPole {
  if (p.pole) return p.pole;
  const l = (p.categoryLabel || '').toLowerCase();
  if (p.category === 'social' || l.includes('social') || l.includes('paie')) return 'social';
  if (l.includes('juridique')) return 'juridique';
  if (l.includes('conseil') || l.includes('gestion')) return 'conseil';
  return 'presentation_comptes';
}
/** Nom de famille affiché = nom du pôle */
export const familleOfPiece = (p: Pick<PieceDemandeeConfig, 'pole' | 'category' | 'categoryLabel'>) => getPoleName(poleOfPiece(p));

export const INITIAL_PIECES_DEMANDEES: PieceDemandeeConfig[] = [
  // 1. Partie comptable, fiscale et juridique
  {
    id: 'mail_admin',
    label: 'Confirmation du mail de contact administratif',
    category: 'compta',
    categoryLabel: '1. Comptable & Fiscal',
    detail: 'Nous confirmer le mail de contact administratif de la société',
    mandatory: true,
  },
  {
    id: 'cni_associes',
    label: "Pièce d'identité (CNI ou passeport) pour chaque associé et dirigeant",
    category: 'compta',
    categoryLabel: '1. Comptable & Fiscal',
    detail: "Pièce d’identité en cours de validité (CNI recto-verso ou passeport)",
    mandatory: true,
  },
  {
    id: 'carte_vitale_associes',
    label: 'Carte vitale des associés / DG',
    category: 'compta',
    categoryLabel: '1. Comptable & Fiscal',
    detail: 'Copie de la carte vitale ou attestation de droits CPAM',
    mandatory: true,
  },
  {
    id: 'justif_dom_associes',
    label: 'Justificatif de domicile des associés / DG (< 3 mois)',
    category: 'compta',
    categoryLabel: '1. Comptable & Fiscal',
    detail: 'Justificatif de domicile personnel de moins de 3 mois',
    mandatory: true,
  },
  {
    id: 'avis_impot',
    label: 'Dernier avis d’imposition des associés / dirigeant',
    category: 'compta',
    categoryLabel: '1. Comptable & Fiscal',
    detail: 'Dernier avis d’imposition complet',
    mandatory: true,
  },
  {
    id: 'mail_perso',
    label: 'Adresse mail personnelle des associés / dirigeant',
    category: 'compta',
    categoryLabel: '1. Comptable & Fiscal',
    detail: 'Adresse mail personnelle de chaque associé et dirigeant',
    mandatory: true,
  },
  {
    id: 'tel_president',
    label: 'Numéro de téléphone personnel du dirigeant',
    category: 'compta',
    categoryLabel: '1. Comptable & Fiscal',
    detail: 'Numéro de téléphone portable personnel du dirigeant',
    mandatory: true,
  },
  {
    id: 'rib_societe',
    label: 'RIB de votre société',
    category: 'compta',
    categoryLabel: '1. Comptable & Fiscal',
    detail: 'Relevé d’Identité Bancaire (RIB) officiel au nom de la société',
    mandatory: true,
  },
  {
    id: 'memento_fiscal',
    label: 'Mémento fiscal de la société',
    category: 'compta',
    categoryLabel: '1. Comptable & Fiscal',
    detail: 'Mémento fiscal délivré par le SIE (Services des Impôts des Entreprises)',
    mandatory: true,
    siReprise: true,
  },
  {
    id: 'baux_commerciaux',
    label: 'Baux commerciaux des différents établissements',
    category: 'compta',
    categoryLabel: '1. Comptable & Fiscal',
    detail: 'Baux commerciaux signés des différents locaux d’exploitation',
    mandatory: false,
  },
  {
    id: 'ancien_cabinet',
    label: 'Coordonnées postales de votre ancien cabinet comptable',
    category: 'compta',
    categoryLabel: '1. Comptable & Fiscal',
    detail: 'Nom et coordonnées postales complètes de votre précédent confrère pour lettre de confraternité',
    mandatory: true,
    siReprise: true,
  },
  {
    id: 'kbis',
    label: 'Extrait Kbis récent ou avis INSEE',
    category: 'compta',
    categoryLabel: '1. Comptable & Fiscal',
    detail: 'Extrait Kbis datant de moins de 3 mois',
    mandatory: true,
  },
  {
    id: 'statuts',
    label: 'Statuts constitutifs ou à jour signés',
    category: 'compta',
    categoryLabel: '1. Comptable & Fiscal',
    detail: 'Statuts complets et paraphés de la société',
    mandatory: true,
  },

  // 2. Partie sociale
  {
    id: 'contrats_dpae',
    label: 'Contrats de travail et DPAE des salariés en poste',
    category: 'social',
    categoryLabel: '2. Social & Paie',
    detail: 'L’ensemble des contrats de travail et DPAE des salariés en poste actuellement, avec copie recto-verso de la pièce d’identité en cours de validité, carte vitale et justificatif de domicile',
    mandatory: false,
  },
  {
    id: 'acces_organismes',
    label: 'Identifiants et accès aux organismes sociaux (URSSAF, retraite, prévoyance)',
    category: 'social',
    categoryLabel: '2. Social & Paie',
    detail: 'Les identifiants et accès aux comptes URSSAF, retraite, prévoyance, mutuelle (si disponibles) et contrat, médecine du travail',
    mandatory: false,
  },
  {
    id: 'export_silae',
    label: 'Export complet du dossier SILAE (à demander à l’ancien cabinet)',
    category: 'social',
    categoryLabel: '2. Social & Paie',
    detail: 'L’export complet du dossier SILAE à demander à votre ancien cabinet comptable',
    mandatory: false,
    siReprise: true,
  },
  // 3. Compléments issus de la liste « Reprise d'un dossier » du cabinet (1_07 demande de documents)
  { id: "r_liste_associes", label: "Liste des associés et des dirigeants avec leurs coordonnées", category: "compta", categoryLabel: "Juridique", detail: "Liste des associés / membres du conseil d'administration ou du directoire et leurs coordonnées", mandatory: true, contexte: 'entree' },
  { id: "r_organigramme", label: "Organigramme récent de la structure", category: "compta", categoryLabel: "Juridique", detail: "Organigramme récent de la structure (et des sociétés liées)", mandatory: false, contexte: 'entree' },
  { id: "r_pactes", label: "Pactes d'actionnaires", category: "compta", categoryLabel: "Juridique", detail: "Pactes d'actionnaires ou d'associés, s'il en existe", mandatory: false, contexte: 'entree', siReprise: true },
  { id: "r_registre_titres", label: "Registre des mouvements de titres et comptes d'actionnaires", category: "compta", categoryLabel: "Juridique", detail: "Registre des mouvements de titres et comptes d'actionnaires", mandatory: false, contexte: 'entree', siReprise: true },
  { id: "r_pv_ag", label: "Procès-verbaux des assemblées générales des trois derniers exercices", category: "compta", categoryLabel: "Juridique", detail: "Procès-verbaux des assemblées générales des trois derniers exercices", mandatory: true, contexte: 'entree', siReprise: true },
  { id: "r_pv_ca", label: "Procès-verbaux des conseils d'administration / directoires (3 derniers exercices)", category: "compta", categoryLabel: "Juridique", detail: "Procès-verbaux des conseils d'administration ou des directoires des trois derniers exercices, le cas échéant", mandatory: false, contexte: 'entree', siReprise: true },
  { id: "r_rapports_gestion", label: "Rapports de gestion des trois derniers exercices", category: "compta", categoryLabel: "Juridique", detail: "Rapports de gestion des trois derniers exercices", mandatory: false, contexte: 'entree', siReprise: true },
  { id: "r_delegations", label: "Délégations de signature et de pouvoirs", category: "compta", categoryLabel: "Juridique", detail: "Modalités de délégation de signature et de pouvoirs", mandatory: false, contexte: 'entree' },
  { id: "r_acte_propriete", label: "Acte de propriété ou attestation notariée", category: "compta", categoryLabel: "Juridique", detail: "Acte de propriété ou attestation notariée des biens immobiliers de la société", mandatory: false, contexte: 'entree' },
  { id: "r_credit_bail", label: "Contrats de crédit-bail", category: "compta", categoryLabel: "Juridique", detail: "Contrats de crédit-bail en cours", mandatory: false, contexte: 'entree' },
  { id: "r_prets", label: "Contrats de prêt", category: "compta", categoryLabel: "Juridique", detail: "Contrats de prêt et tableaux d'amortissement des emprunts", mandatory: false, contexte: 'entree' },
  { id: "r_assurances", label: "Contrats d'assurance", category: "compta", categoryLabel: "Juridique", detail: "Contrats d'assurance de la société", mandatory: false, contexte: 'entree' },
  { id: "r_conventions", label: "Principales conventions et contrats", category: "compta", categoryLabel: "Juridique", detail: "Principales conventions conclues, contrats de location et de sous-traitance", mandatory: false, contexte: 'entree' },
  { id: "r_nantissements", label: "Nantissements et inscriptions hypothécaires", category: "compta", categoryLabel: "Juridique", detail: "Liste des nantissements, état des inscriptions hypothécaires et autres sûretés", mandatory: false, contexte: 'entree', siReprise: true },
  { id: "r_litiges", label: "État des litiges en cours", category: "compta", categoryLabel: "Juridique", detail: "État des litiges en cours (y compris propriété intellectuelle) et évaluation de l'avocat qui les suit ; risques et litiges non encore déclarés", mandatory: false, contexte: 'entree', siReprise: true },
  { id: "r_association", label: "Associations : récépissé de déclaration et registre spécial", category: "compta", categoryLabel: "Juridique", detail: "Pour une association : récépissé du dépôt en préfecture des dernières modifications et copie du registre spécial", mandatory: false, contexte: 'entree' },
  { id: "r_comptes_annuels", label: "Comptes annuels du dernier exercice", category: "compta", categoryLabel: "Comptable", detail: "Comptes annuels (bilan, compte de résultat, annexe) du dernier exercice clos", mandatory: true, contexte: 'entree', siReprise: true },
  { id: "r_balance", label: "Balance générale et auxiliaire du dernier exercice clos", category: "compta", categoryLabel: "Comptable", detail: "Balance générale et balances auxiliaires du dernier exercice clos", mandatory: true, contexte: 'entree', siReprise: true },
  { id: "r_grand_livre", label: "Grand-livre général et auxiliaire du dernier exercice clos", category: "compta", categoryLabel: "Comptable", detail: "Grand-livre général et grands-livres auxiliaires du dernier exercice clos", mandatory: true, contexte: 'entree', siReprise: true },
  { id: "r_journaux", label: "Journaux comptables", category: "compta", categoryLabel: "Comptable", detail: "Journaux comptables du dernier exercice clos", mandatory: false, contexte: 'entree', siReprise: true },
  { id: "r_fec", label: "Fichier des écritures comptables (FEC) du dernier exercice clos", category: "compta", categoryLabel: "Comptable", detail: "Fichier des écritures comptables (FEC) du dernier exercice clos", mandatory: true, contexte: 'entree', siReprise: true },
  { id: "r_releves_dernier_mois", label: "Relevés bancaires et rapprochement du dernier mois de l'exercice clos", category: "compta", categoryLabel: "Comptable", detail: "Relevés bancaires et rapprochement bancaire du dernier mois du dernier exercice clos", mandatory: true, contexte: 'entree', siReprise: true },
  { id: "r_placements", label: "Relevés des placements financiers", category: "compta", categoryLabel: "Comptable", detail: "Relevés des placements financiers", mandatory: false, contexte: 'entree', siReprise: true },
  { id: "r_immobilisations", label: "Liste des immobilisations et état des amortissements", category: "compta", categoryLabel: "Comptable", detail: "Liste des immobilisations et état des amortissements à la clôture du dernier exercice (avec les factures d'achat si possible)", mandatory: true, contexte: 'entree', siReprise: true },
  { id: "r_stocks", label: "Inventaire des stocks de clôture de l'exercice précédent", category: "compta", categoryLabel: "Comptable", detail: "Inventaire des stocks à la clôture de l'exercice précédent", mandatory: false, contexte: 'entree', siReprise: true },
  { id: "r_cac", label: "Rapports du commissaire aux comptes et rapports d'audit", category: "compta", categoryLabel: "Comptable", detail: "Rapports du commissaire aux comptes du dernier exercice et rapports d'audit (intervenants extérieurs, audit interne)", mandatory: false, contexte: 'entree', siReprise: true },
  { id: "r_procedures", label: "Manuel de procédures administratives et comptables", category: "compta", categoryLabel: "Comptable", detail: "Manuel de procédures administratives et comptables, s'il existe", mandatory: false, contexte: 'entree', siReprise: true },
  { id: "r_liasse", label: "Liasse fiscale du dernier exercice", category: "compta", categoryLabel: "Fiscal", detail: "Liasse fiscale du dernier exercice clos", mandatory: true, contexte: 'entree', siReprise: true },
  { id: "r_tva", label: "Déclarations de TVA du dernier exercice", category: "compta", categoryLabel: "Fiscal", detail: "Déclarations de TVA du dernier exercice", mandatory: true, contexte: 'entree', siReprise: true },
  { id: "r_is", label: "Déclaration d'IS du dernier exercice clos", category: "compta", categoryLabel: "Fiscal", detail: "Déclaration d'impôt sur les sociétés du dernier exercice clos", mandatory: false, contexte: 'entree', siReprise: true },
  { id: "r_cfe", label: "Déclarations CFE / CVAE (acomptes et soldes)", category: "compta", categoryLabel: "Fiscal", detail: "Déclarations CFE / CVAE (acomptes et soldes)", mandatory: false, contexte: 'entree', siReprise: true },
  { id: "r_das2", label: "DAS 2 (déclaration d'honoraires) du dernier exercice", category: "compta", categoryLabel: "Fiscal", detail: "DAS 2 (déclaration des honoraires versés) du dernier exercice clos", mandatory: false, contexte: 'entree', siReprise: true },
  { id: "r_controles", label: "Notifications des derniers contrôles fiscaux et URSSAF", category: "compta", categoryLabel: "Fiscal", detail: "Notifications des derniers contrôles fiscaux et URSSAF", mandatory: false, contexte: 'entree', siReprise: true },
  { id: "r_2042", label: "Déclaration de revenus 2042 de l'année N-1 (dirigeant TNS)", category: "social", categoryLabel: "Social (dirigeant TNS)", detail: "Déclaration de revenus 2042 de l'année civile précédente du dirigeant non salarié", mandatory: false, contexte: 'entree' },
  { id: "r_madelin", label: "Contrats Madelin du dirigeant", category: "social", categoryLabel: "Social (dirigeant TNS)", detail: "Contrats Madelin (retraite, prévoyance) du dirigeant non salarié", mandatory: false, contexte: 'entree' },
  { id: "r_revenus_tns", label: "Historique des revenus du dirigeant sur trois ans", category: "social", categoryLabel: "Social (dirigeant TNS)", detail: "Historique des revenus du dirigeant non salarié sur les trois dernières années", mandatory: false, contexte: 'entree', siReprise: true },

  // 4. Préparation des comptes annuels (liste « Préparation des comptes » du cabinet) : demandée en fin d'exercice
  { id: "c_pv_ag", label: "PV d'AG d'approbation des comptes de l'exercice précédent", category: "compta", categoryLabel: "Juridique", detail: "PV d'AG d'approbation des comptes de l'exercice précédent", mandatory: false, contexte: 'cloture' },
  { id: "c_2777", label: "Déclaration 2777 relative aux dividendes de l'exercice", category: "compta", categoryLabel: "Juridique", detail: "Déclaration 2777 relative aux dividendes de l'exercice", mandatory: false, contexte: 'cloture' },
  { id: "c_conventions", label: "Conventions : mise à disposition / refacturation de locaux, personnel…", category: "compta", categoryLabel: "Juridique", detail: "Conventions : mise à disposition / refacturation de locaux, personnel…", mandatory: false, contexte: 'cloture' },
  { id: "c_litiges", label: "Liste des litiges en cours", category: "compta", categoryLabel: "Juridique", detail: "Liste des litiges en cours", mandatory: false, contexte: 'cloture' },
  { id: "c_releves", label: "Relevés bancaires et souches de chéquiers de l'exercice", category: "compta", categoryLabel: "Comptable & financier", detail: "Relevés bancaires et souches de chéquiers de l'exercice", mandatory: false, contexte: 'cloture' },
  { id: "c_caisse", label: "Inventaire physique de la caisse à la clôture", category: "compta", categoryLabel: "Comptable & financier", detail: "Inventaire physique de la caisse à la clôture", mandatory: false, contexte: 'cloture' },
  { id: "c_placements", label: "État du portefeuille de placements à la clôture (état de la banque)", category: "compta", categoryLabel: "Comptable & financier", detail: "État du portefeuille de placements à la clôture (état de la banque)", mandatory: false, contexte: 'cloture' },
  { id: "c_emprunts", label: "Tableaux d'amortissement des emprunts souscrits dans l'exercice", category: "compta", categoryLabel: "Comptable & financier", detail: "Tableaux d'amortissement des emprunts souscrits dans l'exercice", mandatory: false, contexte: 'cloture' },
  { id: "c_factures_invest", label: "Factures d'investissement encore en votre possession", category: "compta", categoryLabel: "Comptable & financier", detail: "Factures d'investissement encore en votre possession", mandatory: false, contexte: 'cloture' },
  { id: "c_factures_achats", label: "Factures d'achats et de frais généraux encore en votre possession", category: "compta", categoryLabel: "Comptable & financier", detail: "Factures d'achats et de frais généraux encore en votre possession", mandatory: false, contexte: 'cloture' },
  { id: "c_fnp", label: "Factures fournisseurs restant à recevoir à la clôture", category: "compta", categoryLabel: "Comptable & financier", detail: "Factures fournisseurs restant à recevoir à la clôture", mandatory: false, contexte: 'cloture' },
  { id: "c_cca", label: "Factures fournisseurs reçues pour des achats non réalisés à la clôture", category: "compta", categoryLabel: "Comptable & financier", detail: "Factures fournisseurs reçues pour des achats non réalisés à la clôture", mandatory: false, contexte: 'cloture' },
  { id: "c_notes_frais", label: "Notes de frais de l'exercice réglées après la clôture", category: "compta", categoryLabel: "Comptable & financier", detail: "Notes de frais de l'exercice réglées après la clôture", mandatory: false, contexte: 'cloture' },
  { id: "c_km", label: "Kilomètres professionnels avec véhicule personnel et carte grise", category: "compta", categoryLabel: "Comptable & financier", detail: "Kilomètres professionnels avec véhicule personnel et carte grise", mandatory: false, contexte: 'cloture' },
  { id: "c_stock", label: "Inventaire physique du stock valorisé à la clôture (signé du dirigeant)", category: "compta", categoryLabel: "Comptable & financier", detail: "Inventaire physique du stock valorisé à la clôture (signé du dirigeant)", mandatory: false, contexte: 'cloture' },
  { id: "c_encours", label: "Détail des travaux en cours à la clôture valorisés au coût de revient", category: "compta", categoryLabel: "Comptable & financier", detail: "Détail des travaux en cours à la clôture valorisés au coût de revient", mandatory: false, contexte: 'cloture' },
  { id: "c_fae", label: "Factures / avoirs clients restant à établir à la clôture", category: "compta", categoryLabel: "Comptable & financier", detail: "Factures / avoirs clients restant à établir à la clôture", mandatory: false, contexte: 'cloture' },
  { id: "c_pca", label: "Factures clients établies pour des prestations non réalisées à la clôture", category: "compta", categoryLabel: "Comptable & financier", detail: "Factures clients établies pour des prestations non réalisées à la clôture", mandatory: false, contexte: 'cloture' },
  { id: "c_douteux", label: "Factures clients dont l'encaissement est incertain", category: "compta", categoryLabel: "Comptable & financier", detail: "Factures clients dont l'encaissement est incertain", mandatory: false, contexte: 'cloture' },
  { id: "c_ca", label: "Tableau de suivi du chiffre d'affaires", category: "compta", categoryLabel: "Comptable & financier", detail: "Tableau de suivi du chiffre d'affaires", mandatory: false, contexte: 'cloture' },
  { id: "c_cessions", label: "Cessions et mises au rebut d'immobilisations de l'année", category: "compta", categoryLabel: "Comptable & financier", detail: "Cessions et mises au rebut d'immobilisations de l'année", mandatory: false, contexte: 'cloture' },
  { id: "c_tva", label: "Déclarations de TVA établies par vos soins dans l'exercice", category: "compta", categoryLabel: "Fiscal", detail: "Déclarations de TVA établies par vos soins dans l'exercice", mandatory: false, contexte: 'cloture' },
  { id: "c_is", label: "Déclaration d'IS du dernier exercice établie par vos soins", category: "compta", categoryLabel: "Fiscal", detail: "Déclaration d'IS du dernier exercice établie par vos soins", mandatory: false, contexte: 'cloture' },
  { id: "c_cfe", label: "Déclarations CFE / CVAE établies par vos soins", category: "compta", categoryLabel: "Fiscal", detail: "Déclarations CFE / CVAE établies par vos soins", mandatory: false, contexte: 'cloture' },
  { id: "c_ifu", label: "IFU relatif aux opérations de l'année (état de la banque)", category: "compta", categoryLabel: "Fiscal", detail: "IFU relatif aux opérations de l'année (état de la banque)", mandatory: false, contexte: 'cloture' },
  { id: "c_cotis_tns", label: "Appels de cotisations TNS (URSSAF, CIPAV, retraite…)", category: "social", categoryLabel: "Social (dirigeant TNS)", detail: "Appels de cotisations TNS (URSSAF, CIPAV, retraite…)", mandatory: false, contexte: 'cloture' },
  { id: "c_urssaf_tns", label: "Notifications annuelles URSSAF du dirigeant", category: "social", categoryLabel: "Social (dirigeant TNS)", detail: "Notifications annuelles URSSAF du dirigeant", mandatory: false, contexte: 'cloture' },
  { id: "c_remu_tns", label: "Détail des rémunérations du dirigeant versées dans l'exercice", category: "social", categoryLabel: "Social (dirigeant TNS)", detail: "Détail des rémunérations du dirigeant versées dans l'exercice", mandatory: false, contexte: 'cloture' },
  { id: "c_bordereaux", label: "Bordereaux de cotisations sociales (URSSAF, retraite, prévoyance…)", category: "social", categoryLabel: "Social (salariés)", detail: "Bordereaux de cotisations sociales (URSSAF, retraite, prévoyance…)", mandatory: false, contexte: 'cloture' },
  { id: "c_dsn", label: "DSN mensuelles et évènementielles", category: "social", categoryLabel: "Social (salariés)", detail: "DSN mensuelles et évènementielles", mandatory: false, contexte: 'cloture' },
  { id: "c_bulletins", label: "Bulletins de paie du dernier mois de l'exercice", category: "social", categoryLabel: "Social (salariés)", detail: "Bulletins de paie du dernier mois de l'exercice", mandatory: false, contexte: 'cloture' },
  { id: "c_conges", label: "État des soldes de congés payés à la clôture", category: "social", categoryLabel: "Social (salariés)", detail: "État des soldes de congés payés à la clôture", mandatory: false, contexte: 'cloture' },
  { id: "c_regul", label: "Régularisations de salaires à provisionner (primes, compléments…)", category: "social", categoryLabel: "Social (salariés)", detail: "Régularisations de salaires à provisionner (primes, compléments…)", mandatory: false, contexte: 'cloture' },
  { id: "c_journal_paie", label: "États récapitulatifs des salaires et charges du logiciel de paie", category: "social", categoryLabel: "Social (salariés)", detail: "États récapitulatifs des salaires et charges du logiciel de paie", mandatory: false, contexte: 'cloture' },
];

/**
 * Pièces de l'espace : Q3 Social ne garde que le social et, en juridique, le Kbis et les statuts ; Consulting, le
 * conseil. Q3 Expertise garde tout son catalogue (y compris les pièces sociales du dirigeant utiles au bilan).
 */
function piecesDeLEspace(list: PieceDemandeeConfig[]): PieceDemandeeConfig[] {
  if (POLE_ORDER.includes('presentation_comptes')) return list;
  const societe = (p: PieceDemandeeConfig) => p.id === 'kbis' || p.id === 'statuts';
  return list
    .map((p) => (societe(p) ? { ...p, pole: 'juridique' as const, categoryLabel: 'Juridique' } : p))
    .filter((p) => POLE_ORDER.includes(poleOfPiece(p)) && (poleOfPiece(p) !== 'juridique' || societe(p)));
}

export const getStoredPiecesDemandees = (): PieceDemandeeConfig[] => piecesDeLEspace(lirePieces());
const lirePieces = (): PieceDemandeeConfig[] => {
  try {
    const saved = localStorage.getItem('q3_pieces_demandees_catalog_v1');
    if (saved) {
      let list = JSON.parse(saved) as PieceDemandeeConfig[];
      // Catalogue enregistré avant l'ajout des listes « Reprise d'un dossier » / « Préparation des comptes » : on les ajoute
      if (!list.some((p) => /^(r|c)_/.test(p.id))) list = [...list, ...INITIAL_PIECES_DEMANDEES.filter((i) => /^(r|c)_/.test(i.id))];
      // Anciens libellés contenant le nom d'un client d'exemple : remplacés par un libellé générique
      return list.map((p) => {
        const initial = INITIAL_PIECES_DEMANDEES.find((i) => i.id === p.id);
        return initial && /\(M\. HADID/.test(p.label) ? { ...p, label: initial.label } : p;
      });
    }
  } catch (e) {}
  return INITIAL_PIECES_DEMANDEES;
};

/** Rubrique de la GED proposée pour classer chaque pièce reçue. */
export const GED_RUBRIQUES: { id: string; label: string }[] = [
  { id: '0_A', label: 'Dossier permanent › A - Mission' },
  { id: '0_B', label: 'Dossier permanent › B - Connaissance de l’entité' },
  { id: '0_C', label: 'Dossier permanent › C - Organisation comptable' },
  { id: '0_D', label: 'Dossier permanent › D - Documents comptables' },
  { id: '0_E_dirigeant', label: 'Dossier permanent › E - Fiscal (dirigeant)' },
  { id: '0_E_entreprise', label: 'Dossier permanent › E - Fiscal (entreprise)' },
  { id: '0_F', label: 'Dossier permanent › F - Social' },
  { id: '0_G', label: 'Dossier permanent › G - Juridique' },
  { id: '0_H', label: 'Dossier permanent › H - Gestion' },
  { id: 'S_CONTRAT', label: 'Q3 Social › 0-Dossier général annuel (DGA)' },
  { id: 'S_DECL', label: 'Q3 Social › A-Urssaf - Pole Emploi' },
  { id: 'S_RETRAITE', label: 'Q3 Social › B-Caisse de retraite Salarié - Cadre' },
  { id: 'S_PREVOYANCE', label: 'Q3 Social › C-Organismes de Prévoyances' },
  { id: 'S_CONGES', label: 'Q3 Social › D-Caisse de congés payés' },
  { id: 'S_MEDECINE', label: 'Q3 Social › E-Médecine du travail' },
  { id: 'S_MUTUELLE', label: 'Q3 Social › F-Mutuelle collective salariés' },
  { id: 'S_TAXE_SAL', label: 'Q3 Social › G-Taxe sur les salaires' },
  { id: 'S_APPRENTISSAGE', label: "Q3 Social › H-Taxe d'apprentissage" },
  { id: 'S_FORMATION', label: 'Q3 Social › I-Formation professionnelle continue' },
  { id: 'S_SALARIES', label: 'Q3 Social › J-Salariés' },
];

/** Dépôt des pièces reçues, avant contrôle et classement. */
export const PIECES_INBOX = 'RECUS';

const DEFAULT_RUBRIQUE: Record<string, string> = {
  cni_associes: '0_B',
  carte_vitale_associes: '0_B',
  justif_dom_associes: '0_B',
  avis_impot: '0_E_dirigeant',
  rib_societe: '0_C',
  memento_fiscal: '0_E_entreprise',
  baux_commerciaux: '0_G',
  ancien_cabinet: '0_A',
  kbis: '0_G',
  statuts: '0_G',
  contrats_dpae: '0_F',
  acces_organismes: '0_F',
  export_silae: '0_F',
};

export const defaultRubrique = (piece: PieceDemandeeConfig) =>
  DEFAULT_RUBRIQUE[piece.id] || (piece.category === 'social' ? '0_F' : '0_B');

export const saveStoredPiecesDemandees = (pieces: PieceDemandeeConfig[]) => {
  try {
    localStorage.setItem('q3_pieces_demandees_catalog_v1', JSON.stringify(pieces));
  } catch (e) {}
};

/** Pièces du catalogue utiles pour ce dossier à l'entrée en relation (adaptées à la situation du client). */
export function piecesEntree(catalog: PieceDemandeeConfig[], opts: { societeACreer?: boolean }): PieceDemandeeConfig[] {
  return catalog.filter((p) => (p.contexte || 'entree') === 'entree' && !(p.siReprise && opts.societeACreer));
}
