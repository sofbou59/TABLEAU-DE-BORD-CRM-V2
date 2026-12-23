import { ContactBar } from './ContactBar';
import { getEspace, logAudit } from '../serverSync';
import { RibField } from './RibField';
import { ActiviteOrganisationPanel } from './ActiviteOrganisationPanel';
import { OperationsJuridiquesPanel } from './OperationsJuridiquesPanel';
import { DossierEquipePanel } from './DossierEquipePanel';
import { DepotsComptesPanel } from './DepotsComptesPanel';
import { PaieLinksPanel } from './PaieLinksPanel';
import { EchangesPanel } from './EchangesPanel';
import { RibPanel } from './RibPanel';
import { getServerIdentity } from '../serverSync';
import { createTicket, fetchPersonnes } from '../utils/ticketsApi';
import { CopyButton } from './CopyButton';
import { TempsPanel } from './TempsPanel';
import { DossierTicketsPanel } from './DossierTicketsPanel';
import React, { useState } from 'react';
import { ClientComplianceTab } from './ClientComplianceTab';
import { EmailComposerModal } from './EmailComposerModal';
import { ProspectClient, MissionItem, CabinetConfig } from '../types';
import { DocumentCheckItem } from '../typesCompliance';
import { MissingDocsEmailModal } from './MissingDocsEmailModal';
import { ArborescenceDossierPermanent } from './ArborescenceDossierPermanent';
import { ContactLinks } from './ContactLinks';
import { UserProfile } from '../utils/userSession';
import {
  formatEuro,
  formatSiren,
  formatIban,
  getDaysUntilClosing,
  checkInpiValidity,
} from '../utils/calculations';
import { ArrowLeft, Euro, FileCheck, Calendar, Mail, Clock, AlertTriangle, Printer, Edit2, ShieldCheck, Download, BookOpen, Trash2 } from 'lucide-react';
import * as XLSX from 'xlsx';

interface DossierClientViewProps {
  client: ProspectClient;
  missions: MissionItem[];
  documents?: DocumentCheckItem[];
  cabinet?: CabinetConfig;
  currentUser?: UserProfile;
  onBackToTableau: () => void;
  onOpenMandats: () => void;
  onUpdateClient: (updated: ProspectClient) => void;
  onUpdateDocuments?: (docs: DocumentCheckItem[]) => void;
  /** Ouvre la partie du dossier à modifier (identité, honoraires, mandats, pièces, appel, GED) */
  onOpenSection?: (tab: 'identite' | 'hono' | 'mandats' | 'appel' | 'nas' | 'conformite') => void;
  /** Suppression du client (administrateurs, après double confirmation) */
  onDelete?: () => void;
}

type DossierTab = 'synthese' | 'infos' | 'echanges' | 'documents' | 'juridique' | 'social' | 'temps' | 'tickets';
const DOSSIER_TABS: [DossierTab, string][] = [
  ['synthese', 'Synthèse'],
  ['infos', 'Informations'],
  ['echanges', 'Échanges'],
  ['documents', 'Documents'],
  ['juridique', 'Juridique'],
  ['social', 'Social'],
  ['temps', 'Temps & facturation'],
  ['tickets', 'Tickets'],
];

