import { DocumentCheckItem, DossierComplianceStatus, ClientComplianceSummary } from '../typesCompliance';
import { ProspectClient } from '../types';

export const REFERENTIEL_DOCUMENTS: Omit<DocumentCheckItem, 'received' | 'status'>[] = [
  // A. Documents d'identité et juridiques
  {
    id: "doc_cni",
    name: "Pièce d'identité du dirigeant (CNI ou passeport)",
    category: "identite_juridique",
    categoryLabel: "Identité & Juridique",
    mandatory: true,
    signatureRequired: false,
    notes: "Document en cours de validité (recto-verso)",
  },
  {
    id: "doc_cni_associes",
    name: "Pièces d'identité des associés / DG (si > 25% ou non associé)",
    category: "identite_juridique",
    categoryLabel: "Identité & Juridique",
    mandatory: true,
    signatureRequired: false,
    notes: "Pièce d'identité de chaque associé et dirigeant",
  },
  {
    id: "doc_kbis",
    name: "Extrait Kbis ou avis INSEE (< 3 mois)",
    category: "identite_juridique",
    categoryLabel: "Identité & Juridique",
    mandatory: true,
    signatureRequired: false,
  },
  {
    id: "doc_statuts",
    name: "Statuts à jour signés",
    category: "identite_juridique",
    categoryLabel: "Identité & Juridique",
    mandatory: true,
    signatureRequired: false,
  },
  {
    id: "doc_justif_dom",
    name: "Justificatif de domicile du dirigeant (< 3 mois)",
    category: "identite_juridique",
    categoryLabel: "Identité & Juridique",
    mandatory: true,
    signatureRequired: false,
  },
  {
    id: "doc_carte_vitale",
    name: "Carte vitale ou attestation CPAM du dirigeant",
    category: "identite_juridique",
    categoryLabel: "Identité & Juridique",
    mandatory: true,
    signatureRequired: false,
  },
  {
    id: "doc_avis_impot",
    name: "Dernier avis d'imposition du dirigeant et associés",
    category: "identite_juridique",
    categoryLabel: "Identité & Juridique",
    mandatory: false,
    signatureRequired: false,
  },
  {
    id: "doc_baux",
    name: "Baux commerciaux des établissements",
    category: "identite_juridique",
    categoryLabel: "Identité & Juridique",
    mandatory: false,
    signatureRequired: false,
  },

  // B. Documents contractuels du cabinet
  {
    id: "doc_lm",
    name: "Lettre de mission signée (Cabinet Q3)",
    category: "cabinet_contrat",
    categoryLabel: "Contrats Cabinet",
    mandatory: true,
    signatureRequired: true,
    notes: "Signature électronique Yousign ou JeSignExpert",
  },
  {
    id: "doc_cg",
    name: "Conditions générales 2026 paraphées",
    category: "cabinet_contrat",
    categoryLabel: "Contrats Cabinet",
    mandatory: true,
    signatureRequired: true,
  },
  {
    id: "doc_mandat_tdfc",
    name: "Mandat TDFC (impots.gouv.fr)",
    category: "cabinet_contrat",
    categoryLabel: "Contrats Cabinet",
    mandatory: true,
    signatureRequired: true,
  },
  {
    id: "doc_mandat_sepa",
    name: "Mandat de prélèvement SEPA signé",
    category: "cabinet_contrat",
    categoryLabel: "Contrats Cabinet",
    mandatory: true,
    signatureRequired: true,
    notes: "ICS FR02ZZZ668595 - À renouveler si RIB modifié",
  },
  {
    id: "doc_mandat_inpi",
    name: "Mandat Guichet Unique INPI (12 mois)",
    category: "cabinet_contrat",
    categoryLabel: "Contrats Cabinet",
    mandatory: true,
    signatureRequired: true,
    notes: "Validité 12 mois - Alerte à 11 mois",
  },

  // C. Documents bancaires et fiscaux
  {
    id: "doc_rib",
    name: "RIB de la société",
    category: "bancaire_fiscal",
    categoryLabel: "Bancaire & Fiscal",
    mandatory: true,
    signatureRequired: false,
  },
  {
    id: "doc_memento_fiscal",
    name: "Mémento fiscal de la société",
    category: "bancaire_fiscal",
    categoryLabel: "Bancaire & Fiscal",
    mandatory: false,
    signatureRequired: false,
  },
  {
    id: "doc_ancien_cabinet",
    name: "Coordonnées de l'ancien cabinet & lettre de confraternité",
    category: "bancaire_fiscal",
    categoryLabel: "Bancaire & Fiscal",
    mandatory: false,
    signatureRequired: false,
  },

  // D. Partie sociale (si salariés)
  {
    id: "doc_contrats_salaries",
    name: "Contrats de travail et DPAE des salariés",
    category: "administratif_social",
    categoryLabel: "Social & RH",
    mandatory: false,
    signatureRequired: false,
    notes: "Avec CNI, carte vitale et justificatif de domicile de chaque salarié",
  },
  {
    id: "doc_acces_organismes",
    name: "Identifiants URSSAF, retraite, mutuelle, prévoyance",
    category: "administratif_social",
    categoryLabel: "Social & RH",
    mandatory: false,
    signatureRequired: false,
  },
  {
    id: "doc_export_silae",
    name: "Export complet du dossier SILAE (ancien cabinet)",
    category: "administratif_social",
    categoryLabel: "Social & RH",
    mandatory: false,
    signatureRequired: false,
  },
];

