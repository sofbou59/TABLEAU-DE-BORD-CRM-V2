import { ProspectClient, MissionItem, CabinetConfig } from '../types';

export const CABINET_CONFIG: CabinetConfig = {
  nom: "SAS Q3 EXPERTISE",
  forme: "Société d'Expertise Comptable",
  capital: "3 000 euros",
  ordreTableau: "Tableau de l'Ordre de Lille Métropole",
  adresse: "2 bis Parvis Marcellin Berthelot",
  cpVille: "59510 HEM",
  tel: "03 20 89 63 50",
  email: "q3expertise@outlook.fr",
  siren: "808 267 413",
  president: "M. Farid MOROUCHE",
  icsSepa: "FR02ZZZ668595",
  emailExpert: "f.morouche@q3expertise.fr",
  mailMode: "live",
  apiAiProvider: "anthropic",
  apiAiKey: "",
  defaultTeamsLink: "https://teams.microsoft.com/l/meetup-join/q3-expertise-consultation",
};

export const MISSIONS_CATALOG: MissionItem[] = [
  // 1. Pôle Présentation des comptes (Cœur de métier : tenue, comptes annuels, bilan, liasse, TVA, IS)
  {
    id: "m_presentation_comptes",
    code: "COMPTA_FISC",
    label: "Mission de présentation des comptes (Socle comptable & fiscal)",
    pole: "presentation_comptes",
    category: "presentation_comptes",
    priceAnnualHT: 3000,
    isFavorite: true,
    included: true,
    description: "Tenue comptable dématérialisée au fil de l'eau (obligation au 5 du mois), présentation des comptes annuels (Bilan, Compte de Résultat, Annexe, Liasse fiscale TDFC) et l'ensemble des déclarations fiscales périodiques (TVA CA3/CA12, acomptes et solde IS, CFE, CVAE).",
    details: [
      "Tenue comptable et révision permanente des comptes",
      "Établissement du bilan, compte de résultat et plaquette annuelle",
      "Télédéclaration de la liasse fiscale TDFC",
      "Déclarations de TVA mensuelles ou trimestrielles",
      "Calcul et télé-règlement des acomptes et solde d'IS, CFE",
    ],
  },

  // 2. Pôle Social (À titre indicatif / Gestion de la paie & RH)
  {
    id: "m_social",
    code: "SOCIAL_PAIE",
    label: "Pôle Social & Gestion de la paie (À titre indicatif)",
    pole: "social",
    category: "social",
    priceAnnualHT: 720,
    isFavorite: true,
    included: false,
    description: "Établissement des bulletins de paie, télédéclaration DSN mensuelle, gestion des formalités d'embauche (DPAE, contrat de travail) et sorties de salariés (solde de tout compte, attestation France Travail).",
    details: [
      "Bulletins de salaire conformes et sécurisés",
      "Déclarations sociales nominatives (DSN mensuelles)",
      "Rédaction des contrats de travail et DPAE Urssaf",
      "Gestion des fins de contrat (solde de tout compte, certificat de travail)",
      "Gestion des relations mutuelle, prévoyance et médecine du travail",
    ],
  },

  // 3. Pôle Juridique (Missions annuelles & Extras exceptionnels)
  {
    id: "m_juridique_annuel",
    code: "JURIDIQUE_AGO",
    label: "Secrétariat juridique annuel (Approbation des comptes)",
    pole: "juridique",
    category: "juridique",
    priceAnnualHT: 450,
    isFavorite: true,
    included: false,
    description: "Rapport de gestion du dirigeant, procès-verbal d'assemblée générale ordinaire (AGO), affectation du résultat et formalités obligatoires de dépôt des comptes au greffe.",
    details: [
      "Convocation et rapport de gestion",
      "Procès-verbal de l'Assemblée Générale Ordinaire (AGO)",
      "Feuille de présence et texte des résolutions",
      "Dépôt légal des comptes annuels au greffe via Guichet Unique INPI",
    ],
  },
  {
    id: "m_juridique_extras",
    code: "JURIDIQUE_EXTRAS",
    label: "Extras juridiques exceptionnels (Transfert de siège, statuts, etc.)",
    pole: "juridique",
    category: "juridique",
    priceAnnualHT: 650,
    isFavorite: false,
    included: false,
    description: "Actes et formalités exceptionnelles : transfert de siège social, modification des statuts, augmentation de capital, cession de parts sociales / actions, nomination ou démission de dirigeant.",
    details: [
      "Transfert de siège social (actes + annonce légale + greffe)",
      "Modification de l'objet social ou de la dénomination",
      "Cession de parts ou actions et mise à jour des statuts",
      "Augmentation / réduction de capital",
    ],
  },

  // 4. Pôle Conseil & Accompagnement
  {
    id: "m_conseil_tdb",
    code: "CONSEIL_TDB",
    label: "Tableau de bord de gestion & Suivi de rentabilité",
    pole: "conseil",
    category: "conseil",
    priceAnnualHT: 600,
    isFavorite: true,
    included: false,
    description: "Indicateurs clés de gestion mensuels, suivi du chiffre d'affaires, analyse des marges et alertes de rentabilité pour le dirigeant.",
    details: [
      "Tableau de bord synthétique mensuel",
      "Analyse de la trésorerie et prévisions de décaissements",
      "Suivi des marges commerciales et coûts d'exploitation",
    ],
  },
  {
    id: "m_conseil_previ",
    code: "CONSEIL_PREVI",
    label: "Prévisionnel financier & Optimisation dirigeant",
    pole: "conseil",
    category: "conseil",
    priceAnnualHT: 850,
    isFavorite: false,
    included: false,
    description: "Élaboration de business plan pluriannuel (3 ans), recherche de financements et optimisation de la rémunération du dirigeant (arbitrage salaire vs dividendes).",
    details: [
      "Compte de résultat prévisionnel et plan de financement sur 3 ans",
      "Simulation et arbitrage rémunération dirigeant / dividendes",
      "Accompagnement bancaire et levée de fonds",
    ],
  },
];

