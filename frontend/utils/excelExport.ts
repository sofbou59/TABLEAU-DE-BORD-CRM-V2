import * as XLSX from 'xlsx';
import { ProspectClient } from '../types';

/** Ligne de la base clients (56 colonnes conformes à BDD.xlsm). Utilisée aussi par le serveur. */
export const toBddRow = (c: ProspectClient) => ({
    "N° CLIENT": c.numClient || '',
    "STATUT": c.statut || 'PROSPECT',
    "FORME": c.forme || '',
    "RAISON SOCIALE": c.raisonSociale || '',
    "COLLABORATEUR": c.collaborateur || '',
    "EXPERT COMPTABLE": c.expertComptable || 'Farid MOROUCHE',
    "HONO HT (AN)": c.honoHT || 0,
    "TTC / MOIS": c.ttcMois || 0,
    "PÉRIODICITÉ": c.periodicite || 'Mensuelle',
    "EXERCICE": c.exercice || '31/12',
    "TVA": c.tva || 'Mensuelle',
    "REP CIV": c.repCiv || 'M.',
    "REP NOM": c.repNom || '',
    "REP PRENOM": c.repPrenom || '',
    "REP TEL": c.repTel || '',
    "REP MAIL": c.repMail || '',
    "CAPITAL": c.capital || 0,
    "SIÈGE SOCIAL": c.siegeSociale || '',
    "CP SIÈGE": c.cpSiege || '',
    "VILLE SIÈGE": c.villeSiege || '',
    "SIRET": c.siret || '',
    "SIREN": c.siren || '',
    "RCS": c.rcs || 'Lille Métropole',
    "CODE APE": c.codeApe || '',
    "ACTIVITÉ": c.activite || '',
    "CA ESTIMÉ": c.caEstime || 0,
    "EFFECTIF": c.effectif || 0,
    "NBR ÉCRITURES": c.nbrEcritures || 0,
    "DATE LM": c.dateLM || '',
    "DATE CRÉA": c.dateCrea || '',
    "DÉBUT FACTURATION": c.debutFacturation || '',
    "DATE PRLV": c.datePrlv || '',
    "PAYS BQ": c.paysBq || 'FRANCE',
    "IBAN": c.iban || '',
    "CODE BIC": c.codeBic || '',
    "BANQUE N°1": c.banqueNom || '',
    "DATE MANDAT SEPA": c.dateMandatSepa || '',
    "DATE MANDAT INPI": c.dateMandatInpi || '',
    "DATE MANDAT TDFC": c.dateMandatTdfc || '',
    "CIRCUIT SIGNATURE": c.circuitSignature || 'yousign_q3',
    "SOURCE": c.source || '',
    "ÉTAPE PROSPECT": c.stage,
});

export const exportToExcel = (clients: ProspectClient[], filename = 'Q3_Expertise_Prospects_Dossiers.xlsx') => {
  const rows = clients.map(toBddRow);

  const worksheet = XLSX.utils.json_to_sheet(rows);
  const workbook = XLSX.utils.book_new();
  XLSX.utils.book_append_sheet(workbook, worksheet, 'BDD_Clients');

  // Ajustement de la largeur des colonnes
  const colWidths = [
    { wch: 12 }, { wch: 10 }, { wch: 10 }, { wch: 28 }, { wch: 18 }, { wch: 18 },
    { wch: 14 }, { wch: 14 }, { wch: 14 }, { wch: 10 }, { wch: 12 }, { wch: 8 },
    { wch: 16 }, { wch: 16 }, { wch: 16 }, { wch: 26 }, { wch: 12 }, { wch: 28 },
    { wch: 10 }, { wch: 16 }, { wch: 18 }, { wch: 12 }, { wch: 18 }, { wch: 10 },
    { wch: 32 }, { wch: 14 }, { wch: 10 }, { wch: 14 }, { wch: 14 }, { wch: 14 },
    { wch: 18 }, { wch: 14 }, { wch: 10 }, { wch: 32 }, { wch: 12 }, { wch: 24 },
    { wch: 16 }, { wch: 16 }, { wch: 16 }, { wch: 20 }, { wch: 16 }, { wch: 14 }
  ];
  worksheet['!cols'] = colWidths;

  XLSX.writeFile(workbook, filename);
};