/**
 * Calcul dynamique des jours restants avant expiration
 */
export const getDaysRemaining = (dateExpirationStr?: string): number | null => {
  if (!dateExpirationStr) return null;
  let expDate: Date;
  if (dateExpirationStr.includes('/')) {
    const [d, m, y] = dateExpirationStr.split('/').map(Number);
    expDate = new Date(y, m - 1, d);
  } else {
    expDate = new Date(dateExpirationStr);
  }
  if (isNaN(expDate.getTime())) return null;
  const now = new Date();
  now.setHours(0, 0, 0, 0);
  return Math.ceil((expDate.getTime() - now.getTime()) / (1000 * 60 * 60 * 24));
};

/**
 * Détermine le statut d'un document individuel
 */
export const calculateDocumentStatus = (
  doc: DocumentCheckItem
): DocumentCheckItem['status'] => {
  if (doc.status === 'non_applicable') return 'non_applicable';

  if (!doc.received) {
    return 'manquant';
  }

  // Vérification de la signature requise
  if (doc.signatureRequired && !doc.signed) {
    return 'non_signe';
  }

  // Vérification de la date d'expiration
  if (doc.dateExpiration) {
    const days = getDaysRemaining(doc.dateExpiration);
    if (days !== null) {
      if (days <= 0) return 'expire';
      if (days <= 30) return 'expire_bientot';
    }
  }

  return 'conforme';
};

/**
 * Initialise les documents d'un client à partir de ses données
 */
export const initializeClientDocuments = (client: ProspectClient): DocumentCheckItem[] => {
  return REFERENTIEL_DOCUMENTS.map((ref) => {
    let received = false;
    let signed = false;
    let dateExpiration: string | undefined = undefined;
    let dateReception: string | undefined = undefined;
    let dateSignature: string | undefined = undefined;

    // Correspondance avec les données du prospect existant
    if (ref.id === 'doc_lm') {
      received = client.stage >= 6;
      signed = client.stage >= 8;
      dateSignature = client.dateLM;
    } else if (ref.id === 'doc_mandat_tdfc') {
      received = client.stage >= 6;
      signed = client.stage >= 8;
    } else if (ref.id === 'doc_mandat_sepa') {
      received = Boolean(client.iban);
      signed = client.stage >= 8;
    } else if (ref.id === 'doc_mandat_inpi') {
      received = client.stage >= 6;
      signed = client.stage >= 8;
      // Validité 12 mois
      if (client.dateMandatInpi) {
        let d: Date;
        if (client.dateMandatInpi.includes('/')) {
          const [day, m, y] = client.dateMandatInpi.split('/').map(Number);
          d = new Date(y, m - 1, day);
        } else {
          d = new Date(client.dateMandatInpi);
        }
        if (!isNaN(d.getTime())) {
          d.setFullYear(d.getFullYear() + 1);
          dateExpiration = d.toLocaleDateString('fr-FR');
        }
      }
    } else if (ref.id === 'doc_rib') {
      received = Boolean(client.iban);
    } else if (ref.id === 'doc_kbis' || ref.id === 'doc_statuts') {
      received = client.stage >= 5;
    } else if (ref.id === 'doc_cni') {
      received = client.stage >= 5;
      // Date d'expiration : saisie par le collaborateur à réception de la pièce (jamais inventée)
    }

    const item: DocumentCheckItem = {
      ...ref,
      received,
      signed,
      dateExpiration,
      dateReception,
      dateSignature,
      status: 'manquant',
    };

    item.status = calculateDocumentStatus(item);
    return item;
  });
};

