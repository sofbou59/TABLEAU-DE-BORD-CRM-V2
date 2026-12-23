import { EmailComposerModal } from './EmailComposerModal';
import { ContactBar } from './ContactBar';
import { ContactLinks } from './ContactLinks';
import { DepotsComptesPanel } from './DepotsComptesPanel';
import { formeNonConcernee, agoEtat, DepotsComptes, dernierExerciceClos, fetchAllCachedDepots, fetchDepots, frDate, setAgo, situationCouleur } from '../utils/depotsComptes';
import { logAudit } from '../serverSync';
import React, { useEffect, useState } from 'react';
import { DocumentCheckItem, ClientComplianceSummary } from '../typesCompliance';
import { ProspectClient } from '../types';
import { calculateClientCompliance, getDaysRemaining } from '../utils/complianceEngine';
import { MissingDocsEmailModal } from './MissingDocsEmailModal';
import { UserProfile, USERS_LIST } from '../utils/userSession';
import { Search, AlertTriangle, Clock, Mail, ExternalLink, ChevronRight, Download, ShieldCheck, RotateCcw } from 'lucide-react';
import * as XLSX from 'xlsx';

interface ControleDocumentaireViewProps {
  prospects: ProspectClient[];
  clientsDocuments: Record<number, DocumentCheckItem[]>;
  currentUser?: UserProfile;
  onSelectProspect: (prospect: ProspectClient) => void;
  onOpenComplianceTab: (prospect: ProspectClient) => void;
  /** Mise à jour d'un dossier (case AGO) */
  onUpdateProspect?: (prospect: ProspectClient) => void;
}

