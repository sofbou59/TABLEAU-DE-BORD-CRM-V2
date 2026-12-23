import type { ProspectClient } from '../types';
import { formatEuro } from './calculations';
import { formatHour } from './rdv';

/** Bibliothèque des variables utilisables dans les modèles d'e-mail (remplies avec les données du dossier). */
export const EMAIL_VARIABLES: { token: string; label: string; famille: string; value: (p: ProspectClient, ctx: EmailContext) => string }[] = [
  { token: 'RAISON_SOCIALE', label: 'Raison sociale', famille: 'Société', value: (p) => p.raisonSociale || '' },
  { token: 'FORME', label: 'Forme juridique', famille: 'Société', value: (p) => p.forme || '' },
  { token: 'SIREN', label: 'SIREN', famille: 'Société', value: (p) => p.siren || '' },
  { token: 'NUM_CLIENT', label: 'N° de dossier', famille: 'Société', value: (p) => String(p.numClient ?? p.numClientSocial ?? '') },
  { token: 'ADRESSE', label: 'Adresse du siège', famille: 'Société', value: (p) => [p.siegeSociale, p.cpSiege, p.villeSiege].filter(Boolean).join(' ') },
  { token: 'ACTIVITE', label: 'Activité', famille: 'Société', value: (p) => p.activite || '' },
  { token: 'REPRESENTANT', label: 'Civilité et nom du dirigeant (ex. M. DUPONT)', famille: 'Dirigeant', value: (p) => [p.repCiv, (p.repNom || '').toUpperCase()].filter(Boolean).join(' ') },
  { token: 'REP_PRENOM', label: 'Prénom du dirigeant', famille: 'Dirigeant', value: (p) => p.repPrenom || '' },
  { token: 'REP_NOM', label: 'Nom du dirigeant', famille: 'Dirigeant', value: (p) => (p.repNom || '').toUpperCase() },
  { token: 'EMAIL', label: 'E-mail du dirigeant', famille: 'Dirigeant', value: (p) => p.repMail || '' },
  { token: 'TELEPHONE', label: 'Téléphone du dirigeant', famille: 'Dirigeant', value: (p) => p.repTel || '' },
  { token: 'HONO_HT', label: 'Honoraires annuels HT', famille: 'Mission', value: (p) => (p.honoHT ? formatEuro(p.honoHT) : '') },
  { token: 'TTC_MOIS', label: 'Mensualité TTC', famille: 'Mission', value: (p) => (p.ttcMois ? formatEuro(p.ttcMois) : '') },
  { token: 'EXERCICE', label: 'Date de clôture', famille: 'Mission', value: (p) => p.exercice || '' },
  { token: 'DATE_RDV', label: 'Date du rendez-vous', famille: 'Rendez-vous', value: (p) => (p.rdvDate ? new Date(`${p.rdvDate}T12:00:00`).toLocaleDateString('fr-FR') : '') },
  { token: 'HEURE_RDV', label: 'Heure du rendez-vous', famille: 'Rendez-vous', value: (p) => formatHour(p.rdvHour) },
  { token: 'TEAMS_LINK', label: 'Lien de la réunion Teams', famille: 'Rendez-vous', value: (p) => p.rdvTeamsLink || '' },
  { token: 'EXPERT_COMPTABLE', label: 'Expert-comptable du dossier', famille: 'Cabinet', value: (p) => p.expertComptable || '' },
  { token: 'COLLABORATEUR', label: 'Collaborateur connecté (prénom nom)', famille: 'Cabinet', value: (_p, c) => c.collaborateur },
  { token: 'DATE_DU_JOUR', label: 'Date du jour', famille: 'Cabinet', value: () => new Date().toLocaleDateString('fr-FR') },
  {
    token: 'DATE_CLOTURE',
    label: 'Date de la prochaine clôture (relance avant clôture)',
    famille: 'Relance avant clôture',
    value: (p, c) => (c.cloture ? new Date(`${c.cloture}T12:00:00`).toLocaleDateString('fr-FR') : p.exercice || ''),
  },
  { token: 'LISTE_PIECES', label: 'Liste des pièces de clôture (une par ligne)', famille: 'Relance avant clôture', value: (_p, c) => c.listePieces || '' },
];

export interface EmailContext {
  collaborateur: string;
  /** Clôture visée par une relance (AAAA-MM-JJ) */
  cloture?: string;
  /** Liste des pièces à demander, déjà mise en forme */
  listePieces?: string;
}

/** Remplace les {VARIABLES} ; les variables inconnues sont laissées telles quelles pour être repérées. */
export function renderEmailTemplate(text: string, p: ProspectClient, ctx: EmailContext): string {
  const byToken = new Map(EMAIL_VARIABLES.map((v) => [v.token, v]));
  return String(text || '').replace(/\{([A-Z_]+)\}/g, (m, token) => {
    const v = byToken.get(token);
    return v ? v.value(p, ctx) : m;
  });
}

/** Variables utilisées dans un texte mais inconnues de la bibliothèque (faute de frappe). */
export const unknownVariables = (text: string) =>
  Array.from(new Set([...String(text || '').matchAll(/\{([A-Z_]+)\}/g)].map((m) => m[1]))).filter((t) => !EMAIL_VARIABLES.some((v) => v.token === t));
