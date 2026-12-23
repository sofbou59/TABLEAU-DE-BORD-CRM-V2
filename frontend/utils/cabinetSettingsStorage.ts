/**
 * Paramètres généraux du Cabinet Q3 Expertise
 * Stockage persistant et passerelles Outlook, Power Automate, NAS, Pennylane, Teams & Audio
 */

export interface CustomEmailTemplate {
  id: string;
  nom: string;
  /** Destinataire proposé : le dirigeant du dossier, l'expert-comptable, ou à saisir */
  destinataire: 'client' | 'expert' | 'libre';
  /** Signature et boîte d'envoi : Q3 Expertise ou Q3 Social */
  structure: 'compta' | 'social';
  objet: string;
  corps: string;
}

export interface CabinetAdvancedSettings {
  // 1. Outlook & Power Automate
  outlookEmailAccount: string;
  outlookRootFolder: string; // Ex: "Boîte de réception / Clients"
  outlookSubfolderPattern: string; // Ex: "{NUM_CLIENT} - {RAISON_SOCIALE}"

  // 2. NAS & Fichier BDD Excel
  nasAddress: string; // Ex: "\\NAS-Q3\Dossiers_Permanents\"
  bddExcelPath: string; // Ex: "Z:\BDD_Clients_Q3_2026.xlsx"

  // 3. Pennylane API
  pennylaneApiKey: string;

  // 4. Teams & Visio
  teamsDefaultMeetingLink: string;
  teamsAutoGenerateLinks: boolean;

  // 5. Emails & Modèles
  emailMissingDocsSubject: string;
  emailMissingDocsBodyTemplate?: string;
  emailRdvTeamsSubject: string;
  emailRdvTeamsBodyTemplate?: string;
  emailSyntheseExpertSubject?: string;
  emailSyntheseExpertBodyTemplate?: string;
  emailExpertDefault: string;
  /** Modèles d'e-mail créés par l'administrateur */
  customEmailTemplates?: CustomEmailTemplate[];

  /** NAS et BDD Excel de la structure sociale (Q3 Social) : chemins distincts */
  nasAddressSocial?: string;
  bddExcelPathSocial?: string;

  // 6. Signature des e-mails (le nom et le titre sont ceux du compte connecté)
  signatureSubtitle: string;
  signatureCabinetPhone: string;
  signatureCabinetEmail: string;
  signatureWebsite: string;
  signatureAddressLine1: string;
  signatureAddressLine2: string;
  /** true = téléphone / e-mail du collaborateur connecté s'ils sont renseignés, sinon ceux du cabinet */
  signatureUseCollabContact: boolean;
  signatureConfidentiality: string;
  signatureEcoEnabled: boolean;

  // Structure sociale (paie) appartenant au même expert-comptable
  socialStructureName?: string;
  socialEmail?: string;
  /** Dossier racine des sous-dossiers clients dans la boîte Outlook de Q3 Social */
  outlookRootFolderSocial?: string;
  socialPhone?: string;
  socialWebsite?: string;
  socialSubtitle?: string;
  /** Signature Q3 Social : adresse, mentions, contact (sinon reprise de Q3 Expertise) */
  socialAddressLine1?: string;
  socialAddressLine2?: string;
  socialConfidentiality?: string;
  socialEcoEnabled?: boolean;
  socialUseCollabContact?: boolean;
  /** RGPD : transcription des appels et dictée autorisées (désactivable par l'administrateur) */
  transcriptionEnabled?: boolean;
  /** Durée de conservation des notes brutes d'appel, en mois (purge proposée au-delà) */
  transcriptionRetentionMonths?: number;

  // Noms des pôles métiers (vide = nom par défaut)
  poleLabels?: Partial<Record<'presentation_comptes' | 'social' | 'juridique' | 'conseil', string>>;

  // Envoi direct par Microsoft 365 / Outlook (API Graph)
  msGraphClientId: string;
  msGraphTenant: string;
  /** Application Microsoft propre à Q3 Social (vide = celle de Q3 Expertise) */
  msGraphClientIdSocial?: string;
  msGraphTenantSocial?: string;
  /** Boîte Outlook commune de Q3 Expertise (dossiers clients) ; vide = boîte du collaborateur connecté */
  q3Email?: string;

  /**
   * Téléphonie Keyyo : « tel » = lien téléphone standard (ouvert par l'application Keyyo du poste si elle est
   * l'application d'appel par défaut) ; « url » = adresse de click-to-call fournie par Keyyo, avec {NUMERO} ou {NUMERO_INTL}.
   * Ne jamais y mettre de mot de passe (ces paramètres sont lisibles par tous les collaborateurs).
   */
  keyyoMode?: 'tel' | 'url';
  keyyoUrlTemplate?: string;

  /** Opérations juridiques : étapes et pièces par prestation juridique (sinon reprises du produit Pennylane) */
  juridiqueTypes?: Record<string, { etapes: string[]; pieces: string[] }>;

  /** Relance automatique avant clôture (file « E-mails à envoyer », validée par le collaborateur fixe) */
  relanceCloture?: RelanceClotureSettings;

  // 7. Audio & Micro
}

export interface RelanceClotureSettings {
  enabled: boolean;
  /** Nombre de jours avant la clôture (15 par défaut) */
  joursAvant: number;
  objet: string;
  corps: string;
  /** Pièces demandées (identifiants du catalogue, dans l'ordre d'affichage) ; absent = toutes les pièces « clôture » du catalogue */
  piecesIds?: string[];
}