/**
 * Calcule le statut global et le résumé de conformité d'un dossier
 */
export const calculateClientCompliance = (
  clientId: number,
  docs: DocumentCheckItem[]
): ClientComplianceSummary => {
  const anomalies: string[] = [];
  let missingMandatoryCount = 0;
  let expiredCount = 0;
  let expiringSoonCount = 0;
  let unsignedCount = 0;
  let receivedCount = 0;

  docs.forEach((d) => {
    if (d.status === 'non_applicable') return;

    if (d.received) {
      receivedCount++;
    }

    if (!d.received && d.mandatory) {
      missingMandatoryCount++;
      anomalies.push(`Manquant : ${d.name}`);
    } else if (d.received) {
      if (d.signatureRequired && !d.signed) {
        unsignedCount++;
        anomalies.push(`Non signé : ${d.name}`);
      }
      if (d.dateExpiration) {
        const days = getDaysRemaining(d.dateExpiration);
        if (days !== null) {
          if (days <= 0) {
            expiredCount++;
            anomalies.push(`Expiré (${d.dateExpiration}) : ${d.name}`);
          } else if (days <= 30) {
            expiringSoonCount++;
            anomalies.push(`Expire dans ${days}j : ${d.name}`);
          }
        }
      }
    }
  });

  let globalStatus: DossierComplianceStatus = 'conforme';

  if (missingMandatoryCount > 0) {
    globalStatus = 'a_completer';
  } else if (unsignedCount > 0) {
    globalStatus = 'a_regulariser';
  } else if (expiredCount > 0 || expiringSoonCount > 0) {
    globalStatus = 'a_actualiser';
  }

  return {
    clientId,
    globalStatus,
    totalDocs: docs.length,
    receivedDocs: receivedCount,
    missingMandatoryDocs: missingMandatoryCount,
    expiredDocs: expiredCount,
    expiringSoonDocs: expiringSoonCount,
    unsignedDocs: unsignedCount,
    anomaliesCount: anomalies.length,
    anomaliesList: anomalies,
  };
};

/**
 * Génère le modèle d'email type pour la demande de pièces manquantes
 */
export const generateMissingDocsEmail = (
  client: ProspectClient,
  collaborateurNom = 'M. DHAINAUT',
  missingDocs: DocumentCheckItem[]
): string => {
  // Organisation par partie comptable/juridique et sociale
  const comptableDocs = missingDocs.filter((d) => d.category !== 'administratif_social');
  const socialDocs = missingDocs.filter((d) => d.category === 'administratif_social');

  const linesCompta = comptableDocs.map((d) => `- ${d.name}`);
  const linesSocial = socialDocs.map((d) => `- ${d.name}`);

  return `Bonjour,

Je suis ${collaborateurNom}, le collaborateur comptable qui sera en charge de votre dossier pour ${client.forme} ${client.raisonSociale}.

Je vous remercie pour les informations transmises.

Afin de réaliser nos lettres de mission et alimenter votre dossier, pouvez-vous nous transmettre en un seul mail par partie les éléments manquants (merci de faire un dossier par associé), à savoir : 

1. Partie comptable, fiscale et juridique :
- Nous confirmer le mail de contact administratif de la société (${client.repMail || 'à préciser'}),
- Pour chaque associé ainsi que pour le directeur général non associé :
  • Pièce d’identité en cours de validité (CNI recto-verso ou passeport)
  • Carte vitale ou attestation CPAM
  • Justificatif de domicile de moins de 3 mois
  • Dernier avis d’imposition
  • Adresse mail personnelle
- Concernant le dirigeant, ${client.repCiv} ${client.repNom} ${client.repPrenom}, son numéro de téléphone personnel (${client.repTel || 'à préciser'}),
- Le RIB de votre société (${client.banqueNom || 'compte bancaire'}),
- Le memento fiscal de la société,
- Les baux commerciaux des différents établissements,
- Les coordonnées postales de votre ancien cabinet comptable.
${linesCompta.length > 0 ? `\nÉléments spécifiques identifiés pour votre dossier :\n${linesCompta.join('\n')}` : ''}

2. Partie sociale :
- L'ensemble des contrats de travail et DPAE des salariés en poste actuellement, ainsi que la copie recto-verso de la pièce d'identité en cours de validité, la copie de la carte vitale ou de l'attestation de droits de la CPAM et un justificatif de domicile.
- Les identifiants et accès aux comptes URSSAF, retraite, prévoyance, mutuelle (si disponibles) et contrat, médecine du travail.
- L'export complet du dossier SILAE à demander à votre ancien cabinet.
${linesSocial.length > 0 ? `\nCompléments sociaux requis :\n${linesSocial.join('\n')}` : ''}

Merci de votre confiance.
Cordialement.

${collaborateurNom}
SAS Q3 EXPERTISE
2 bis Parvis Marcellin Berthelot, 59510 HEM
Tél : 03 20 89 63 50
`;
};