export const DossierClientView: React.FC<DossierClientViewProps> = ({
  client,
  missions,
  documents = [],
  cabinet,
  currentUser,
  onBackToTableau,
  onOpenMandats,
  onUpdateClient,
  onUpdateDocuments,
  onOpenSection,
  onDelete,
}) => {
  const [tab, setTab] = useState<DossierTab>('synthese');
  const [composerOpen, setComposerOpen] = useState(false);
  const [emailModalOpen, setEmailModalOpen] = useState(false);
  const [editModalOpen, setEditModalOpen] = useState(false);

  // Edit modal state
  const [editFormData, setEditFormData] = useState<ProspectClient>({ ...client });

  const daysToClosing = getDaysUntilClosing(client.exercice);
  const inpiStatus = checkInpiValidity(client.dateMandatInpi, client.inpiValiditeMois);
  const isRibModified = Boolean(
    client.lastIbanSepa &&
    client.iban &&
    client.lastIbanSepa.replace(/\s/g, '').toUpperCase() !== client.iban.replace(/\s/g, '').toUpperCase()
  );

  const missingDocsCount = documents.filter((d) => d.status === 'manquant' && d.mandatory).length;

  const handleExportClientExcel = () => {
    const data = [
      {
        "N° Client": client.numClient || "N/A",
        "Raison Sociale": client.raisonSociale,
        "Forme": client.forme,
        "SIREN": client.siren,
        "SIRET": client.siret,
        "Code APE": client.codeApe,
        "Siège": `${client.siegeSociale}, ${client.cpSiege} ${client.villeSiege}`,
        "Dirigeant": `${client.repCiv} ${client.repNom} ${client.repPrenom}`.trim(),
        "Téléphone Dirigeant": client.repTel,
        "E-mail Dirigeant": client.repMail,
        "Clôture": client.exercice,
        "Jours avant clôture": daysToClosing !== null ? daysToClosing : "N/A",
        "Honoraires Annuels HT (€)": client.honoHT,
        "Mensualité TTC (€)": client.ttcMois,
        "Date Prélèvement SEPA": client.datePrlv,
        "IBAN": client.iban,
        "BIC": client.codeBic,
        "Banque": client.banqueNom,
        "Collaborateur": client.collaborateur,
        "Expert-Comptable": client.expertComptable,
        "Statut Mandat INPI": inpiStatus ? (inpiStatus.isExpired ? "Expiré" : inpiStatus.needsAlert11Mois ? `Alerte (${inpiStatus.daysLeft}j)` : "Valide") : "N/A",
      },
    ];

    const ws = XLSX.utils.json_to_sheet(data);
    const wb = XLSX.utils.book_new();
    XLSX.utils.book_append_sheet(wb, ws, "Fiche_Client");
    XLSX.writeFile(wb, `Dossier_${client.raisonSociale.replace(/\s+/g, '_')}_Q3.xlsx`);
    logAudit('export.excel', client.id, 'Fiche du dossier');
  };

  const isAdminUser = getServerIdentity()?.role === 'admin';
  const nomClient = [client.forme, client.raisonSociale].filter(Boolean).join(' ') || client.repNom || 'ce client';
  // Client : suppression réservée à l'administrateur, qui confirme deux fois ; les autres la demandent par ticket
  const supprimerClient = async () => {
    if (isAdminUser) {
      if (!window.confirm(`Supprimer le client « ${nomClient} » (N° ${client.numClient ?? client.numClientSocial ?? '—'}) ?`)) return;
      if (!window.confirm(`Dernière confirmation : la fiche de « ${nomClient} » sera définitivement supprimée (ses fichiers GED restent sur le serveur). Continuer ?`)) return;
      onDelete?.();
      return;
    }
    const motif = window.prompt(`Pourquoi supprimer « ${nomClient} » ? (la demande part en ticket à l’administrateur)`);
    if (!motif) return;
    try {
      const admin = (await fetchPersonnes()).find((p) => p.admin && p.compte !== false);
      if (!admin) throw new Error('Aucun administrateur trouvé.');
      const t = await createTicket({ type: 'demande', titre: `Demande de suppression du client ${nomClient}`, description: motif, assigneA: admin.profileId, dossierId: client.id });
      window.alert(`✓ Demande envoyée à l’administrateur (ticket #${t.numero}).`);
    } catch (e: any) {
      window.alert(`✗ Demande non envoyée : ${e.message}`);
    }
  };

  const handleSaveEdit = () => {
    onUpdateClient(editFormData);
    setEditModalOpen(false);
  };

  return (
    <div className="space-y-3">
      {/* Top Banner Navigation & Quick Actions */}
      <div className="bg-white border border-slate-200 rounded-xl px-4 py-2.5 shadow-2xs sticky top-0 z-20">
        <div className="flex flex-col lg:flex-row lg:items-center justify-between gap-4">
          <div className="flex items-start gap-4">
            <button
              onClick={onBackToTableau}
              className="p-2 rounded-lg border border-slate-200 text-slate-600 hover:text-slate-900 hover:bg-slate-100 transition-colors mt-0.5"
              title="Retourner au tableau de suivi"
            >
              <ArrowLeft className="w-4 h-4" />
            </button>

            <div>
              <h1 className="text-xl font-bold text-slate-900 tracking-tight">
                {client.forme} {client.raisonSociale}
                <span className="ml-2 text-xs font-mono font-semibold text-slate-500">{client.numClient ? `N° ${client.numClient}` : ''}</span>
                {client.isTestClient && <span className="ml-2 text-xs font-semibold bg-amber-100 text-amber-800 px-2 py-0.5 rounded">TEST</span>}
              </h1>
              <p className="text-xs text-slate-500 mt-0.5">
                SIREN <span className="font-mono text-slate-800">{formatSiren(client.siren) || '—'}</span>
                <CopyButton value={client.siren} label="Copier le SIREN" />
                {client.siret && (
                  <>
                    {' '}• SIRET <span className="font-mono text-slate-800">{client.siret}</span>
                    <CopyButton value={client.siret} label="Copier le SIRET" />
                  </>
                )}{' '}
                • NAF {client.codeApe || '—'} • Capital {client.capital ? `${client.capital.toLocaleString('fr-FR')} €` : '—'} • RCS {client.rcs || '—'}
              </p>
              <p className="text-xs text-slate-500">
                Siège : {[client.siegeSociale, [client.cpSiege, client.villeSiege].filter(Boolean).join(' ')].filter(Boolean).join(', ') || '—'} • Dirigeant :{' '}
                <strong>{[client.repCiv, client.repPrenom, client.repNom].filter(Boolean).join(' ') || '—'}</strong> • Collaborateur : <strong>{client.collaborateur}</strong> • Expert :{' '}
                <strong>{client.expertComptable}</strong>
              </p>
              <div className="flex flex-wrap items-center gap-2 mt-1.5">
                <ContactBar client={client} onEmail={currentUser ? () => setComposerOpen(true) : undefined} />
                <button
                  onClick={() => window.dispatchEvent(new CustomEvent('q3:recherche', { detail: { id: client.id } }))}
                  className="px-2 py-1 rounded-lg bg-yellow-100 hover:bg-yellow-200 text-yellow-900 text-xs font-semibold"
                  title="Chercher un mot dans ce dossier (échanges, notes, tickets, documents)"
                >
                  🔍 Rechercher
                </button>
              </div>
            </div>
          </div>

          {/* Quick Actions Right */}
          <div className="flex flex-wrap items-center gap-2">
            <button
              onClick={() => setEditModalOpen(true)}
              className="flex items-center gap-1.5 px-3 py-2 text-xs font-semibold text-slate-700 bg-white border border-slate-200 hover:bg-slate-50 rounded-lg shadow-2xs transition-colors"
            >
              <Edit2 className="w-3.5 h-3.5 text-blue-600" />
              <span>Modifier le dossier</span>
            </button>

            <button
              onClick={supprimerClient}
              className="flex items-center gap-1.5 px-3 py-2 text-xs font-semibold text-rose-700 bg-white border border-rose-200 hover:bg-rose-50 rounded-lg shadow-2xs"
              title={isAdminUser ? 'Supprimer définitivement ce client' : 'Demander à l’administrateur de supprimer ce client'}
            >
              <Trash2 className="w-3.5 h-3.5" />
              <span>{isAdminUser ? 'Supprimer' : 'Demander la suppression'}</span>
            </button>

            <button
              onClick={handleExportClientExcel}
              className="flex items-center gap-1.5 px-3 py-2 text-xs font-semibold text-slate-700 bg-white border border-slate-200 hover:bg-slate-50 rounded-lg shadow-2xs transition-colors"
              title="Exporter la fiche client au format Excel"
            >
              <Download className="w-3.5 h-3.5 text-emerald-600" />
              <span>Exporter fiche (.xlsx)</span>
            </button>


            <button
              onClick={onOpenMandats}
              className="flex items-center gap-2 px-4 py-2 text-xs font-semibold text-white bg-blue-600 hover:bg-blue-700 rounded-lg shadow-sm transition-colors"
            >
              <Printer className="w-3.5 h-3.5" />
              <span>Lettre de mission & Mandats</span>
            </button>
          </div>
        </div>

      </div>


      {/* Onglets : une seule partie du dossier à la fois */}
      <div className="flex flex-wrap gap-1 border-b border-slate-200 text-xs font-semibold">
        {DOSSIER_TABS.filter(([id]) => id !== 'social' || getEspace().structure === 'social').map(([id, l]) => [id, id === 'juridique' && getEspace().structure === 'social' ? 'Contrats & avenants' : l] as const).map(([id, label]) => (
          <button
            key={id}
            onClick={() => setTab(id)}
            className={`px-3 py-2 rounded-t-lg border-b-2 ${tab === id ? 'border-blue-600 text-blue-700 bg-white' : 'border-transparent text-slate-600 hover:text-slate-900'}`}
          >
            {label}
            {id === 'echanges' && (client.echanges || []).length > 0 ? ` (${(client.echanges || []).length})` : ''}
          </button>
        ))}
      </div>

      {tab === 'synthese' && (
        <div className="space-y-4">
          <div className="bg-white border border-slate-200 rounded-xl p-4">
        {/* Global Alert Bar if missing docs or IBAN mismatch */}
        {(missingDocsCount > 0 || isRibModified || inpiStatus?.needsAlert11Mois) && (
          <div className="mt-4 pt-4 border-t border-slate-100 flex flex-wrap gap-3">
            {missingDocsCount > 0 && (
              <div className="flex-1 bg-rose-50 border border-rose-200 text-rose-900 rounded-lg p-2.5 text-xs flex items-center justify-between">
                <span className="flex items-center gap-1.5">
                  <AlertTriangle className="w-4 h-4 text-rose-600" />
                  <strong>Contrôle documentaire :</strong> {missingDocsCount} pièce(s) obligatoire(s) manquante(s).
                </span>
                <button
                  onClick={() => setEmailModalOpen(true)}
                  className="text-xs font-semibold text-rose-700 hover:underline"
                >
                  Générer le mail adapté &gt;
                </button>
              </div>
            )}

            {isRibModified && (
              <div className="flex-1 bg-amber-50 border border-amber-200 text-amber-900 rounded-lg p-2.5 text-xs flex items-center gap-1.5">
                <AlertTriangle className="w-4 h-4 text-amber-600" />
                <span>RIB modifié ({formatIban(client.iban)}). Le mandat SEPA doit être régénéré.</span>
              </div>
            )}

            {inpiStatus?.needsAlert11Mois && (
              <div className="flex-1 bg-purple-50 border border-purple-200 text-purple-900 rounded-lg p-2.5 text-xs flex items-center gap-1.5">
                <Clock className="w-4 h-4 text-purple-600" />
                <span>Mandat INPI expire dans {inpiStatus.daysLeft}j ({inpiStatus.dateExpiration}).</span>
              </div>
            )}
          </div>
        )}

            {!(missingDocsCount > 0 || isRibModified || inpiStatus?.needsAlert11Mois) && <p className="text-xs text-emerald-700 font-semibold">Aucune alerte sur ce dossier.</p>}
          </div>
          <DossierEquipePanel client={client} onSave={onUpdateClient} />
          <div className="grid grid-cols-1 lg:grid-cols-2 gap-6 text-xs">
        {/* ========================================================= */}
        {/* CARTE 2 : CHIFFRAGE & MISSIONS DES 4 PÔLES                */}
        {/* ========================================================= */}
        <div className="bg-white border border-slate-200 rounded-xl p-5 shadow-2xs space-y-4 flex flex-col justify-between">
          <div className="space-y-3">
            <div className="flex items-center justify-between border-b border-slate-200 pb-2">
              <span className="font-bold text-slate-900 text-xs uppercase tracking-wide flex items-center gap-1.5">
                <Euro className="w-4 h-4 text-emerald-600" />
                Missions & Facturation (Lissée)
              </span>
              <span className="text-[10px] font-bold text-emerald-700 bg-emerald-50 px-2 py-0.5 rounded border border-emerald-200">
                12 mensualités
              </span>
            </div>

            {/* Honoraires highlights */}
            <div className="bg-gradient-to-br from-slate-50 to-blue-50/50 p-4 rounded-xl border border-blue-100 space-y-2">
              <div className="flex justify-between items-center">
                <span className="text-slate-600 font-medium">Honoraires Annuels HT :</span>
                <span className="font-mono font-bold text-base text-slate-900">
                  {formatEuro(client.honoHT || 0)}
                </span>
              </div>
              <div className="flex justify-between items-center pt-2 border-t border-slate-200">
                <span className="text-blue-900 font-bold">Mensualité TTC prélevée :</span>
                <span className="font-mono font-bold text-lg text-blue-700">
                  {formatEuro(client.ttcMois || 0)} / mois
                </span>
              </div>
              <div className="flex justify-between text-[11px] text-slate-500 pt-1">
                <span>Prélèvement le : <strong>{client.datePrlv || '10 du mois'}</strong></span>
                <span>Périodicité : <strong>{client.periodicite || 'Mensuelle'}</strong></span>
              </div>
            </div>

            {/* Missions souscrites parmi les 4 pôles */}
            <div className="space-y-2 pt-1">
              <span className="font-bold text-slate-800 text-[11px] uppercase tracking-wide block">
                Missions souscrites dans le contrat :
              </span>
              <div className="space-y-1.5">
                <div className="p-2 rounded-lg bg-blue-50/60 border border-blue-200 flex items-center justify-between">
                  <span className="font-semibold text-blue-900 flex items-center gap-1.5">
                    <BookOpen className="w-3.5 h-3.5 text-blue-600" />
                    1. Présentation des comptes (Bilan, liasse, TVA)
                  </span>
                  <span className="text-[10px] font-bold text-blue-700 bg-blue-100 px-1.5 py-0.2 rounded">Inclus</span>
                </div>

                {client.missionsSelectionnees && client.missionsSelectionnees.includes('m_social') && (
                  <div className="p-2 rounded-lg bg-purple-50/60 border border-purple-200 flex items-center justify-between">
                    <span className="font-semibold text-purple-900">
                      2. Pôle Social & Paie (DSN, contrats)
                    </span>
                    <span className="text-[10px] font-bold text-purple-700 bg-purple-100 px-1.5 py-0.2 rounded">Inclus</span>
                  </div>
                )}

                {client.missionsSelectionnees && client.missionsSelectionnees.includes('m_juridique_annuel') && (
                  <div className="p-2 rounded-lg bg-amber-50/60 border border-amber-200 flex items-center justify-between">
                    <span className="font-semibold text-amber-900">
                      3. Juridique annuel (AGO & dépôt greffe)
                    </span>
                    <span className="text-[10px] font-bold text-amber-700 bg-amber-100 px-1.5 py-0.2 rounded">Inclus</span>
                  </div>
                )}
              </div>
            </div>
          </div>

          <div className="p-3 bg-slate-50 rounded-lg border border-slate-200 text-[11px] text-slate-600 flex items-center gap-2">
            <ShieldCheck className="w-4 h-4 text-emerald-600 shrink-0" />
            <span>Clause du 5 du mois pour les pièces de TVA active.</span>
          </div>
        </div>

        {/* ========================================================= */}
        {/* CARTE 5 : CALENDRIER FISCAL & CLÔTURE D'EXERCICE          */}
        {/* ========================================================= */}
        <div className="bg-white border border-slate-200 rounded-xl p-5 shadow-2xs space-y-4">
          <div className="flex items-center justify-between border-b border-slate-200 pb-2">
            <span className="font-bold text-slate-900 text-xs uppercase tracking-wide flex items-center gap-1.5">
              <Calendar className="w-4 h-4 text-amber-600" />
              Échéances Fiscales & Clôture
            </span>
            <span className="text-[10px] font-mono font-bold text-amber-800 bg-amber-100 px-2 py-0.5 rounded">
              {client.exercice || '31/12'}
            </span>
          </div>

          <div className="space-y-3">
            <div className="p-3 rounded-lg bg-amber-50/70 border border-amber-200 space-y-1">
              <div className="flex justify-between items-center">
                <span className="text-amber-900 font-semibold text-xs">Clôture de l'exercice :</span>
                <span className={`text-[11px] font-bold px-2 py-0.5 rounded font-mono ${
                  daysToClosing !== null && daysToClosing <= 30
                    ? 'bg-rose-100 text-rose-800'
                    : 'bg-amber-100 text-amber-800'
                }`}>
                  {daysToClosing !== null ? `Dans ${daysToClosing} jours` : 'Non renseigné'}
                </span>
              </div>
              <p className="text-[11px] text-amber-800/80">
                Exercice social clos au {client.exercice}. Déclaration de liasse fiscale TDFC attendue sous 3 mois.
              </p>
            </div>

            <div className="space-y-2 text-slate-600">
              <div className="flex justify-between">
                <span className="text-slate-400">Régime de TVA</span>
                <span className="font-bold text-slate-800">{client.tva || 'Mensuelle'}</span>
              </div>
              <div className="flex justify-between">
                <span className="text-slate-400">Dépôt des pièces</span>
                <span className="font-semibold text-blue-700">Au plus tard le 5 du mois</span>
              </div>
              <div className="flex justify-between">
                <span className="text-slate-400">Régime fiscal</span>
                <span className="font-semibold text-slate-800">Impôt sur les Sociétés (IS)</span>
              </div>
            </div>

            {/* Données Pennylane : affichées seulement si elles existent réellement (aucun chiffre par défaut) */}
            {client.pennylaneDemo && (
            <div className="pt-2 border-t border-slate-100 space-y-1.5">
              <div className="flex items-center justify-between text-[11px]">
                <span className="text-slate-500">Flux bancaires Pennylane :</span>
                <span className="font-mono font-bold text-amber-700 bg-amber-50 px-1.5 py-0.2 rounded border border-amber-200">
                  {client.pennylaneDemo.transactionsAJustifier} à justifier
                </span>
              </div>
              <div className="flex items-center justify-between text-[11px]">
                <span className="text-slate-500">Factures fournisseurs :</span>
                <span className="font-mono text-slate-700">
                  {client.pennylaneDemo.facturesEnAttente} en attente
                </span>
              </div>
            </div>
            )}
          </div>
        </div>
          </div>
          {client.syntheseDossier && (
            <div className="bg-violet-50 border border-violet-200 rounded-xl p-4 text-xs">
              <div className="font-bold mb-1">Synthèse du dossier ({new Date(client.syntheseDossier.at).toLocaleDateString('fr-FR')})</div>
              <pre className="whitespace-pre-wrap font-sans">{client.syntheseDossier.texte}</pre>
            </div>
          )}
        </div>
      )}

      {tab === 'infos' && (
        <div className="space-y-2">
      {/* Accès direct à toutes les parties du dossier, modifiables sans changer de menu */}
      {onOpenSection && (
        <div className="flex flex-wrap gap-2 text-xs">
          {(
            [
              ['identite', 'Identité & société'],
              ['hono', 'Missions & facturation'],
              ['conformite', 'Pièces & conformité'],
              ['mandats', 'Mandats (TDFC, SEPA, INPI)'],
              ['appel', 'Appel & RDV'],
              ['nas', 'GED (dossier permanent)'],
            ] as const
          ).map(([tab, label]) => (
            <button
              key={tab}
              onClick={() => onOpenSection(tab)}
              className="px-2 py-1 rounded-lg border border-slate-300 bg-white hover:bg-slate-50 font-semibold text-slate-800 flex items-center gap-1"
            >
              <Edit2 className="w-3.5 h-3.5 text-blue-600" /> {label}
            </button>
          ))}
          <button onClick={() => setComposerOpen(true)} className="px-2 py-1 rounded-lg border border-indigo-200 bg-indigo-50 text-indigo-800 font-semibold flex items-center gap-1.5">
            <Mail className="w-3.5 h-3.5" /> E-mail (modèles)
          </button>
        </div>
      )}

          <RibPanel client={client} onSave={onUpdateClient} />
          <ActiviteOrganisationPanel client={client} auteur={currentUser ? `${currentUser.prenom} ${currentUser.nom}` : 'Utilisateur'} onSave={onUpdateClient} />
        </div>
      )}

      {tab === 'echanges' && <EchangesPanel client={client} onSave={onUpdateClient} />}

      {tab === 'documents' && (
        <div className="space-y-4">
          <div className="text-xs">
        {/* ========================================================= */}
        {/* CARTE 4 : CONTRÔLE DOCUMENTAIRE & PIÈCES MANQUANTES       */}
        {/* ========================================================= */}
        <div className="bg-white border border-slate-200 rounded-xl p-5 shadow-2xs space-y-4 lg:col-span-2">
          <div className="flex items-center justify-between border-b border-slate-200 pb-2">
            <div>
              <span className="font-bold text-slate-900 text-xs uppercase tracking-wide flex items-center gap-1.5">
                <FileCheck className="w-4 h-4 text-blue-600" />
                Pièces justificatives & Conformité ({documents.length} pièces)
              </span>
              <p className="text-[11px] text-slate-500 mt-0.5">
                Vérification d'exhaustivité pour la lettre de mission et le dossier permanent.
              </p>
            </div>

            <button
              onClick={() => setEmailModalOpen(true)}
              className="flex items-center gap-1.5 px-3 py-1.5 bg-blue-600 hover:bg-blue-700 text-white rounded-lg text-xs font-semibold shadow-xs transition-colors"
            >
              <Mail className="w-3.5 h-3.5" />
              <span>Générer l'e-mail avec pièces cochées</span>
            </button>
          </div>

          {/* Liste complète des pièces, modifiable directement depuis le dossier */}
          {onUpdateDocuments ? (
            <ClientComplianceTab
              client={client}
              documents={documents}
              onUpdateDocuments={onUpdateDocuments}
              collaborateurNom={currentUser ? `${currentUser.prenom} ${currentUser.nom}` : undefined}
            />
          ) : (
            <p className="text-slate-500">{documents.length} pièce(s) suivie(s).</p>
          )}
        </div>

          </div>
      {/* ========================================================= */}
      {/* ARBORESCENCE DU DOSSIER PERMANENT (A À H) & DOSSIERS ANNUELS */}
      {/* ========================================================= */}
      <div className="space-y-3">
        <div className="flex items-center justify-between">
          <div>
            <h2 className="text-base font-bold text-slate-900 tracking-tight">
              Arborescence Documentaire & Classement Réseau NAS
            </h2>
            <p className="text-xs text-slate-500">
              0 - Dossier permanent (A à H), 1 - Dossier général annuel et 2 - Dossier de contrôle annuel.
            </p>
          </div>
        </div>

        <ArborescenceDossierPermanent client={client} />
      </div>

        </div>
      )}

      {tab === 'juridique' && (
        <div className="space-y-4">
          <OperationsJuridiquesPanel prospects={[client]} client={client} auteur={currentUser ? `${currentUser.prenom} ${currentUser.nom}` : 'Utilisateur'} onUpdate={onUpdateClient} />
          {getEspace().structure !== 'social' && <DepotsComptesPanel client={client} auteur={currentUser ? `${currentUser.prenom} ${currentUser.nom}` : 'Utilisateur'} onSave={onUpdateClient} />}
          <div className="text-xs">
        {/* ========================================================= */}
        {/* CARTE 3 : MANDATS OFFICIELS (TDFC, SEPA, INPI)            */}
        {/* ========================================================= */}
        <div className="bg-white border border-slate-200 rounded-xl p-5 shadow-2xs space-y-4 flex flex-col justify-between">
          <div className="space-y-3">
            <div className="flex items-center justify-between border-b border-slate-200 pb-2">
              <span className="font-bold text-slate-900 text-xs uppercase tracking-wide flex items-center gap-1.5">
                <FileCheck className="w-4 h-4 text-indigo-600" />
                Mandats Réglementaires (3 Actes)
              </span>
              <button
                onClick={onOpenMandats}
                className="text-[11px] text-blue-600 hover:underline font-semibold"
              >
                Voir tout &gt;
              </button>
            </div>

            {/* 1. Mandat TDFC */}
            <div className="p-3 rounded-lg border border-slate-200 bg-slate-50/60 space-y-1">
              <div className="flex items-center justify-between">
                <span className="font-bold text-slate-800 text-[11px]">
                  1. Mandat TDFC (impots.gouv.fr)
                </span>
                <span className="text-[10px] font-bold text-emerald-700 bg-emerald-100 px-1.5 py-0.2 rounded">
                  ✓ Permanent Actif
                </span>
              </div>
              <p className="text-[11px] text-slate-500">
                Télédéclarations EDI-TVA, solde IS et transmission de la liasse fiscale auprès de la DGFiP.
              </p>
            </div>

            {/* 2. Mandat SEPA */}
            <div className={`p-3 rounded-lg border space-y-1 ${
              isRibModified ? 'bg-amber-50/80 border-amber-300' : 'bg-slate-50/60 border-slate-200'
            }`}>
              <div className="flex items-center justify-between">
                <span className="font-bold text-slate-800 text-[11px]">
                  2. Mandat de Prélèvement SEPA Core
                </span>
                <span className={`text-[10px] font-bold px-1.5 py-0.2 rounded ${
                  isRibModified ? 'bg-amber-200 text-amber-900' : 'bg-emerald-100 text-emerald-700'
                }`}>
                  {isRibModified ? 'RIB Modifié' : '✓ Conforme'}
                </span>
              </div>
              <div className="text-[11px] font-mono text-slate-700 truncate">
                IBAN : {formatIban(client.iban)}
              </div>
              <div className="text-[10px] text-slate-500 flex justify-between">
                <span>Banque : {client.banqueNom || 'BNP Paribas'}</span>
                <span>BIC : {client.codeBic || 'BNPAFRPP'}</span>
              </div>
            </div>

            {/* 3. Mandat INPI */}
            <div className={`p-3 rounded-lg border space-y-1 ${
              inpiStatus?.needsAlert11Mois ? 'bg-purple-50/80 border-purple-300' : 'bg-slate-50/60 border-slate-200'
            }`}>
              <div className="flex items-center justify-between">
                <span className="font-bold text-slate-800 text-[11px]">
                  3. Mandat Guichet Unique INPI (12 mois)
                </span>
                <span className={`text-[10px] font-bold px-1.5 py-0.2 rounded ${
                  inpiStatus?.needsAlert11Mois ? 'bg-purple-200 text-purple-900' : 'bg-emerald-100 text-emerald-700'
                }`}>
                  {inpiStatus ? (inpiStatus.isExpired ? 'Expiré' : inpiStatus.needsAlert11Mois ? `Alerte (${inpiStatus.daysLeft}j)` : 'Valide') : 'À renouveler'}
                </span>
              </div>
              <div className="text-[10px] text-slate-500 flex justify-between">
                <span>Échéance : <strong>{inpiStatus?.dateExpiration || 'Dans 12 mois'}</strong></span>
                <span>Formalités RCS/RNE</span>
              </div>
            </div>
          </div>

          <div className="pt-2 text-right">
            <span className="text-[11px] text-slate-400">Circuit Yousign / JeSignExpert</span>
          </div>
        </div>

          </div>
        </div>
      )}

      {tab === 'social' && <PaieLinksPanel client={client} />}

      {tab === 'temps' && <TempsPanel client={client} onSave={onUpdateClient} />}

      {tab === 'tickets' && <DossierTicketsPanel client={client} prospects={[client]} />}

      {/* ========================================================= */}
      {/* MODAL 1 : E-MAIL DYNAMIQUE PIÈCES MANQUANTES              */}
      {/* ========================================================= */}
      {emailModalOpen && (
        <MissingDocsEmailModal
          client={client}
          documents={documents}
          currentUser={currentUser}
          onClose={() => setEmailModalOpen(false)}
        />
      )}

      {/* ========================================================= */}
      {/* MODAL 2 : ÉDITION RAPIDE DES INFORMATIONS DU DOSSIER      */}
      {/* ========================================================= */}
      {editModalOpen && (
        <div className="fixed inset-0 z-50 bg-slate-900/60 backdrop-blur-xs flex items-center justify-center p-4">
          <div className="bg-white rounded-2xl w-full max-w-2xl p-6 shadow-2xl space-y-5">
            <div className="flex justify-between items-center border-b border-slate-200 pb-3">
              <h3 className="font-bold text-base text-slate-900">
                Modifier le dossier client ({client.raisonSociale})
              </h3>
              <button
                onClick={() => setEditModalOpen(false)}
                className="text-slate-400 hover:text-slate-700"
              >
                ✕
              </button>
            </div>

            <div className="grid grid-cols-2 gap-4 text-xs">
              <div>
                <label className="text-slate-600 font-semibold block mb-1">Raison Sociale</label>
                <input
                  type="text"
                  value={editFormData.raisonSociale}
                  onChange={(e) => setEditFormData({ ...editFormData, raisonSociale: e.target.value })}
                  className="w-full p-2 border border-slate-200 rounded-lg"
                />
              </div>

              <div>
                <label className="text-slate-600 font-semibold block mb-1">Forme juridique</label>
                <input
                  type="text"
                  value={editFormData.forme}
                  onChange={(e) => setEditFormData({ ...editFormData, forme: e.target.value })}
                  className="w-full p-2 border border-slate-200 rounded-lg"
                />
              </div>

              <div>
                <label className="text-slate-600 font-semibold block mb-1">SIREN</label>
                <input
                  type="text"
                  value={editFormData.siren}
                  onChange={(e) => setEditFormData({ ...editFormData, siren: e.target.value })}
                  className="w-full p-2 border border-slate-200 rounded-lg font-mono"
                />
              </div>

              <div>
                <label className="text-slate-600 font-semibold block mb-1">Honoraires Annuel HT (€)</label>
                <input
                  type="number"
                  value={editFormData.honoHT}
                  onChange={(e) => {
                    const h = parseFloat(e.target.value) || 0;
                    setEditFormData({
                      ...editFormData,
                      honoHT: h,
                      ttcMois: Math.round(((h * 1.2) / 12) * 100) / 100,
                    });
                  }}
                  className="w-full p-2 border border-slate-200 rounded-lg font-mono"
                />
              </div>

              <div>
                <label className="text-slate-600 font-semibold block mb-1">Nom du Dirigeant</label>
                <input
                  type="text"
                  value={editFormData.repNom}
                  onChange={(e) => setEditFormData({ ...editFormData, repNom: e.target.value })}
                  className="w-full p-2 border border-slate-200 rounded-lg"
                />
              </div>

              <div>
                <label className="text-slate-600 font-semibold block mb-1">Prénom du Dirigeant</label>
                <input
                  type="text"
                  value={editFormData.repPrenom}
                  onChange={(e) => setEditFormData({ ...editFormData, repPrenom: e.target.value })}
                  className="w-full p-2 border border-slate-200 rounded-lg"
                />
              </div>

              <div>
                <label className="text-slate-600 font-semibold block mb-1">Tél Dirigeant</label>
                <div className="flex items-center gap-1.5">
                  <input
                    type="tel"
                    value={editFormData.repTel}
                    onChange={(e) => setEditFormData({ ...editFormData, repTel: e.target.value })}
                    className="w-full p-2 border border-slate-200 rounded-lg font-mono"
                  />
                  <ContactLinks phone={editFormData.repTel} />
                </div>
              </div>

              <div>
                <label className="text-slate-600 font-semibold block mb-1">E-mail Dirigeant</label>
                <div className="flex items-center gap-1.5">
                  <input
                    type="email"
                    value={editFormData.repMail}
                    onChange={(e) => setEditFormData({ ...editFormData, repMail: e.target.value })}
                    className="w-full p-2 border border-slate-200 rounded-lg"
                  />
                  <ContactLinks email={editFormData.repMail} />
                </div>
              </div>

              <div className="col-span-2">
                <label className="text-slate-600 font-semibold block mb-1">IBAN de la société</label>
                <RibField clientId={editFormData.id} value={editFormData.iban} onChange={(v) => setEditFormData({ ...editFormData, iban: v })} />
              </div>
            </div>

            <div className="flex justify-end gap-2 pt-3 border-t border-slate-200">
              <button
                onClick={() => setEditModalOpen(false)}
                className="px-4 py-2 border border-slate-200 rounded-lg text-xs font-semibold text-slate-700 hover:bg-slate-50"
              >
                Annuler
              </button>
              <button
                onClick={handleSaveEdit}
                className="px-4 py-2 bg-blue-600 hover:bg-blue-700 text-white rounded-lg text-xs font-semibold shadow-sm"
              >
                Enregistrer les modifications
              </button>
            </div>
          </div>
        </div>
      )}
      {composerOpen && currentUser && (
        <EmailComposerModal
          client={client}
          currentUser={currentUser}
          onClose={() => setComposerOpen(false)}
          onSent={(msg) => onUpdateClient({ ...client, historique: [...(client.historique || []), { at: new Date().toLocaleString('fr-FR'), msg }] })}
        />
      )}
    </div>
  );
};
