export type FormeJuridique = 
  | "SASU" | "SAS" | "SARL" | "EURL" | "SCI" | "SC" 
  | "SCM" | "EI" | "BNC" | "Association" | "SELARL" | "SA";

export type EtapeProspect = 
  | 0 // Nouveau
  | 1 // Appel fait
  | 2 // Envoyé à l'expert
  | 3 // RDV pris
  | 4 // Proposition validée
  | 5 // Documents demandés
  | 6 // Mandats & LM préparés
  | 7 // En cours de signature
  | 8 // Signé
  | 9; // Dossier créé

export type MissionPole = 
  | "presentation_comptes" // 1. Mission de présentation des comptes (tenue, TVA, IS, bilan, liasse)
  | "social"               // 2. Social (à titre indicatif : paie, DSN, embauches)
  | "juridique"            // 3. Juridique (approbation annuelle & extras : transfert de siège, etc.)
  | "conseil";             // 4. Conseil (prévisionnel, optimisation, assistance contrôle)

export interface MissionItem {
  id: string;
  code: string;
  label: string;
  pole: MissionPole;
  category: "presentation_comptes" | "social" | "juridique" | "conseil" | "comptable" | "fiscal";
  priceAnnualHT: number;
  isFavorite: boolean;
  included: boolean;
  description: string;
  details?: string[];
  /** Prestation facturable à l'unité (temps) : acte ou heure ; absent = mission au forfait annuel */
  unite?: 'acte' | 'heure';
  /** Identifiant du produit Pennylane (facturation) */
  pennylaneId?: string;
}

export type CircuitSignatureType = 
  | "yousign_q3" // Circuit 1 : LM Maison Q3 complète (14 pages) signée sur Yousign
  | "pennylane_double" // Circuit 2A : LM Pennylane (JeSignExpert) + Mandats signés sur Yousign
  | "pennylane_annexe"; // Circuit 2B : Mandats PDF générés puis injectés en annexes dans Pennylane (JeSignExpert unique)

export interface ProspectClient {
  id: number;
  isTestClient?: boolean;
  stage: EtapeProspect;
  
  // BDD 56 Columns
  numClient?: number;
  statut: "PROSPECT" | "ACTIF" | "ARCHIVE" | "PERDU";
  /** Prospect perdu : date et motif */
  perdu?: { at: string; par: string; motif?: string };
  /** Étape choisie à la main dans le suivi (tableau) ; `calcule` = étape déduite des données à ce moment-là */
  etapeSuivi?: { etape: number; calcule: number };
  /** Prospect mis à la corbeille (restaurable) */
  supprime?: { at: string; par: string };
  isSocieteACreer?: boolean;
  forme: FormeJuridique | string;
  raisonSociale: string;
  collaborateur: string;
  expertComptable: string;
  source: string;
  
  // Chiffrage honoraires & volumes
  caEstime: number;
  effectif: number;
  nbrEcritures: number;
  honoHT: number; // Honoraire annuel HT
  ttcMois: number; // TTC mensuel = (honoHT * 1.2) / 12
  periodicite: "Mensuelle" | "Trimestrielle" | "Annuelle";
  
  // Clôture & Fiscal
  exercice: string; // Ex: "31/12"
  tva: "Mensuelle" | "Trimestrielle" | "Franchise" | "RSI";
  
  // Dirigeant & Coordonnées
  repCiv: "M." | "Mme";
  repNom: string;
  repPrenom: string;
  repTel: string;
  repMail: string;
  
  // Contact alternatif
  contactCiv?: string;
  contactNom?: string;
  contactPrenom?: string;
  contactTel?: string;
  contactMail?: string;
  
  // Siège
  siegeSociale: string;
  cpSiege: string;
  villeSiege: string;
  capital: number;
  siret: string;
  siren: string;
  rcs: string;
  codeApe: string;
  activite: string;
  
  // Dates
  dateLM: string;
  dateCrea: string;
  debutFacturation: string;
  datePrlv: string;
  
  // Banque & Mandat SEPA
  paysBq: string;
  iban: string;
  codeBic: string;
  banqueNom: string;
  lastIbanSepa?: string; // Pour détection de changement de RIB
  dateMandatSepa?: string;
  sepaRegeneratedCount?: number;
  
