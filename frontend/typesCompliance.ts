export interface DocumentCheckItem {
  id: string;
  name: string;
  category: "identite_juridique" | "cabinet_contrat" | "administratif_social" | "bancaire_fiscal";
  categoryLabel: string;
  mandatory: boolean;
  received: boolean;
  dateReception?: string;
  dateEmission?: string;
  dateExpiration?: string;
  /** Pièce d'identité : carte d'identité, passeport ou titre de séjour */
  typePiece?: 'cni' | 'passeport' | 'titre_sejour';
  signatureRequired?: boolean;
  signed?: boolean;
  dateSignature?: string;
  status: "conforme" | "manquant" | "a_verifier" | "expire" | "expire_bientot" | "non_signe" | "non_applicable";
  exemptionReason?: string;
  notes?: string;
  storagePath?: string;
}

export type DossierComplianceStatus = 
  | "conforme"      // Vert : tout est reçu, signé, valide
  | "a_completer"   // Rouge/Orange : documents obligatoires manquants
  | "a_regulariser" // Orange : reçu mais non signé ou anomalie
  | "a_actualiser"  // Jaune : document expiré ou bientôt expiré (< 30j)
  | "a_controler";  // Bleu : pièce reçue en attente de vérification manuelle

export interface ClientComplianceSummary {
  clientId: number;
  globalStatus: DossierComplianceStatus;
  totalDocs: number;
  receivedDocs: number;
  missingMandatoryDocs: number;
  expiredDocs: number;
  expiringSoonDocs: number;
  unsignedDocs: number;
  anomaliesCount: number;
  anomaliesList: string[];
}