export const ControleDocumentaireView: React.FC<ControleDocumentaireViewProps> = ({
  prospects,
  clientsDocuments,
  currentUser = USERS_LIST[0],
  onSelectProspect,
  onOpenComplianceTab,
  onUpdateProspect,
}) => {
  const auteur = `${currentUser.prenom} ${currentUser.nom}`.trim();
  // Dépôts des comptes (BODACC) : derniers résultats connus, actualisables d'un clic
  const [depots, setDepots] = useState<Record<string, DepotsComptes | null>>({});
  const [depotsLoading, setDepotsLoading] = useState<string | null>(null);
  useEffect(() => {
    fetchAllCachedDepots().then(setDepots).catch(() => undefined);
  }, []);
  const refreshAllDepots = async () => {
    const list = prospects.filter((p) => p.statut === 'ACTIF');
    for (let i = 0; i < list.length; i++) {
      setDepotsLoading(`${i + 1}/${list.length}`);
      try {
        const d = await fetchDepots(list[i].id, true);
        setDepots((m) => ({ ...m, [list[i].id]: d }));
      } catch {
        /* dossier suivant */
      }
    }
    setDepotsLoading(null);
  };
  const toggleAgo = (p: ProspectClient, exercice: string, tenue: boolean) => onUpdateProspect?.(setAgo(p, exercice, tenue, auteur));
  const [searchTerm, setSearchTerm] = useState('');
  const [filterStatus, setFilterStatus] = useState<string>('all');
  const [filterDocType, setFilterDocType] = useState<string>('all');
  const [filterCollab, setFilterCollab] = useState<string>('all');
  const [filterEcheance, setFilterEcheance] = useState<string>('all');
  const [emailModalClient, setEmailModalClient] = useState<ProspectClient | null>(null);
  const [composerClient, setComposerClient] = useState<ProspectClient | null>(null);

  // Quick stat filter click handler
  const [activeQuickFilter, setActiveQuickFilter] = useState<string | null>(null);
  // Niveau 1 : liste des dossiers ; niveau 2 : contrôle du dossier ouvert
  const [openDossierId, setOpenDossierId] = useState<number | null>(null);

  // Compute compliance summaries for each client
  const clientSummaries: Record<number, ClientComplianceSummary> = {};
  prospects.forEach((p) => {
    const docs = clientsDocuments[p.id] || [];
    clientSummaries[p.id] = calculateClientCompliance(p.id, docs);
  });

  // Global indicator totals
  const totalDossiers = prospects.length;
  const dossiersConformes = prospects.filter((p) => clientSummaries[p.id]?.globalStatus === 'conforme').length;
  const dossiersACompleter = prospects.filter((p) => clientSummaries[p.id]?.globalStatus === 'a_completer').length;

  const totalLmNonSignees = prospects.filter((p) => {
    const docs = clientsDocuments[p.id] || [];
    const lm = docs.find((d) => d.id === 'doc_lm');
    return lm && (!lm.received || !lm.signed);
  }).length;

  const totalMandatsManquants = prospects.filter((p) => {
    const docs = clientsDocuments[p.id] || [];
    const mandats = docs.filter((d) => d.id.startsWith('doc_mandat_'));
    return mandats.some((m) => !m.received || !m.signed);
  }).length;

  const totalCniExpirees = prospects.filter((p) => {
    const docs = clientsDocuments[p.id] || [];
    const cni = docs.find((d) => d.id === 'doc_cni');
    return cni && cni.status === 'expire';
  }).length;

  // Flatten row data: one row per document or client depending on filter
  // Requirement 5: Table displaying Client, Société, SIREN, Collaborateur, Document attendu, Reçu, Signature, Expiration, Statut, Action à réaliser
  interface TableRowData {
    client: ProspectClient;
    doc: DocumentCheckItem;
    summary: ClientComplianceSummary;
  }

  const allRows: TableRowData[] = [];
  prospects.forEach((p) => {
    const docs = clientsDocuments[p.id] || [];
    const summary = clientSummaries[p.id];
    docs.forEach((doc) => {
      allRows.push({ client: p, doc, summary });
    });
  });

  // Filtering logic
  const filteredRows = allRows.filter(({ client, doc, summary }) => {
    // Search term
    const matchSearch =
      (client.raisonSociale || '').toLowerCase().includes(searchTerm.toLowerCase()) ||
      (client.siren || '').includes(searchTerm) ||
      (client.repNom || '').toLowerCase().includes(searchTerm.toLowerCase()) ||
      (doc.name || '').toLowerCase().includes(searchTerm.toLowerCase());

    // Filter status
    let matchStatus = true;
    if (filterStatus === 'manquant') matchStatus = doc.status === 'manquant';
    else if (filterStatus === 'non_signe') matchStatus = doc.status === 'non_signe';
    else if (filterStatus === 'expire') matchStatus = doc.status === 'expire';
    else if (filterStatus === 'expire_bientot') matchStatus = doc.status === 'expire_bientot';
    else if (filterStatus === 'conforme') matchStatus = doc.status === 'conforme';

    // Quick stat filter overrides
    if (activeQuickFilter === 'lm_non_signee') {
      matchStatus = doc.id === 'doc_lm' && (!doc.received || !doc.signed);
    } else if (activeQuickFilter === 'mandats_manquants') {
      matchStatus = doc.id.startsWith('doc_mandat_') && (!doc.received || !doc.signed);
    } else if (activeQuickFilter === 'cni_expiree') {
      matchStatus = doc.id === 'doc_cni' && doc.status === 'expire';
    } else if (activeQuickFilter === 'a_completer') {
      matchStatus = summary.globalStatus === 'a_completer';
    } else if (activeQuickFilter === 'conforme_global') {
      matchStatus = summary.globalStatus === 'conforme';
    }

    // Filter doc type
    let matchDocType = true;
    if (filterDocType !== 'all') {
      matchDocType = doc.id === filterDocType;
    }

    // Filter collaborator
    let matchCollab = true;
    if (filterCollab !== 'all') {
      matchCollab = client.collaborateur === filterCollab;
    }

    // Filter echeance
    let matchEcheance = true;
    if (filterEcheance !== 'all') {
      const days = getDaysRemaining(doc.dateExpiration);
      if (days === null) matchEcheance = false;
      else if (filterEcheance === 'expire') matchEcheance = days <= 0;
      else if (filterEcheance === '30') matchEcheance = days > 0 && days <= 30;
      else if (filterEcheance === '60') matchEcheance = days > 0 && days <= 60;
      else if (filterEcheance === '90') matchEcheance = days > 0 && days <= 90;
    }

    return matchSearch && matchStatus && matchDocType && matchCollab && matchEcheance;
  });

  const [showExportMenu, setShowExportMenu] = useState(false);

  const exportRowsToExcel = (rowsToExport: TableRowData[], fileTitle: string) => {
    const data = rowsToExport.map(({ client, doc, summary }) => ({
      "Client": `${client.forme} ${client.raisonSociale}`,
      "SIREN": client.siren,
      "Collaborateur": client.collaborateur,
      "Document attendu": doc.name,
      "Catégorie": doc.categoryLabel,
      "Reçu": doc.received ? "OUI" : "NON",
      "Signé": doc.signatureRequired ? (doc.signed ? "OUI" : "NON") : "N/A",
      "Date d'expiration": doc.dateExpiration || "N/A",
      "Statut document": doc.status,
      "Statut global dossier": summary.globalStatus,
      "Action à réaliser": doc.status === 'manquant' ? "Relancer client" : doc.status === 'non_signe' ? "Faire signer" : doc.status === 'expire' ? "Demander renouvellement" : "Aucune",
    }));

    const ws = XLSX.utils.json_to_sheet(data);
    const wb = XLSX.utils.book_new();
    XLSX.utils.book_append_sheet(wb, ws, "Controle_Documentaire");
    XLSX.writeFile(wb, `${fileTitle}_Q3_${new Date().toISOString().slice(0, 10)}.xlsx`);
    logAudit('export.excel', undefined, `Contrôle documentaire : ${fileTitle}`);
  };

  const handleExportFiltered = () => {
    let name = "Controle_Documentaire_Vue_Actuelle";
    if (filterStatus === 'expire' || activeQuickFilter === 'cni_expiree') {
      name = "Documents_Expires";
    } else if (filterStatus === 'manquant') {
      name = "Documents_Manquants";
    } else if (filterStatus === 'non_signe' || activeQuickFilter === 'lm_non_signee') {
      name = "Documents_Non_Signes";
    }
    exportRowsToExcel(filteredRows, name);
  };

  const handleExportExpiredOnly = () => {
    const expiredRows = allRows.filter((r) => r.doc.status === 'expire' || r.doc.status === 'expire_bientot');
    exportRowsToExcel(expiredRows, "Documents_Expires_et_Echeances");
  };

  const handleExportMissingOnly = () => {
    const missingRows = allRows.filter((r) => r.doc.status === 'manquant' && r.doc.mandatory);
    exportRowsToExcel(missingRows, "Pieces_Manquantes_Obligatoires");
  };

  const collabs = Array.from(new Set(prospects.map((p) => p.collaborateur).filter(Boolean)));

  // Regroupement par dossier (les filtres s'appliquent aux documents, un dossier apparaît s'il en reste au moins un)
  const dossiers = Array.from(
    filteredRows.reduce((map, row) => {
      const all = allRows.filter((r) => r.client.id === row.client.id);
      if (!map.has(row.client.id)) {
        map.set(row.client.id, {
          client: row.client,
          total: all.length,
          anomalies: all.filter((r) => r.doc.status === 'manquant' || r.doc.status === 'non_signe').length,
          expired: all.filter((r) => r.doc.status === 'expire').length,
          soon: all.filter((r) => r.doc.status === 'expire_bientot').length,
          ok: all.filter((r) => r.doc.status === 'conforme').length,
        });
      }
      return map;
    }, new Map<number, { client: ProspectClient; total: number; anomalies: number; expired: number; soon: number; ok: number }>()).values(),
  ).sort((x, y) => Number(Boolean(y.client.urgent)) - Number(Boolean(x.client.urgent)) || y.anomalies + y.expired - (x.anomalies + x.expired));
  const openDossier = openDossierId !== null ? prospects.find((p) => p.id === openDossierId) || null : null;
  const dossierRows = openDossier ? filteredRows.filter((r) => r.client.id === openDossier.id) : [];

  return (
    <div className="space-y-6">
      {/* 1. Header with Title & Export Actions */}
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4 border-b border-slate-200 pb-4">
        <div>
          <h1 className="text-xl font-bold text-slate-900 tracking-tight flex items-center gap-2">
            <ShieldCheck className="w-5 h-5 text-blue-600" />
            <span>Contrôle Documentaire & Conformité du Portefeuille</span>
          </h1>
          <p className="text-xs text-slate-500 mt-0.5">
            Surveillance centralisée des pièces manquantes, lettres de mission non signées et échéances de validité de l'ensemble du portefeuille.
          </p>
        </div>

        <div className="flex items-center gap-2 relative">
          <button
            onClick={handleExportFiltered}
            className="flex items-center gap-1.5 px-3.5 py-2 text-xs font-semibold text-slate-700 bg-white border border-slate-200 hover:bg-slate-50 rounded-lg shadow-2xs transition-colors"
            title="Exporter les résultats selon les filtres actuellement appliqués"
          >
            <Download className="w-3.5 h-3.5 text-emerald-600" />
            <span>Exporter la sélection ({filteredRows.length})</span>
          </button>

          <button
            onClick={() => setShowExportMenu(!showExportMenu)}
            className="px-2.5 py-2 text-xs font-semibold text-slate-700 bg-white border border-slate-200 hover:bg-slate-50 rounded-lg shadow-2xs transition-colors flex items-center gap-1"
            title="Options d'exportation Excel avancées"
          >
            <span>Options d'export</span>
            <ChevronRight className={`w-3.5 h-3.5 transition-transform ${showExportMenu ? 'rotate-90' : ''}`} />
          </button>

          {showExportMenu && (
            <div className="absolute right-0 top-11 z-30 bg-white border border-slate-200 rounded-xl shadow-lg p-2 min-w-[260px] text-xs space-y-1">
              <button
                onClick={() => {
                  handleExportExpiredOnly();
                  setShowExportMenu(false);
                }}
                className="w-full text-left px-3 py-2 rounded-lg hover:bg-slate-50 flex items-center justify-between text-amber-900 font-medium"
              >
                <div className="flex items-center gap-2">
                  <AlertTriangle className="w-3.5 h-3.5 text-amber-600" />
                  <span>Exporter les documents expirés</span>
                </div>
                <span className="font-mono text-slate-400">
                  {allRows.filter((r) => r.doc.status === 'expire' || r.doc.status === 'expire_bientot').length}
                </span>
              </button>

              <button
                onClick={() => {
                  handleExportMissingOnly();
                  setShowExportMenu(false);
                }}
                className="w-full text-left px-3 py-2 rounded-lg hover:bg-slate-50 flex items-center justify-between text-red-900 font-medium"
              >
                <div className="flex items-center gap-2">
                  <Clock className="w-3.5 h-3.5 text-red-600" />
                  <span>Exporter les pièces manquantes</span>
                </div>
                <span className="font-mono text-slate-400">
                  {allRows.filter((r) => r.doc.status === 'manquant' && r.doc.mandatory).length}
                </span>
              </button>

              <button
                onClick={() => {
                  exportRowsToExcel(allRows, "Controle_Documentaire_Complet");
                  setShowExportMenu(false);
                }}
                className="w-full text-left px-3 py-2 rounded-lg hover:bg-slate-50 flex items-center justify-between text-slate-800 font-medium border-t border-slate-100 mt-1 pt-1"
              >
                <div className="flex items-center gap-2">
                  <Download className="w-3.5 h-3.5 text-blue-600" />
                  <span>Exporter l'intégralité du contrôle</span>
                </div>
                <span className="font-mono text-slate-400">{allRows.length}</span>
              </button>
            </div>
          )}
        </div>
      </div>

      {/* 2. Global Clickable Indicators Grid */}
      <div className="grid grid-cols-2 md:grid-cols-4 lg:grid-cols-7 gap-3">
        <div
          onClick={() => {
            setActiveQuickFilter(null);
            setFilterStatus('all');
          }}
          className={`bg-white border rounded-xl p-3 cursor-pointer transition-all shadow-2xs ${
            activeQuickFilter === null && filterStatus === 'all'
              ? 'border-blue-600 ring-1 ring-blue-500'
              : 'border-slate-200 hover:border-slate-300'
          }`}
        >
          <span className="text-[10px] uppercase font-bold text-slate-400 block">Dossiers suivis</span>
          <span className="text-xl font-bold font-mono text-slate-900 mt-0.5 block">{totalDossiers}</span>
          <span className="text-[10px] text-slate-400">Total portefeuille</span>
        </div>

        <div
          onClick={() => {
            setActiveQuickFilter('conforme_global');
          }}
          className={`bg-white border rounded-xl p-3 cursor-pointer transition-all shadow-2xs ${
            activeQuickFilter === 'conforme_global'
              ? 'border-emerald-600 ring-1 ring-emerald-500'
              : 'border-slate-200 hover:border-slate-300'
          }`}
        >
          <span className="text-[10px] uppercase font-bold text-emerald-600 block">Conformes</span>
          <span className="text-xl font-bold font-mono text-emerald-700 mt-0.5 block">{dossiersConformes}</span>
          <span className="text-[10px] text-emerald-600/80">100% complets</span>
        </div>

        <div
          onClick={() => {
            setActiveQuickFilter('a_completer');
          }}
          className={`bg-white border rounded-xl p-3 cursor-pointer transition-all shadow-2xs ${
            activeQuickFilter === 'a_completer'
              ? 'border-red-600 ring-1 ring-red-500'
              : 'border-slate-200 hover:border-slate-300'
          }`}
        >
          <span className="text-[10px] uppercase font-bold text-red-600 block">À compléter</span>
          <span className="text-xl font-bold font-mono text-red-700 mt-0.5 block">{dossiersACompleter}</span>
          <span className="text-[10px] text-red-600/80">Pièces manquantes</span>
        </div>

        <div
          onClick={() => {
            setActiveQuickFilter('lm_non_signee');
          }}
          className={`bg-white border rounded-xl p-3 cursor-pointer transition-all shadow-2xs ${
            activeQuickFilter === 'lm_non_signee'
              ? 'border-orange-600 ring-1 ring-orange-500'
              : 'border-slate-200 hover:border-slate-300'
          }`}
        >
          <span className="text-[10px] uppercase font-bold text-orange-600 block">LM non signées</span>
          <span className="text-xl font-bold font-mono text-orange-700 mt-0.5 block">{totalLmNonSignees}</span>
          <span className="text-[10px] text-orange-600/80">En attente signature</span>
        </div>

        <div
          onClick={() => {
            setActiveQuickFilter('mandats_manquants');
          }}
          className={`bg-white border rounded-xl p-3 cursor-pointer transition-all shadow-2xs ${
            activeQuickFilter === 'mandats_manquants'
              ? 'border-purple-600 ring-1 ring-purple-500'
              : 'border-slate-200 hover:border-slate-300'
          }`}
        >
          <span className="text-[10px] uppercase font-bold text-purple-600 block">Mandats à régulariser</span>
          <span className="text-xl font-bold font-mono text-purple-700 mt-0.5 block">{totalMandatsManquants}</span>
          <span className="text-[10px] text-purple-600/80">SEPA, TDFC, INPI</span>
        </div>

        <div
          onClick={() => {
            setActiveQuickFilter('cni_expiree');
          }}
          className={`bg-white border rounded-xl p-3 cursor-pointer transition-all shadow-2xs ${
            activeQuickFilter === 'cni_expiree'
              ? 'border-amber-600 ring-1 ring-amber-500'
              : 'border-slate-200 hover:border-slate-300'
          }`}
        >
          <span className="text-[10px] uppercase font-bold text-amber-600 block">CNI expirées</span>
          <span className="text-xl font-bold font-mono text-amber-700 mt-0.5 block">{totalCniExpirees}</span>
          <span className="text-[10px] text-amber-600/80">À renouveler</span>
        </div>

        <div
          onClick={() => {
            setActiveQuickFilter(null);
            setFilterStatus('expire_bientot');
          }}
          className={`bg-white border rounded-xl p-3 cursor-pointer transition-all shadow-2xs ${
            filterStatus === 'expire_bientot'
              ? 'border-yellow-600 ring-1 ring-yellow-500'
              : 'border-slate-200 hover:border-slate-300'
          }`}
        >
          <span className="text-[10px] uppercase font-bold text-yellow-700 block">Expire ≤ 30j</span>
          <span className="text-xl font-bold font-mono text-yellow-800 mt-0.5 block">
            {allRows.filter((r) => r.doc.status === 'expire_bientot').length}
          </span>
          <span className="text-[10px] text-yellow-700/80">Alertes anticipées</span>
        </div>
      </div>

      {/* 3. Multicriteria Filter Bar */}
      <div className="bg-white border border-slate-200 rounded-xl p-4 shadow-2xs flex flex-wrap items-center justify-between gap-3 text-xs">
        <div className="relative w-full sm:w-72">
          <Search className="w-4 h-4 text-slate-400 absolute left-3 top-2.5" />
          <input
            type="text"
            value={searchTerm}
            onChange={(e) => setSearchTerm(e.target.value)}
            placeholder="Rechercher client, SIREN, document..."
            className="w-full pl-9 pr-3 py-2 border border-slate-200 rounded-lg bg-white text-slate-900 focus:outline-none focus:ring-1 focus:ring-blue-600"
          />
        </div>

        <div className="flex flex-wrap items-center gap-2">
          <select
            value={filterStatus}
            onChange={(e) => {
              setFilterStatus(e.target.value);
              setActiveQuickFilter(null);
            }}
            className="px-2.5 py-1.5 border border-slate-200 rounded-lg bg-white text-slate-800"
          >
            <option value="all">Tous les statuts de doc</option>
            <option value="manquant">Documents manquants</option>
            <option value="non_signe">Documents non signés</option>
            <option value="expire">Documents expirés</option>
            <option value="expire_bientot">Expire prochainement (≤ 30j)</option>
            <option value="conforme">Documents conformes</option>
          </select>

          <select
            value={filterDocType}
            onChange={(e) => setFilterDocType(e.target.value)}
            className="px-2.5 py-1.5 border border-slate-200 rounded-lg bg-white text-slate-800"
          >
            <option value="all">Tous les types de pièces</option>
            <option value="doc_cni">Carte d'identité (CNI)</option>
            <option value="doc_lm">Lettre de mission</option>
            <option value="doc_mandat_sepa">Mandat SEPA</option>
            <option value="doc_mandat_inpi">Mandat INPI</option>
            <option value="doc_kbis">Extrait Kbis</option>
            <option value="doc_rib">RIB Société</option>
            <option value="doc_contrats_salaries">Contrats salariés</option>
          </select>

          <select
            value={filterCollab}
            onChange={(e) => setFilterCollab(e.target.value)}
            className="px-2.5 py-1.5 border border-slate-200 rounded-lg bg-white text-slate-800"
          >
            <option value="all">Tous les collaborateurs</option>
            {collabs.map((c) => (
              <option key={c} value={c}>{c}</option>
            ))}
          </select>

          <select
            value={filterEcheance}
            onChange={(e) => setFilterEcheance(e.target.value)}
            className="px-2.5 py-1.5 border border-slate-200 rounded-lg bg-white text-slate-800"
          >
            <option value="all">Toutes les échéances</option>
            <option value="expire">Déjà expiré</option>
            <option value="30">Expire dans ≤ 30 jours</option>
            <option value="60">Expire dans ≤ 60 jours</option>
            <option value="90">Expire dans ≤ 90 jours</option>
          </select>

          {(filterStatus !== 'all' || filterDocType !== 'all' || filterCollab !== 'all' || filterEcheance !== 'all' || activeQuickFilter !== null || searchTerm !== '') && (
            <button
              onClick={() => {
                setFilterStatus('all');
                setFilterDocType('all');
                setFilterCollab('all');
                setFilterEcheance('all');
                setActiveQuickFilter(null);
                setSearchTerm('');
              }}
              className="p-1.5 text-slate-400 hover:text-slate-600 hover:bg-slate-100 rounded"
              title="Réinitialiser tous les filtres"
            >
              <RotateCcw className="w-4 h-4" />
            </button>
          )}
        </div>
      </div>

      {/* 4. Niveau 1 : liste des dossiers — Niveau 2 : documents du dossier ouvert */}
      {openDossier ? (
        <div className="space-y-3">
          <div className="flex flex-wrap items-center justify-between gap-3 bg-white border border-slate-200 rounded-xl p-4">
            <div className="flex items-center gap-3">
              <button
                onClick={() => setOpenDossierId(null)}
                className="px-3 py-2 text-xs font-bold bg-slate-100 hover:bg-slate-200 rounded-lg flex items-center gap-1"
              >
                <ChevronRight className="w-3.5 h-3.5 rotate-180" /> Retour à la liste des dossiers
              </button>
              <div>
                <div className="font-bold text-slate-900 text-sm">
                  {openDossier.forme} {openDossier.raisonSociale}
                </div>
                <div className="text-[11px] text-slate-500">
                  Dossier {openDossier.numClient ? `N° ${openDossier.numClient}` : 'prospect (sans numéro)'} · SIREN {openDossier.siren || '—'} · {openDossier.collaborateur || '—'}
                </div>
                <ContactBar client={openDossier} onEmail={() => setComposerClient(openDossier)} className="mt-1" />
              </div>
            </div>
            <div className="flex flex-wrap gap-2">
              <button
                onClick={() => setEmailModalClient(openDossier)}
                className="inline-flex items-center gap-1 px-3 py-2 bg-indigo-50 hover:bg-indigo-100 text-indigo-700 rounded-lg font-semibold text-xs border border-indigo-200"
              >
                <Mail className="w-3.5 h-3.5" /> Relancer le client par e-mail
              </button>
              <button
                onClick={() => onOpenComplianceTab(openDossier)}
                className="inline-flex items-center gap-1 px-3 py-2 bg-[#0b192c] text-white rounded-lg font-semibold text-xs"
              >
                Mettre à jour les documents <ExternalLink className="w-3.5 h-3.5" />
              </button>
            </div>
          </div>
          {onUpdateProspect && <DepotsComptesPanel client={openDossier} auteur={auteur} onSave={onUpdateProspect} />}
          <div className="bg-white border border-slate-200 rounded-xl overflow-hidden shadow-2xs">
            <div className="overflow-x-auto">
          <table className="w-full text-left text-xs">
            <thead className="bg-[#f9fafc] border-b border-slate-200 text-slate-600 font-semibold text-[11px]">
              <tr>
                <th className="py-3 px-4">Document</th>
                <th className="py-3 px-4">Catégorie</th>
                <th className="py-3 px-4">Reçu le</th>
                <th className="py-3 px-4 text-center">Reçu</th>
                <th className="py-3 px-4 text-center">Signé</th>
                <th className="py-3 px-4">Échéance</th>
                <th className="py-3 px-4">Statut document</th>
                <th className="py-3 px-4">Action à réaliser</th>
                <th className="py-3 px-4 text-right">Ouvrir</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-100">
              {dossierRows.length === 0 ? (
                <tr>
                  <td colSpan={9} className="text-center py-12 text-slate-400">
                    Aucun document ne correspond aux filtres sélectionnés.
                  </td>
                </tr>
              ) : (
                dossierRows.map(({ client, doc, summary }, idx) => {
                  const days = getDaysRemaining(doc.dateExpiration);

                  return (
                    <tr
                      key={`${client.id}-${doc.id}-${idx}`}
                      onClick={() => onOpenComplianceTab(client)}
                      className="hover:bg-slate-50/80 cursor-pointer transition-colors"
                    >
                      <td className="py-3 px-4 font-medium text-slate-800">
                        {doc.name}
                        {doc.notes && <div className="text-[10px] text-slate-500 font-normal">{doc.notes}</div>}
                      </td>
                      <td className="py-3 px-4 text-slate-600">{doc.categoryLabel || '—'}</td>
                      <td className="py-3 px-4 font-mono text-slate-600">{doc.dateReception || '—'}</td>

                      <td className="py-3 px-4 text-center">
                        <span
                          className={`w-5 h-5 rounded-full inline-flex items-center justify-center text-[10px] font-bold ${
                            doc.received ? 'bg-emerald-100 text-emerald-800' : 'bg-red-100 text-red-700'
                          }`}
                        >
                          {doc.received ? '✓' : '✗'}
                        </span>
                      </td>

                      <td className="py-3 px-4 text-center">
                        {doc.signatureRequired ? (
                          <span
                            className={`w-5 h-5 rounded-full inline-flex items-center justify-center text-[10px] font-bold ${
                              doc.signed ? 'bg-indigo-100 text-indigo-800' : 'bg-orange-100 text-orange-700'
                            }`}
                          >
                            {doc.signed ? '✓' : '✗'}
                          </span>
                        ) : (
                          <span className="text-slate-300">—</span>
                        )}
                      </td>

                      <td className="py-3 px-4 font-mono text-slate-600">
                        {doc.dateExpiration ? (
                          <span>
                            {doc.dateExpiration}
                            {days !== null && (
                              <span
                                className={`text-[10px] ml-1 font-sans font-semibold px-1 py-0.2 rounded ${
                                  days <= 0
                                    ? 'bg-red-100 text-red-800'
                                    : days <= 30
                                    ? 'bg-yellow-100 text-yellow-800'
                                    : 'text-slate-400'
                                }`}
                              >
                                {days <= 0 ? 'Expiré' : `${days}j`}
                              </span>
                            )}
                          </span>
                        ) : (
                          <span className="text-slate-400 text-[11px]">—</span>
                        )}
                      </td>

                      <td className="py-3 px-4">
                        {doc.status === 'conforme' && (
                          <span className="text-[11px] font-semibold text-emerald-700 bg-emerald-50 px-2 py-0.5 rounded border border-emerald-200">
                            Conforme
                          </span>
                        )}
                        {doc.status === 'manquant' && (
                          <span className="text-[11px] font-semibold text-red-700 bg-red-50 px-2 py-0.5 rounded border border-red-200">
                            Manquant
                          </span>
                        )}
                        {doc.status === 'non_signe' && (
                          <span className="text-[11px] font-semibold text-orange-700 bg-orange-50 px-2 py-0.5 rounded border border-orange-200">
                            Non signé
                          </span>
                        )}
                        {doc.status === 'expire' && (
                          <span className="text-[11px] font-semibold text-red-800 bg-red-100 px-2 py-0.5 rounded border border-red-300">
                            Expiré
                          </span>
                        )}
                        {doc.status === 'expire_bientot' && (
                          <span className="text-[11px] font-semibold text-amber-800 bg-amber-50 px-2 py-0.5 rounded border border-amber-300">
                            Expire bientôt
                          </span>
                        )}
                      </td>

                      <td className="py-3 px-4 text-slate-600 font-medium">
                        {(doc.status === 'manquant' || doc.status === 'expire') ? (
                          <button
                            onClick={(e) => {
                              e.stopPropagation();
                              setEmailModalClient(client);
                            }}
                            className="inline-flex items-center gap-1 px-2.5 py-1 bg-indigo-50 hover:bg-indigo-100 text-indigo-700 rounded-md font-semibold text-[11px] transition-colors border border-indigo-200"
                            title="Générer l'e-mail de relance ciblé pour ce client"
                          >
                            <Mail className="w-3 h-3 text-indigo-600" />
                            <span>Relancer par e-mail</span>
                          </button>
                        ) : doc.status === 'non_signe' ? (
                          <span className="text-orange-700">Faire signer (Yousign/PL)</span>
                        ) : doc.status === 'expire_bientot' ? (
                          <span className="text-amber-700">Alerter le dirigeant</span>
                        ) : (
                          <span className="text-emerald-700 font-semibold">✓ Vérifié</span>
                        )}
                      </td>

                      <td className="py-3 px-4 text-right">
                        <button
                          onClick={(e) => {
                            e.stopPropagation();
                            onOpenComplianceTab(client);
                          }}
                          className="p-1 rounded text-slate-400 hover:text-blue-600 hover:bg-slate-100"
                        >
                          <ChevronRight className="w-4 h-4" />
                        </button>
                      </td>
                    </tr>
                  );
                })
              )}
            </tbody>
          </table>
            </div>
          </div>
        </div>
      ) : (
        <div className="bg-white border border-slate-200 rounded-xl overflow-hidden shadow-2xs">
          <div className="overflow-x-auto">
            <table className="w-full text-left text-xs">
              <thead className="bg-[#f9fafc] border-b border-slate-200 text-slate-600 font-semibold text-[11px]">
                <tr>
                  <th className="py-3 px-4">Client / Prospect</th>
                  <th className="py-3 px-4">Dossier</th>
                  <th className="py-3 px-4">Collaborateur</th>
                  <th className="py-3 px-4 text-center">Documents</th>
                  <th className="py-3 px-4 text-center">Manquants / anomalies</th>
                  <th className="py-3 px-4 text-center">Expirés</th>
                  <th className="py-3 px-4">Progression du contrôle</th>
                  <th className="py-3 px-4">
                    Dépôt des comptes{' '}
                    <button onClick={refreshAllDepots} disabled={!!depotsLoading} className="ml-1 text-blue-700 underline font-normal">
                      {depotsLoading ? `actualisation ${depotsLoading}…` : 'actualiser'}
                    </button>
                  </th>
                  <th className="py-3 px-4">AG ordinaire (dernier exercice)</th>
                  <th className="py-3 px-4 text-right"></th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100">
                {dossiers.length === 0 ? (
                  <tr>
                    <td colSpan={10} className="text-center py-12 text-slate-400">
                      Aucun dossier ne correspond aux filtres sélectionnés.
                    </td>
                  </tr>
                ) : (
                  dossiers.map((d) => (
                    <tr key={d.client.id} onClick={() => setOpenDossierId(d.client.id)} className="hover:bg-slate-50/80 cursor-pointer">
                      <td className="py-3 px-4 font-semibold text-slate-900">
                        {d.client.urgent && <span className="mr-1 text-[10px] font-black text-white bg-red-600 px-1.5 py-0.5 rounded">URGENT</span>}
                        {d.client.forme} {d.client.raisonSociale || d.client.repNom || 'Sans nom'}
                        {(d.client.repTel || d.client.repMail) && (
                          <span className="ml-2 inline-flex gap-1 align-middle" onClick={(e) => e.stopPropagation()}>
                            <ContactLinks phone={d.client.repTel} email={d.client.repMail} size="xs" />
                          </span>
                        )}
                      </td>
                      <td className="py-3 px-4 font-mono text-slate-600">{d.client.numClient ? `N° ${d.client.numClient}` : 'Prospect'}</td>
                      <td className="py-3 px-4 text-slate-700">{d.client.collaborateur || '—'}</td>
                      <td className="py-3 px-4 text-center font-mono">{d.total}</td>
                      <td className="py-3 px-4 text-center">
                        <span className={`font-bold ${d.anomalies ? 'text-red-700' : 'text-slate-400'}`}>{d.anomalies}</span>
                      </td>
                      <td className="py-3 px-4 text-center">
                        <span className={`font-bold ${d.expired ? 'text-red-800' : 'text-slate-400'}`}>{d.expired}</span>
                        {d.soon > 0 && <span className="ml-1 text-[10px] text-amber-700">(+{d.soon} bientôt)</span>}
                      </td>
                      <td className="py-3 px-4">
                        <div className="flex items-center gap-2">
                          <div className="w-28 h-2 bg-slate-100 rounded-full overflow-hidden">
                            <div className="h-full bg-emerald-500" style={{ width: `${d.total ? Math.round((d.ok / d.total) * 100) : 0}%` }} />
                          </div>
                          <span className="text-[11px] text-slate-600 font-mono">
                            {d.ok}/{d.total}
                          </span>
                        </div>
                      </td>
                      <td className="py-3 px-4">
                        {(() => {
                          if (d.client.statut !== 'ACTIF') return <span className="text-slate-300">—</span>;
                          const dep = depots[d.client.id];
                          if (!dep) return <span className="text-slate-400">Non vérifié</span>;
                          return (
                            <span className={`px-1.5 py-0.5 rounded font-semibold ${situationCouleur(dep.situation)}`} title={`${dep.controle} — vérifié le ${new Date(dep.verifieLe).toLocaleDateString('fr-FR')}`}>
                              {dep.situation}
                              {dep.nbManquants ? ` (${dep.nbManquants})` : ''}
                            </span>
                          );
                        })()}
                      </td>
                      <td className="py-3 px-4" onClick={(e) => e.stopPropagation()}>
                        {(() => {
                          if (d.client.statut !== 'ACTIF' || formeNonConcernee(d.client.forme)) return <span className="text-slate-300">—</span>;
                          const ex = dernierExerciceClos(d.client);
                          if (!ex) return <span className="text-slate-400">Clôture inconnue</span>;
                          const etat = agoEtat(d.client, ex);
                          return (
                            <label className={`flex items-center gap-1.5 ${etat.etat === 'retard' ? 'text-red-700 font-semibold' : etat.etat === 'tenue' ? 'text-emerald-700' : 'text-slate-600'}`} title={etat.label}>
                              <input type="checkbox" disabled={!onUpdateProspect} checked={etat.etat === 'tenue'} onChange={(e) => toggleAgo(d.client, ex, e.target.checked)} />
                              {frDate(ex)} — {etat.etat === 'tenue' ? 'tenue' : etat.etat === 'retard' ? 'en retard' : 'à tenir'}
                            </label>
                          );
                        })()}
                      </td>
                      <td className="py-3 px-4 text-right">
                        <span className="inline-flex items-center gap-1 text-blue-700 font-semibold">
                          Contrôler <ChevronRight className="w-4 h-4" />
                        </span>
                      </td>
                    </tr>
                  ))
                )}
              </tbody>
            </table>
          </div>
        </div>
      )}

      {composerClient && (
        <EmailComposerModal
          client={composerClient}
          currentUser={currentUser}
          onClose={() => setComposerClient(null)}
          onSent={(msg) => onUpdateProspect?.({ ...composerClient, historique: [...(composerClient.historique || []), { at: new Date().toLocaleString('fr-FR'), msg }] })}
        />
      )}

      {/* Modal MissingDocsEmailModal */}
      {emailModalClient && (
        <MissingDocsEmailModal
          client={emailModalClient}
          documents={clientsDocuments[emailModalClient.id] || []}
          currentUser={currentUser}
          onClose={() => setEmailModalClient(null)}
        />
      )}
    </div>
  );
};