  // Mandat INPI (12 mois par défaut ; certains greffes exigent un pouvoir de moins de 3 mois)
  dateMandatInpi?: string;
  inpiValiditeMois?: 3 | 12;
  /** Registre continu des échanges avec le client (appels, rendez-vous, e-mails) */
  echanges?: Echange[];
  /** Opérations juridiques (transfert de siège, cession, mise à jour des statuts…) */
  operationsJuridiques?: OperationJuridique[];
  /** Dernière synthèse globale du dossier (IA, à partir du registre) */
  syntheseDossier?: { at: string; par: string; texte: string };
  /** Identifiant du client dans le Pennylane du cabinet (facturation des temps) */
  pennylaneClientId?: string;
  /** Identifiant du client dans le Pennylane de Q3 Social (facturation des actes de paie) */
  pennylaneClientIdSocial?: string;
  /** Numéro du dossier dans Silae (paie) */
  silaeDossierId?: string;
  /** Envois en signature d'une partie de la lettre de mission (ex. mandat INPI ou SEPA seul) */
  envoisParties?: EnvoiPartie[];
  
  // Mandat TDFC
  dateMandatTdfc?: string;
  
  // Missions
  missionsSelectionnees: string[]; // Liste des IDs de missions
  
  // Circuit de signature
  circuitSignature: CircuitSignatureType;
  
  // Appel & Notes
  callNotes?: string;
  callSynthese?: string;
  rdvDate?: string;
  rdvHour?: string;
  rdvVisio?: boolean;
  rdvLieu?: string;
  rdvTeamsLink?: string;
  /** Notes brutes de l'expert pendant / après le rendez-vous (saisie ou dictée) */
  rdvCompteRendu?: string;

  // Suivi du contact par l'expert-comptable
  /** Date (ISO) d'envoi de la synthèse d'appel à l'expert */
  synthesisSentAt?: string;
  /** Date (ISO) à laquelle l'expert a contacté le prospect (ou RDV fixé) */
  expertContactedAt?: string;
  /** Relances du prospect pendant l'attente du contact de l'expert */
  relances?: { at: string; by: string; note?: string }[];

  // Suivi Pennylane Démo
  pennylaneDemo?: {
    transactionsAJustifier: number;
    facturesEnAttente: number;
    tvaEnCours: string;
    derniereSynchro: string;
  };
  
  // Informations complémentaires pour la lettre de mission (champs du modèle Word)
  lm?: LmInfos;

  /**
   * Structures concernées : comptabilité (Q3 Expertise) et/ou paie (Q3 Social).
   * Absent = comptabilité seule (dossiers existants).
   */
  structures?: { compta: boolean; social: boolean };
  /** Numéro de dossier dans la base de la structure sociale (indépendant du N° compta) */
  numClientSocial?: number;
  social?: SocialInfos;

  /** Fin de l'entrée en relation : pièces → BDD → LM → signature → créations automatiques */
  onboarding?: OnboardingState;

  /** Dossier signalé URGENT (bouton de la fiche) */
  urgent?: boolean;
  urgentAt?: string;
  /** Fiche créée par « Nouvel appel » et pas encore enregistrée par le collaborateur */
  brouillon?: boolean;
  /** Synthèse de l'appel relue et validée par le collaborateur */
  callSyntheseValideeAt?: string;
  /** Synthèse structurée du rendez-vous, modifiable puis validée par l'expert */
  rdvSynthese?: string;
  /** Invitation au rendez-vous réellement envoyée (date) et identifiant de l'événement Outlook */
  rdvInvitationSentAt?: string;
  rdvEventId?: string;
  /** Date et heure (AAAA-MM-JJTHH:mm:ss) de la réunion Teams créée automatiquement */
  rdvEventSlot?: string;
  rdvSyntheseValideeAt?: string;
  /** Suivi des pièces demandées (clé : identifiant de la pièce du catalogue) */
  pieces?: Record<string, PieceSuivi>;
  /** Type de lettre de mission choisi (paramétrage : TVA / non soumis, etc.) */
  lmType?: string;
  /** Répartition des travaux (annexe 1 de la LM) adaptée au client : écarts par rapport au modèle, clé = tâche */
  lmTaches?: Record<string, { cabinet?: boolean; client?: boolean; autres?: boolean; periodicite?: string }>;
  /** Fiche d'acceptation du client remplie par l'expert après le rendez-vous */
  acceptation?: AcceptationClient;
  /** Signature électronique de la lettre de mission */
  signature?: SignatureState;

