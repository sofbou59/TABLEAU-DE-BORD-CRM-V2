import { OperationJuridique, ProspectClient } from '../types';
import { getStoredAdvancedSettings } from './cabinetSettingsStorage';
import { Prestation } from './tempsApi';
import { structuresOf } from './lmValues';

/** Q3 Social : les opérations sont les contrats de travail, avenants et fins de contrat (pôle social). */
const paie = () => structuresOf().social;
export const titreOperations = () => (paie() ? 'Contrats & avenants' : 'Opérations juridiques');
const CONTRAT = /contrat|avenant|rupture|licenciement|sortie|CDD/i;

/**
 * Opérations juridiques (transfert de siège, cession, mise à jour des statuts, dissolution…) : leurs types sont les
 * prestations du pôle juridique (produits Pennylane du cabinet, Paramètres › Prestations des temps). Les étapes viennent
 * de la description du produit et les pièces à demander d'une liste par défaut ; les deux sont modifiables
 * (Paramètres › Opérations juridiques).
 */
export interface TypeJuridique {
  prestation: Prestation;
  etapes: string[];
  pieces: string[];
}

/** Champs propres à certaines opérations, appliqués à la fiche du dossier une fois l'opération terminée. */
export const CHAMPS: { test: RegExp; champs: [string, string][] }[] = [
  { test: /si[eè]ge/i, champs: [['adresse', 'Nouvelle adresse du siège'], ['cp', 'Code postal'], ['ville', 'Ville'], ['dateEffet', 'Date d’effet']] },
  { test: /cession/i, champs: [['cedant', 'Cédant'], ['cessionnaire', 'Cessionnaire'], ['titres', 'Nombre d’actions / de parts'], ['prix', 'Prix de cession (€)'], ['dateEffet', 'Date de la cession']] },
  { test: /objet social/i, champs: [['objet', 'Nouvel objet social'], ['dateEffet', 'Date d’effet']] },
  { test: /dividende/i, champs: [['montant', 'Montant distribué (€)'], ['exercice', 'Exercice'], ['dateEffet', 'Date de mise en paiement']] },
  { test: /constitution/i, champs: [['denomination', 'Dénomination'], ['capital', 'Capital (€)'], ['forme', 'Forme (SAS, SARL…)']] },
  { test: /dissolution|liquidation/i, champs: [['liquidateur', 'Liquidateur'], ['dateEffet', 'Date d’effet']] },
];
const CHAMPS_PAIE: [string, string][] = [
  ['salarie', 'Salarié (nom, prénom)'],
  ['poste', 'Poste / qualification'],
  ['contrat', 'Type de contrat (CDI, CDD, apprentissage…)'],
  ['salaire', 'Salaire brut mensuel (€)'],
  ['horaire', 'Durée du travail (heures / semaine)'],
  ['dateEffet', 'Date d’effet'],
];
export const champsDe = (libelle: string): [string, string][] =>
  paie() ? CHAMPS_PAIE : CHAMPS.find((c) => c.test.test(libelle))?.champs || [['dateEffet', 'Date de la décision']];

const PIECES: { test: RegExp; pieces: string[] }[] = [
  { test: /rupture|licenciement|sortie/i, pieces: ['Contrat de travail et avenants du salarié', 'Derniers bulletins de paie', 'Dates (entretien, notification, fin de préavis)', 'Solde de congés payés'] },
  { test: /avenant/i, pieces: ['Contrat de travail en vigueur', 'Modifications à apporter (poste, horaire, salaire, date)'] },
  { test: /contrat|CDD/i, pieces: ['Pièce d’identité du salarié (titre de séjour le cas échéant)', 'Attestation de sécurité sociale', 'RIB du salarié', 'Justificatif de domicile', 'Poste, salaire, horaires et date d’embauche'] },
  { test: /si[eè]ge/i, pieces: ['Justificatif du nouveau siège (bail, contrat de domiciliation ou attestation)', 'Statuts à jour', 'Pièce d’identité du représentant légal'] },
  { test: /cession/i, pieces: ['Pièces d’identité du cédant et du cessionnaire', 'Statuts à jour', 'Registre des mouvements de titres', 'Conditions de la cession (prix, date, nombre de titres)'] },
  { test: /objet social/i, pieces: ['Description de la nouvelle activité', 'Statuts à jour'] },
  { test: /constitution/i, pieces: ['Pièces d’identité des associés et du dirigeant', 'Justificatif du siège', 'Attestation de dépôt des fonds', 'Déclaration de non-condamnation du dirigeant'] },
  { test: /dividende/i, pieces: ['Comptes annuels approuvés', 'Répartition du capital', 'RIB des associés'] },
  { test: /dissolution|liquidation/i, pieces: ['Statuts à jour', 'Pièce d’identité du liquidateur', 'Comptes de liquidation'] },
  { test: /pacte|convention/i, pieces: ['Statuts à jour', 'Répartition du capital'] },
];

/** Étapes par défaut : la description du produit Pennylane (« - Organisation d’un rendez-vous… - Rédaction… »). */
const etapesDe = (p: Prestation) =>
  (p.description || '')
    .split(/\s*-\s+(?=[A-ZÉÈÀ])/)
    .map((x) => x.replace(/^-\s*/, '').trim())
    .filter(Boolean);

export function typesJuridiques(prestations: Prestation[]): TypeJuridique[] {
  const reglages = getStoredAdvancedSettings().juridiqueTypes || {};
  return prestations
    .filter((p) => (paie() ? p.pole === 'social' && CONTRAT.test(p.libelle) : p.pole === 'juridique') && p.actif && !/frais|forfaitaire/i.test(p.libelle))
    .map((p) => ({
      prestation: p,
      etapes:
        reglages[p.id]?.etapes ??
        (etapesDe(p).length
          ? etapesDe(p)
          : paie()
            ? ['Recueil des informations et des pièces', 'Rédaction du document', 'Envoi au client pour signature', 'Déclarations (DPAE, DSN…) et mise à jour Silae']
            : ['Préparation du dossier juridique', 'Rédaction des actes', 'Recueil des signatures', 'Formalités']),
      pieces: reglages[p.id]?.pieces ?? (PIECES.find((x) => x.test.test(p.libelle))?.pieces || []),
    }));
}

export function nouvelleOperation(t: TypeJuridique, par: string): OperationJuridique {
  return {
    id: `jur_${Date.now().toString(36)}`,
    prestationId: t.prestation.id,
    libelle: t.prestation.libelle,
    ouvertLe: new Date().toISOString(),
    par,
    statut: 'en_cours',
    etapes: t.etapes.map((label) => ({ label })),
    pieces: t.pieces.map((label) => ({ label })),
    donnees: {},
    prixHT: t.prestation.prixHT,
  };
}

/** Modifications de la fiche du dossier qu'entraîne une opération terminée (siège, objet social). */
export function majFiche(c: ProspectClient, op: OperationJuridique): Partial<ProspectClient> | null {
  const d = op.donnees || {};
  if (/si[eè]ge/i.test(op.libelle) && d.adresse) return { siegeSociale: d.adresse, cpSiege: d.cp || c.cpSiege, villeSiege: d.ville || c.villeSiege };
  if (/objet social/i.test(op.libelle) && d.objet) return { activite: d.objet };
  return null;
}