/** Correspondance pièce demandée (suivi prospect) → document(s) du contrôle documentaire. */
const PIECE_TO_DOCS: Record<string, string[]> = {
  cni_associes: ['doc_cni', 'doc_cni_associes'],
  carte_vitale_associes: ['doc_carte_vitale'],
  justif_dom_associes: ['doc_justif_dom'],
  avis_impot: ['doc_avis_impot'],
  rib_societe: ['doc_rib'],
  memento_fiscal: ['doc_memento_fiscal'],
  baux_commerciaux: ['doc_baux'],
  ancien_cabinet: ['doc_ancien_cabinet'],
  kbis: ['doc_kbis'],
  statuts: ['doc_statuts'],
  contrats_dpae: ['doc_contrats_salaries'],
  acces_organismes: ['doc_acces_organismes'],
  export_silae: ['doc_export_silae'],
};

/**
 * Report du suivi des pièces (étape 4) et de la signature de la LM dans le contrôle documentaire,
 * pour que les deux écrans disent la même chose. Renvoie null si rien ne change.
 */
export function syncComplianceFromProspect(prev: ProspectClient | undefined, next: ProspectClient, docs: DocumentCheckItem[]): DocumentCheckItem[] | null {
  let changed = false;
  const today = new Date().toLocaleDateString('fr-FR');
  const out = docs.map((d) => ({ ...d }));
  const byId = (id: string) => out.find((d) => d.id === id);
  for (const [pieceId, state] of Object.entries(next.pieces || {})) {
    const before = prev?.pieces?.[pieceId]?.statut;
    if (before === state.statut) continue;
    for (const docId of PIECE_TO_DOCS[pieceId] || []) {
      const d = byId(docId);
      if (!d) continue;
      if (state.statut === 'validee') {
        d.received = true;
        d.dateReception = state.recueAt ? new Date(state.recueAt).toLocaleDateString('fr-FR') : today;
        if (state.fichier) d.storagePath = state.fichier.folder;
        if (d.status === 'non_applicable') d.status = 'manquant';
      } else if (state.statut === 'non_applicable') {
        d.status = 'non_applicable';
        d.exemptionReason = 'Sans objet pour ce dossier (suivi des pièces)';
      } else if (state.statut === 'refusee' || before === 'validee' || before === 'non_applicable') {
        d.received = false;
        if (d.status === 'non_applicable') d.status = 'manquant';
      } else continue;
      d.status = calculateDocumentStatus(d);
      changed = true;
    }
  }
  if (next.signature?.statut === 'signee' && prev?.signature?.statut !== 'signee') {
    const lm = byId('doc_lm');
    if (lm) {
      lm.received = true;
      lm.signed = true;
      lm.dateSignature = next.signature.signeeAt ? new Date(next.signature.signeeAt).toLocaleDateString('fr-FR') : today;
      lm.dateReception = lm.dateReception || lm.dateSignature;
      lm.status = calculateDocumentStatus(lm);
      changed = true;
    }
  }
  return changed ? out : null;
}