  /** Équipe du dossier (attribuée par un administrateur) : identifiants de profil */
  collabFixe?: string;
  collabSuppleant?: string;
  /** Besoins repérés à l'appel (pôles), cochés automatiquement d'après les notes et modifiables */
  besoinsIdentifies?: MissionPole[];
  /** Fiche « Activité & organisation » du client */
  organisation?: OrganisationDossier;
  /** Préparation des AGO (assistant) par exercice clos : réponses, documents générés, signature, dépôt INPI */
  agoDossiers?: Record<string, AgoDossier>;
  /** Assemblées générales ordinaires d'approbation des comptes, par exercice clos (clé AAAA-MM-JJ) */
  ago?: Record<string, { tenueLe?: string; par: string; at: string }>;

  // Historique des actions
  historique: {
    at: string;
    msg: string;
  }[];
}

export interface LmInfos {
  suiviParCabinet?: boolean;
  ancienComptableNom?: string;
  ancienComptableAdresse?: string;
  ancienComptableTel?: string;
  ancienComptableMail?: string;
  bilanAncienExo?: boolean;
  retardBilan?: boolean;
  difficultesFinancieres?: boolean;
  /** Dates du premier exercice confié (AAAA-MM-JJ) */
  debut1erExo?: string;
  fin1erExo?: string;
  expertCiv?: string;
  chefMissionCiv?: string;
}

export interface AutomationStatus {
  ok: boolean;
  at: string;
  detail?: string;
}

export interface OnboardingState {
  piecesRecuesAt?: string;
  bddAt?: string;
  lmGenereeAt?: string;
  lmSigneeAt?: string;
  /** Résultat des créations automatiques après signature (clé : pennylane, outlookContact, outlookFolder, ged, gedSocial) */
  automations?: Record<string, AutomationStatus>;
}

export interface AcceptationClient {
  registre?: string; consultation?: string; operateur?: string; preuve?: string;
  /** Réponses (clé = question du modèle 1_03) : oui / non, ou E / M / F pour les risques */
  reponses: Record<string, string>;
  /** Vigilance LCB-FT retenue par l'expert */
  vigilance?: 'simplifiee' | 'standard' | 'renforcee';
  commentaire?: string;
  decision?: 'acceptee' | 'refusee' | 'en_reflexion';
  decideePar?: string;
  decideeAt?: string;
}

export type PieceStatut = 'a_demander' | 'demandee' | 'recue' | 'a_controler' | 'validee' | 'refusee' | 'non_applicable';

export interface PieceSuivi {
  statut: PieceStatut;
  demandeeAt?: string;
  recueAt?: string;
  valideeAt?: string;
  valideePar?: string;
  /** Fichier rangé dans la GED du dossier */
  fichier?: { folder: string; name: string };
  commentaire?: string;
}

export type SignatureStatut = 'brouillon' | 'envoyee' | 'en_attente' | 'signee' | 'refusee' | 'expiree' | 'erreur';

export interface SignatureState {
  statut: SignatureStatut;
  fournisseur: 'yousign' | 'manuel';
  requestId?: string;
  document?: string;
  signataires?: { nom: string; email: string }[];
  envoyeeAt?: string;
  signeeAt?: string;
  majAt?: string;
  erreur?: string;
  /** Fichiers signés et preuve rangés dans la GED */
  fichierSigne?: string;
  preuve?: string;
}

export interface SocialInfos {
  numContrat?: string;
  dateContrat?: string;
  /** Mois de démarrage de la paie (AAAA-MM) */
  debutMission?: string;
  nbEtablissements?: number;
  nbSalaries?: number;
  conventionCollective?: string;
  /** Identifiant du gestionnaire de paie (fiche collaborateur) */
  gestionnaireId?: string;
  gestionnaireCiv?: string;
}

export interface CabinetConfig {
  nom: string;
  forme: string;
  capital: string;
  ordreTableau: string;
  adresse: string;
  cpVille: string;
  tel: string;
  email: string;
  siren: string;
  president: string;
  icsSepa: string;
  emailExpert: string;
  mailMode: "live" | "365" | "app";
  apiAiProvider: "anthropic" | "openai";
  apiAiKey: string;
  defaultTeamsLink: string;
}