export const DEFAULT_RELANCE_CLOTURE: RelanceClotureSettings = {
  enabled: true,
  joursAvant: 15,
  objet: 'Clôture de l’exercice au {DATE_CLOTURE} — pièces à nous transmettre — {RAISON_SOCIALE}',
  corps:
    'Bonjour {REPRESENTANT},\n\nL’exercice de {RAISON_SOCIALE} sera clôturé le {DATE_CLOTURE}. Pour préparer vos comptes annuels dans les meilleures conditions, merci de nous transmettre, dès la clôture, les éléments suivants :\n\n{LISTE_PIECES}\n\nNous restons à votre disposition pour toute question.\n\nCordialement,',
};

export const getRelanceClotureSettings = (): RelanceClotureSettings => ({ ...DEFAULT_RELANCE_CLOTURE, ...(getStoredAdvancedSettings().relanceCloture || {}) });

export const DEFAULT_ADVANCED_SETTINGS: CabinetAdvancedSettings = {
  // Outlook & Power Automate
  outlookEmailAccount: 'contact@q3expertise.fr',
  outlookRootFolder: 'Boîte de réception / Clients',
  outlookSubfolderPattern: '{NUM_CLIENT} - {RAISON_SOCIALE}',

  // NAS & Excel
  nasAddress: '\\\\NAS-Q3\\Dossiers_Permanents\\',
  bddExcelPath: 'Z:\\BDD_Clients_Q3_2026.xlsx',

  // Pennylane
  pennylaneApiKey: '', // ne jamais écrire de clé réelle dans le code source

  // Teams
  teamsDefaultMeetingLink: 'https://teams.microsoft.com/l/meetup-join/q3-expertise-consultation',
  teamsAutoGenerateLinks: true,

  // Emails
  emailMissingDocsSubject: 'Q3 Expertise — Pièces complémentaires pour votre dossier {FORME} {RAISON_SOCIALE}',
  emailMissingDocsBodyTemplate: `Bonjour {REPRESENTANT},

Dans le cadre de l'ouverture et de la prise en charge de votre dossier {FORME} {RAISON_SOCIALE} par le cabinet SAS Q3 EXPERTISE, nous vous remercions de bien vouloir nous transmettre les documents complémentaires suivants :

{SECTION_COMPTA}
{SECTION_SOCIAL}

Ces éléments sont indispensables pour finaliser votre lettre de mission contractuelle et mettre en place vos accès personnalisés.

Vous pouvez nous adresser ces justificatifs en réponse directe à ce message ou les déposer sur votre espace sécurisé.

Restant à votre entière disposition,

Bien cordialement,`,
  emailRdvTeamsSubject: 'Confirmation de votre rendez-vous avec SAS Q3 EXPERTISE ({DATE_RDV} à {HEURE_RDV})',
  emailRdvTeamsBodyTemplate: `Bonjour {REPRESENTANT},

Nous vous confirmons votre rendez-vous d'échange en visioconférence Microsoft Teams prévu le {DATE_RDV} à {HEURE_RDV}.

Lien direct pour rejoindre la réunion Teams :
{TEAMS_LINK}

Ordre du jour de l'échange :
- Présentation de votre activité ({ACTIVITE})
- Cadrage de vos échéances fiscales et obligations légales
- Présentation de notre accompagnement sur les 4 pôles métiers et remise de la proposition tarifaire adaptée.

Dans l'attente de cet échange,

Bien cordialement,`,
  emailSyntheseExpertSubject: 'Synthèse d\'appel prospect : {FORME} {RAISON_SOCIALE}',
  emailSyntheseExpertBodyTemplate: `Bonjour,

Voici la synthèse de l'appel prospect reçu par {COLLABORATEUR} :

{SYNTHESE}

Coordonnées du dirigeant :
Nom : {REPRESENTANT}
Téléphone : {TELEPHONE}
Email : {EMAIL}

Merci de bien vouloir valider le créneau pour le rendez-vous de découverte Teams.

Cordialement,`,
  emailExpertDefault: 'f.morouche@q3expertise.fr',

  // Signature des e-mails
  signatureSubtitle: "Cabinet d'Expertise Comptable",
  signatureCabinetPhone: '03.20.89.63.50',
  signatureCabinetEmail: 'q3expertise@outlook.fr',
  signatureWebsite: 'www.q3expertise.fr',
  signatureAddressLine1: '2bis, Parvis Marcellin Berthelot',
  signatureAddressLine2: '59510 Hem',
  signatureUseCollabContact: false,
  signatureConfidentiality:
    'Le contenu de ce courriel est confidentiel et destiné uniquement au destinataire spécifié dans le message.',
  signatureEcoEnabled: true,

  q3Email: 'q3expertise@outlook.fr',
  socialStructureName: 'Q3 Social',
  socialEmail: 'centralepaye@outlook.fr',
  socialPhone: '03.20.89.63.50',
  socialWebsite: 'www.q3expertise.fr/social',
  socialSubtitle: 'Gestion Ressources Humaines',
  transcriptionEnabled: true,
  transcriptionRetentionMonths: 6,

  // Envoi direct Outlook : ID de l'application inscrite dans Microsoft Entra (vide = désactivé)
  msGraphClientId: '',
  msGraphTenant: 'common',

  // Audio
};

export const getStoredAdvancedSettings = (): CabinetAdvancedSettings => {
  try {
    const saved = localStorage.getItem('q3_advanced_cabinet_settings_v1');
    if (saved) {
      return { ...DEFAULT_ADVANCED_SETTINGS, ...JSON.parse(saved) };
    }
  } catch (e) {}
  return DEFAULT_ADVANCED_SETTINGS;
};

export const saveStoredAdvancedSettings = (settings: CabinetAdvancedSettings) => {
  try {
    localStorage.setItem('q3_advanced_cabinet_settings_v1', JSON.stringify(settings));
  } catch (e) {}
};