/**
 * CLIENT TEST PERMANENT
 * Pré-rempli avec toutes les données requises pour les démonstrations en direct
 */
export const CLIENT_TEST_PERMANENT: ProspectClient = {
  id: 9999,
  isTestClient: true,
  stage: 0, // Nouveau (ou personnalisable)
  numClient: 1042,
  statut: "PROSPECT",
  forme: "SARL",
  raisonSociale: "LUMINA ARCHITECTURE",
  collaborateur: "R. Dhainaut",
  expertComptable: "F. Morouche",
  source: "Google",

  caEstime: 360000,
  effectif: 3,
  nbrEcritures: 1400,
  honoHT: 3600, // 3 600 € HT / an
  ttcMois: 360, // 360 € TTC / mois (300 € HT * 1.2)
  periodicite: "Mensuelle",

  exercice: "31/12",
  tva: "Mensuelle",

  repCiv: "M.",
  repNom: "DUPONT",
  repPrenom: "Alexandre",
  repTel: "06 12 34 56 78",
  repMail: "a.dupont@lumina-architecture.fr",

  siegeSociale: "14 rue des Arts",
  cpSiege: "59000",
  villeSiege: "Lille",
  capital: 10000,
  siret: "92145872300018",
  siren: "921458723",
  rcs: "Lille Métropole",
  codeApe: "7111Z",
  activite: "Activités d'architecture et design d'espace",

  dateLM: "09/10/2026",
  dateCrea: "12/03/2018",
  debutFacturation: "01/11/2026",
  datePrlv: "10 du mois",

  paysBq: "FRANCE",
  iban: "FR7630004001234567890123456",
  codeBic: "BNPAFRPP",
  banqueNom: "BNP Paribas",
  lastIbanSepa: "FR7630004001234567890123456",
  dateMandatSepa: "09/10/2026",
  sepaRegeneratedCount: 0,

  // Fixé à 11 mois pour simuler l'alerte de renouvellement
  dateMandatInpi: "15/11/2025",
  dateMandatTdfc: "09/10/2026",

  missionsSelectionnees: ["m_tenue", "m_bilan", "m_social"],
  circuitSignature: "yousign_q3",

  callNotes: "Projet de gestion comptable globale pour 3 collaborateurs. Souhaite une solution 100% digitale avec dépôt au fil de l'eau.",
  callSynthese: "Synthèse d'appel : Société Lumina Architecture. Besoin paie pour 3 salariés et tenue complète. Budget convenu : 300 € HT / mois.",
  rdvDate: "2026-10-15",
  rdvHour: "14",
  rdvVisio: true,
  rdvTeamsLink: "https://teams.microsoft.com/l/meetup-join/lumina-q3",
  rdvCompteRendu: "Entretien validé. Le client s'engage à déposer ses factures avant le 5 du mois suivant pour la TVA.",

  pennylaneDemo: {
    transactionsAJustifier: 2,
    facturesEnAttente: 1,
    tvaEnCours: "TVA en cours : 2 450 €",
    derniereSynchro: "09/10/2026 14:15",
  },

  historique: [
    { at: "09/10/2026 10:15", msg: "Client test permanent initialisé" },
    { at: "09/10/2026 10:30", msg: "Génération de la liasse des 3 mandats (TDFC, SEPA, INPI)" },
  ],
};

/**
 * EXACT DATA AS SEEN IN THE USER'S CHATGPT MOCKUP SCREENSHOT
 */