export interface BanqueDossier {
  nom: string;
  /** Compte synchronisé dans Pennylane */
  synchroPennylane: boolean;
  commentaire?: string;
}

export interface InterlocuteurDossier {
  nom: string;
  fonction?: string;
  tel?: string;
  mail?: string;
}

/** Fiche « Activité & organisation » (les mots de passe n'y figurent jamais : fichier « Accès » sur le NAS). */
export interface OrganisationDossier {
  particularites?: string;
  banques?: BanqueDossier[];
  logicielCaisse?: string;
  logicielFacturation?: string;
  /** Récupération des pièces : canal (Pennylane, e-mail, dépôt…), interlocuteur et échéance (jour du mois suivant) */
  piecesCanal?: string;
  piecesInterlocuteur?: string;
  piecesJourEcheance?: number;
  piecesCommentaire?: string;
  pointsVigilance?: string;
  interlocuteurs?: InterlocuteurDossier[];
  /** Journal des modifications de la fiche */
  journal?: { at: string; par: string; champ: string }[];
}

export interface AgoAssocie {
  nom: string;
  type: 'physique' | 'morale';
  representant?: string;
  titres: number;
}

/** Réponses de l'assistant AGO (mêmes champs que le serveur) */
export interface AgoData {
  raisonSociale: string;
  forme: string;
  capital: number;
  siege: string;
  cpVille: string;
  rcs: string;
  exerciceClos: string;
  premierExercice: boolean;
  dateAg: string;
  heureAg: string;
  lieuAg: string;
  dirigeantNom: string;
  dirigeantCiv: 'M.' | 'Mme';
  associes: AgoAssocie[];
  resultat: number;
  reportANouveauAnterieur: number;
  autresReserves: number;
  reserveLegaleActuelle: number;
  dotationReserveLegale: number;
  dividendes: number;
  soldeVers: 'report_a_nouveau' | 'autres_reserves';
  datePaiementDividendes: string;
  dividendesAnterieurs: { exercice: string; montant: number; eligibleAbattement: boolean }[];
  depensesSomptuaires: number;
  conventions: string[];
  vote: 'unanimite' | 'majorite';
  villeSignature: string;
  confidentialite: 'aucune' | 'micro' | 'petite';
  /** Aide au choix de la confidentialité */
  totalBilan?: number;
  chiffreAffaires?: number;
  effectifMoyen?: number;
  holding?: boolean;
}

export interface AgoDossier {
  data: AgoData;
  documents?: { ago?: { folder: string; name: string; at: string }; dc?: { folder: string; name: string; at: string } };
  signatures?: { ago?: SignatureState; dc?: SignatureState };
  depot?: { deposeLe: string; par: string; reference?: string };
  majAt?: string;
}

export type LmPartId = 'lm' | 'cg' | 'tdfc' | 'sepa' | 'inpi';
export interface EnvoiPartie {
  requestId: string;
  parts: LmPartId[];
  libelle: string;
  document: string;
  envoyeAt: string;
  par: string;
  statut: SignatureStatut;
  signeAt?: string;
  fichierSigne?: string;
  erreur?: string;
}

export interface Echange {
  id: string;
  /** Date de l'échange (AAAA-MM-JJ) */
  date: string;
  creeLe: string;
  par: string;
  pole: 'compta' | 'social';
  theme: 'comptable' | 'fiscal' | 'juridique' | 'social' | 'gestion' | 'bilan' | 'autre';
  /** Lien de la réunion Teams (transcription récupérée pour les discussions bilan) */
  teamsLien?: string;
  canal: 'appel' | 'rdv' | 'email' | 'teams' | 'autre';
  interlocuteur?: string;
  resume: string;
  notes?: string;
}

export interface OperationJuridique {
  id: string;
  /** Prestation juridique du cabinet (produit Pennylane) */
  prestationId: string;
  libelle: string;
  ouvertLe: string;
  par: string;
  statut: 'en_cours' | 'termine' | 'abandonne';
  echeance?: string;
  etapes: { label: string; faitLe?: string; par?: string }[];
  pieces: { label: string; recueLe?: string }[];
  /** Données de l'opération (nouveau siège, cédant, cessionnaire, prix…) */
  donnees: Record<string, string>;
  notes?: string;
  prixHT: number;
  termineLe?: string;
  /** Temps saisi pour la facturation (menu Temps & facturation) */
  tempsId?: string;
  ficheMajLe?: string;
}
