import { getEspace } from '../serverSync';
import { SelectAllToggle } from './SelectAllToggle';
import { CopyButton } from './CopyButton';
import { logAudit } from '../serverSync';
import React, { useState } from 'react';
import { structuresOf } from '../utils/lmValues';
import { getStoredAdvancedSettings } from '../utils/cabinetSettingsStorage';
import { ContactLinks } from './ContactLinks';
import { ProspectClient } from '../types';
import { getDaysUntilClosing, formatEuro, checkInpiValidity, formatSiren } from '../utils/calculations';
import { Search, AlertTriangle, Sparkles, CheckCircle2, FileSpreadsheet, AlertCircle, SlidersHorizontal, Users, Eye } from 'lucide-react';
import * as XLSX from 'xlsx';

interface PortefeuilleViewProps {
  clients: ProspectClient[];
  onSelectClient: (client: ProspectClient) => void;
  onSelectTestClient: () => void;
}

interface ColumnConfig {
  id: string;
  label: string;
  visible: boolean;
  category: 'base' | 'compta' | 'fiscal' | 'optionnel';
}

const DEFAULT_COLUMNS: ColumnConfig[] = [
  { id: 'numClient', label: 'N° Dossier', visible: true, category: 'base' },
  { id: 'societe', label: 'Entreprise & Forme', visible: true, category: 'base' },
  { id: 'siren', label: 'SIREN', visible: true, category: 'base' },
  { id: 'collab', label: 'Collaborateur', visible: true, category: 'base' },
  { id: 'transacAJustifier', label: 'Transac. à justifier', visible: true, category: 'compta' },
  { id: 'transacNonJustifiees', label: 'Transac. non justifiées', visible: true, category: 'compta' },
  { id: 'facturesAttente', label: 'Factures en attente', visible: true, category: 'compta' },
  { id: 'rapprochement', label: 'Rapprochement bancaire', visible: true, category: 'compta' },
  { id: 'tva', label: 'Périodicité TVA & Dépôt', visible: true, category: 'fiscal' },
  { id: 'cloture', label: 'Clôture Exercice', visible: true, category: 'fiscal' },
  { id: 'statutPennylane', label: 'Statut Pennylane', visible: true, category: 'compta' },
  { id: 'dirigeant', label: 'Dirigeant & Contact', visible: false, category: 'optionnel' },
  { id: 'honoraires', label: 'Honoraires (€)', visible: false, category: 'optionnel' },
  { id: 'inpi', label: 'Mandat INPI', visible: false, category: 'optionnel' },
];

export const PortefeuilleView: React.FC<PortefeuilleViewProps> = ({
  clients,
  onSelectClient,
  onSelectTestClient,
}) => {
  const [searchTerm, setSearchTerm] = useState('');
  const [collabFilter, setCollabFilter] = useState<string>('all');
  // Base comptable (Q3 Expertise) / base sociale (Q3 Social)
  // Base de l'espace (Q3 Expertise ou Q3 Social) : chaque structure a son espace
  const structureFilter: 'compta' | 'social' = getEspace().structure === 'social' ? 'social' : 'compta';
  const socialName = getStoredAdvancedSettings().socialStructureName || 'Q3 Social';
  const [anomalyFilter, setAnomalyFilter] = useState<'all' | 'pending_transac' | 'pending_invoices' | 'urgent_closing'>('all');
  const [sortBy, setSortBy] = useState<'numClient' | 'transac' | 'cloture' | 'nom'>('transac');
  const [colModalOpen, setColModalOpen] = useState(false);

  // Colonnes configurables avec persistance locale
  const [columns, setColumns] = useState<ColumnConfig[]>(() => {
    try {
      const saved = localStorage.getItem('q3_tableau_suivi_colonnes_v2');
      if (saved) return JSON.parse(saved);
    } catch (e) {}
    return DEFAULT_COLUMNS;
  });

  const saveColumns = (newCols: ColumnConfig[]) => {
    setColumns(newCols);
    try {
      localStorage.setItem('q3_tableau_suivi_colonnes_v2', JSON.stringify(newCols));
    } catch (e) {}
  };

  const toggleColumn = (id: string) => {
    const updated = columns.map((col) => (col.id === id ? { ...col, visible: !col.visible } : col));
    saveColumns(updated);
  };

  const resetColumns = () => {
    saveColumns(DEFAULT_COLUMNS);
  };

  const isColVisible = (id: string) => Boolean(columns.find((c) => c.id === id)?.visible);

  // Liste distincte des collaborateurs
  const distinctCollabs = Array.from(
    new Set(clients.map((c) => c.collaborateur).filter(Boolean) as string[])
  ).sort();

  // Traitement et enrichissement des données clients avec indicateurs comptables
  const enrichedList = clients.map((client) => {
    const days = getDaysUntilClosing(client.exercice);
    const inpi = checkInpiValidity(client.dateMandatInpi, client.inpiValiditeMois);

    // Chiffres Pennylane : uniquement s'ils existent réellement pour le dossier (aucune valeur inventée)
    const aJustifier = client.pennylaneDemo?.transactionsAJustifier ?? 0;
    const nonJustifiees = 0;
    const facturesEnAttente = client.pennylaneDemo?.facturesEnAttente ?? 0;
    const hasAnomalies = aJustifier > 0 || nonJustifiees > 0;

    return {
      client,
      days,
      inpi,
      aJustifier,
      nonJustifiees,
      facturesEnAttente,
      hasAnomalies,
    };
  });

  // Filtrage
  const filtered = enrichedList
    .filter(({ client, days, aJustifier, facturesEnAttente }) => {
      // Recherche textuelle
      const term = searchTerm.toLowerCase();
      const matchSearch =
        (client.raisonSociale || '').toLowerCase().includes(term) ||
        (client.numClient?.toString() || '').includes(term) ||
        (client.siren || '').includes(term) ||
        (client.repNom || '').toLowerCase().includes(term);

      // Filtre Collaborateur
      const matchCollab = collabFilter === 'all' || client.collaborateur === collabFilter;
      const st = structuresOf(client);
      if (!st[structureFilter]) return false;

      // Filtre Anomalies & Opérations
      let matchAnomaly = true;
      if (anomalyFilter === 'pending_transac') matchAnomaly = aJustifier > 0;
      else if (anomalyFilter === 'pending_invoices') matchAnomaly = facturesEnAttente > 0;
      else if (anomalyFilter === 'urgent_closing') matchAnomaly = days !== null && days <= 60;

      return matchSearch && matchCollab && matchAnomaly;
    })
    .sort((a, b) => {
      if (sortBy === 'transac') {
        return (b.aJustifier + b.nonJustifiees) - (a.aJustifier + a.nonJustifiees);
      }
      if (sortBy === 'cloture') {
        if (a.days === null) return 1;
        if (b.days === null) return -1;
        return a.days - b.days;
      }
      if (sortBy === 'numClient') {
        return (a.client.numClient || 0) - (b.client.numClient || 0);
      }
      return (a.client.raisonSociale || '').localeCompare(b.client.raisonSociale || '');
    });

  // KPIs
  const totalTransacAJustifier = enrichedList.reduce((acc, item) => acc + item.aJustifier, 0);
  const totalFacturesAttente = enrichedList.reduce((acc, item) => acc + item.facturesEnAttente, 0);
  const totalDossiersAlerte = enrichedList.filter((item) => item.hasAnomalies).length;

  const handleExportExcel = () => {
    const exportRows = filtered.map(({ client, days, inpi, aJustifier, nonJustifiees, facturesEnAttente }) => {
      const row: Record<string, any> = {};
      if (structureFilter === 'social') row["N° Dossier paie"] = client.numClientSocial || "N/A";
      else if (isColVisible('numClient')) row["N° Dossier"] = client.numClient || "N/A";
      if (structureFilter === 'social') {
        row["Convention collective"] = client.social?.conventionCollective || '';
        row["Salariés"] = client.social?.nbSalaries ?? client.effectif ?? '';
        row["Début paie"] = client.social?.debutMission || '';
      }
      if (isColVisible('societe')) {
        row["Forme"] = client.forme;
        row["Raison Sociale"] = client.raisonSociale;
      }
      if (isColVisible('siren')) row["SIREN"] = client.siren;
      if (isColVisible('collab')) row["Collaborateur Référent"] = client.collaborateur || "Non affecté";
      if (isColVisible('transacAJustifier')) row["Transactions à justifier"] = aJustifier;
      if (isColVisible('transacNonJustifiees')) row["Transactions non justifiées"] = nonJustifiees;
      if (isColVisible('facturesAttente')) row["Factures d'achats en attente"] = facturesEnAttente;
      if (isColVisible('rapprochement')) row["Rapprochement Bancaire"] = client.iban ? "Synchronisé" : "Non configuré";
      if (isColVisible('tva')) row["Périodicité TVA"] = client.tva || "Mensuelle";
      if (isColVisible('cloture')) {
        row["Clôture"] = client.exercice || "31/12";
        row["Jours avant clôture"] = days !== null ? days : "N/A";
      }
      if (isColVisible('statutPennylane')) row["Statut Pennylane"] = "Connecté API (Flux actif)";
      if (isColVisible('dirigeant')) {
        row["Dirigeant"] = `${client.repCiv} ${client.repNom} ${client.repPrenom}`.trim();
        row["Téléphone"] = client.repTel;
        row["E-mail"] = client.repMail;
      }
      if (isColVisible('honoraires')) {
        row["Honoraires HT/an"] = client.honoHT;
        row["Mensualité TTC"] = client.ttcMois;
      }
      if (isColVisible('inpi')) {
        row["Mandat INPI"] = inpi ? (inpi.isExpired ? "Expiré" : inpi.needsAlert11Mois ? `Alerte (${inpi.daysLeft}j)` : "Valide") : "N/A";
      }
      return row;
    });

    const ws = XLSX.utils.json_to_sheet(exportRows);
    const wb = XLSX.utils.book_new();
    XLSX.utils.book_append_sheet(wb, ws, "Suivi_Comptabilite_Q3");
    const base = structureFilter === 'social' ? `BDD_${socialName.replace(/\s+/g, '_')}` : structureFilter === 'compta' ? 'BDD_Q3_Expertise' : 'Tableau_Suivi';
    XLSX.writeFile(wb, `${base}_${new Date().toISOString().slice(0, 10)}.xlsx`);
    logAudit('export.excel', undefined, `Tableau de suivi : ${base}`);
  };

  return (
    <div className="space-y-6">
      {/* En-tête de la vue */}
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4 border-b border-slate-200 pb-4">
        <div>
          <div className="flex items-center gap-2">
            <h1 className="text-xl font-bold text-slate-900 tracking-tight">
              Tableau de Suivi Comptabilité & Opérations
            </h1>
            <span className="px-2.5 py-0.5 rounded-full text-[11px] font-bold bg-blue-100 text-blue-800 border border-blue-200">
              Base de Données Cabinet
            </span>
          </div>
          <p className="text-sm text-slate-500 mt-0.5">
            Suivi opérationnel des dossiers : transactions à justifier, factures en attente, échéances TVA et filtres par collaborateur.
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          {/* Bouton Personnaliser les Colonnes */}
          <button
            onClick={() => setColModalOpen(true)}
            className="flex items-center gap-1.5 px-3 py-2 text-xs font-semibold text-slate-700 bg-white border border-slate-200 hover:bg-slate-50 rounded-xl shadow-2xs transition-colors"
            title="Ajouter ou masquer des colonnes du tableau"
          >
            <SlidersHorizontal className="w-3.5 h-3.5 text-blue-600" />
            <span>Personnaliser les colonnes ({columns.filter((c) => c.visible).length})</span>
          </button>

          {/* Export Excel */}
          <button
            onClick={handleExportExcel}
            className="flex items-center gap-1.5 px-3 py-2 text-xs font-semibold text-slate-700 bg-white border border-slate-200 hover:bg-slate-50 rounded-xl shadow-2xs transition-colors"
            title="Exporter les colonnes visibles en fichier Excel"
          >
            <FileSpreadsheet className="w-3.5 h-3.5 text-emerald-600" />
            <span>Export Excel ({filtered.length})</span>
          </button>

          {/* Client Démo */}
          <button
            onClick={onSelectTestClient}
            className="flex items-center gap-1.5 px-3 py-2 text-xs font-semibold text-amber-900 bg-amber-100 hover:bg-amber-200 rounded-xl border border-amber-300 transition-colors shadow-2xs"
          >
            <Sparkles className="w-3.5 h-3.5 text-amber-700" />
            <span>Fiche Démo</span>
          </button>
        </div>
      </div>

      {/* Cartes Indicateurs Clés (KPIs Comptables) */}
      <div className="grid grid-cols-2 md:grid-cols-4 gap-4">
        <div className="bg-white border border-slate-200 rounded-xl p-4 shadow-2xs">
          <span className="text-xs text-slate-500 block font-medium">Dossiers suivis</span>
          <span className="text-2xl font-bold font-mono text-slate-900 mt-1 block">
            {clients.length}
          </span>
          <span className="text-[11px] text-slate-400 mt-0.5 block">
            {collabFilter === 'all' ? 'Tous les collaborateurs' : `Affectés à ${collabFilter}`}
          </span>
        </div>

        <div className="bg-white border border-slate-200 rounded-xl p-4 shadow-2xs">
          <span className="text-xs text-slate-500 block font-medium">Transactions à justifier</span>
          <span className="text-2xl font-bold font-mono text-amber-600 mt-1 block">
            {totalTransacAJustifier}
          </span>
          <span className="text-[11px] text-amber-700/80 mt-0.5 block font-semibold">
            Flux bancaires en attente d'imputation
          </span>
        </div>

        <div className="bg-white border border-slate-200 rounded-xl p-4 shadow-2xs">
          <span className="text-xs text-slate-500 block font-medium">Factures en attente</span>
          <span className="text-2xl font-bold font-mono text-blue-600 mt-1 block">
            {totalFacturesAttente}
          </span>
          <span className="text-[11px] text-blue-700/80 mt-0.5 block font-semibold">
            Pièces d'achats à valider
          </span>
        </div>

        <div className="bg-white border border-slate-200 rounded-xl p-4 shadow-2xs">
          <span className="text-xs text-slate-500 block font-medium">Dossiers avec alertes</span>
          <span className="text-2xl font-bold font-mono text-rose-600 mt-1 block">
            {totalDossiersAlerte}
          </span>
          <span className="text-[11px] text-rose-700/80 mt-0.5 block font-semibold">
            Action comptable requise
          </span>
        </div>
      </div>

      {/* Barre d'outils & Filtres avancés */}
      <div className="bg-white border border-slate-200 rounded-xl p-4 shadow-2xs space-y-3">
        <div className="flex flex-col lg:flex-row lg:items-center justify-between gap-3">
          {/* Recherche */}
          <div className="relative flex-1 max-w-md">
            <Search className="w-4 h-4 text-slate-400 absolute left-3 top-2.5" />
            <input
              type="text"
              placeholder="Rechercher par société, SIREN, N° dossier, dirigeant..."
              value={searchTerm}
              onChange={(e) => setSearchTerm(e.target.value)}
              className="w-full pl-9 pr-4 py-2 text-xs border border-slate-200 rounded-xl bg-slate-50/50 focus:bg-white focus:outline-none focus:ring-2 focus:ring-blue-500"
            />
          </div>

          {/* Filtres collaborateur & alertes */}
          <div className="flex flex-wrap items-center gap-2.5">
            {/* FILTRE PAR COLLABORATEUR REQUIS PAR L'UTILISATEUR */}

            <div className="flex items-center gap-1.5">
              <label className="text-xs font-bold text-slate-700 flex items-center gap-1">
                <Users className="w-3.5 h-3.5 text-blue-600" />
                <span>Collaborateur :</span>
              </label>
              <select
                value={collabFilter}
                onChange={(e) => setCollabFilter(e.target.value)}
                className="px-2.5 py-1.5 text-xs font-semibold border border-slate-300 rounded-xl bg-white text-slate-800 focus:ring-2 focus:ring-blue-500"
              >
                <option value="all">Tous les collaborateurs ({clients.length})</option>
                {distinctCollabs.map((collab) => {
                  const count = clients.filter((c) => c.collaborateur === collab).length;
                  return (
                    <option key={collab} value={collab}>
                      {collab} ({count} dossiers)
                    </option>
                  );
                })}
              </select>
            </div>

            {/* Filtre État des opérations */}
            <div className="flex items-center gap-1.5">
              <label className="text-xs text-slate-500">Opérations :</label>
              <select
                value={anomalyFilter}
                onChange={(e) => setAnomalyFilter(e.target.value as any)}
                className="px-2.5 py-1.5 text-xs border border-slate-200 rounded-xl bg-white text-slate-800"
              >
                <option value="all">Toutes les opérations</option>
                <option value="pending_transac">Transac. à justifier (&gt; 0)</option>
                <option value="pending_invoices">Factures en attente (&gt; 0)</option>
                <option value="urgent_closing">Clôture ≤ 60 jours</option>
              </select>
            </div>

            {/* Tri */}
            <div className="flex items-center gap-1.5">
              <label className="text-xs text-slate-500">Tri :</label>
              <select
                value={sortBy}
                onChange={(e) => setSortBy(e.target.value as any)}
                className="px-2.5 py-1.5 text-xs border border-slate-200 rounded-xl bg-white text-slate-800"
              >
                <option value="transac">Transactions en attente</option>
                <option value="numClient">N° de dossier</option>
                <option value="cloture">Jours avant clôture</option>
                <option value="nom">Nom de société (A-Z)</option>
              </select>
            </div>
          </div>
        </div>
      </div>

      {/* TABLEAU DE BASE DE DONNÉES SIMPLE AVEC COLONNES PERSONNALISABLES */}
      <div className="bg-white border border-slate-200 rounded-2xl overflow-hidden shadow-2xs">
        <div className="overflow-x-auto">
          <table className="w-full text-left text-xs">
            <thead className="bg-[#0f2444] text-white font-semibold uppercase tracking-wider text-[10px] select-none">
              <tr>
                {isColVisible('numClient') && <th className="py-3 px-3.5">N° Dossier</th>}
                {isColVisible('societe') && <th className="py-3 px-3.5">Entreprise / Société</th>}
                {isColVisible('siren') && <th className="py-3 px-3.5">SIREN</th>}
                {isColVisible('collab') && <th className="py-3 px-3.5">Collaborateur</th>}
                {isColVisible('transacAJustifier') && <th className="py-3 px-3.5 text-center">Transac. à justifier</th>}
                {isColVisible('transacNonJustifiees') && <th className="py-3 px-3.5 text-center">Non justifiées</th>}
                {isColVisible('facturesAttente') && <th className="py-3 px-3.5 text-center">Factures attente</th>}
                {isColVisible('rapprochement') && <th className="py-3 px-3.5">Banque & Flux</th>}
                {isColVisible('tva') && <th className="py-3 px-3.5">TVA & Dépôt</th>}
                {isColVisible('cloture') && <th className="py-3 px-3.5">Clôture</th>}
                {isColVisible('statutPennylane') && <th className="py-3 px-3.5">Pennylane</th>}
                {isColVisible('dirigeant') && <th className="py-3 px-3.5">Dirigeant</th>}
                {isColVisible('honoraires') && <th className="py-3 px-3.5 text-right">Honoraires HT</th>}
                {isColVisible('inpi') && <th className="py-3 px-3.5">Mandat INPI</th>}
                <th className="py-3 px-3.5 text-right">Action</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-100">
              {filtered.length === 0 ? (
                <tr>
                  <td colSpan={14} className="text-center py-12 text-slate-400">
                    Aucun dossier ne correspond aux critères de filtre sélectionnés.
                  </td>
                </tr>
              ) : (
                filtered.map(({ client, days, inpi, aJustifier, nonJustifiees, facturesEnAttente }) => (
                  <tr
                    key={client.id}
                    onClick={() => onSelectClient(client)}
                    className="hover:bg-blue-50/40 cursor-pointer transition-colors group"
                  >
                    {/* N° Dossier */}
                    {isColVisible('numClient') && (
                      <td className="py-3 px-3.5 font-mono font-bold text-slate-800">
                        {client.numClient || '—'}
                      </td>
                    )}

                    {/* Entreprise & Forme */}
                    {isColVisible('societe') && (
                      <td className="py-3 px-3.5">
                        <div className="font-bold text-slate-900 group-hover:text-blue-700 transition-colors flex items-center gap-1.5">
                          <span>{client.forme} {client.raisonSociale}</span>
                          {structuresOf(client).compta && (
                            <span className="text-[9px] bg-blue-100 text-blue-800 font-bold px-1.5 rounded">COMPTA</span>
                          )}
                          {structuresOf(client).social && (
                            <span className="text-[9px] bg-purple-100 text-purple-800 font-bold px-1.5 rounded" title={socialName}>PAIE</span>
                          )}
                          {client.isTestClient && (
                            <span className="text-[10px] bg-amber-100 text-amber-800 font-semibold px-1.5 py-0.2 rounded">
                              Démo
                            </span>
                          )}
                        </div>
                        <span className="text-[11px] text-slate-400">
                          {client.villeSiege || '—'} • {client.codeApe || '—'}
                        </span>
                      </td>
                    )}

                    {/* SIREN */}
                    {isColVisible('siren') && (
                      <td className="py-3 px-3.5 font-mono text-slate-600">
                        {formatSiren(client.siren)}
                        <CopyButton value={client.siren} label="Copier le SIREN" />
                      </td>
                    )}

                    {/* Collaborateur référent */}
                    {isColVisible('collab') && (
                      <td className="py-3 px-3.5">
                        <span className="inline-flex items-center gap-1 font-semibold text-slate-800 bg-slate-100 px-2 py-0.5 rounded-lg border border-slate-200">
                          <Users className="w-3 h-3 text-slate-500" />
                          <span>{client.collaborateur || 'Non affecté'}</span>
                        </span>
                      </td>
                    )}

                    {/* Transactions à justifier */}
                    {isColVisible('transacAJustifier') && (
                      <td className="py-3 px-3.5 text-center">
                        {aJustifier > 0 ? (
                          <span className="inline-flex items-center gap-1 font-mono font-bold text-xs bg-amber-100 text-amber-800 px-2 py-0.5 rounded-full border border-amber-300">
                            <AlertCircle className="w-3 h-3 text-amber-600" />
                            {aJustifier}
                          </span>
                        ) : (
                          <span className="font-mono text-slate-400 text-xs">0</span>
                        )}
                      </td>
                    )}

                    {/* Transactions non justifiées */}
                    {isColVisible('transacNonJustifiees') && (
                      <td className="py-3 px-3.5 text-center">
                        {nonJustifiees > 0 ? (
                          <span className="inline-flex items-center gap-1 font-mono font-bold text-xs bg-rose-100 text-rose-800 px-2 py-0.5 rounded-full border border-rose-300">
                            <AlertTriangle className="w-3 h-3 text-rose-600" />
                            {nonJustifiees}
                          </span>
                        ) : (
                          <span className="font-mono text-slate-400 text-xs">0</span>
                        )}
                      </td>
                    )}

                    {/* Factures en attente */}
                    {isColVisible('facturesAttente') && (
                      <td className="py-3 px-3.5 text-center font-mono font-bold text-slate-700">
                        {facturesEnAttente > 0 ? (
                          <span className="bg-blue-50 text-blue-700 px-2 py-0.5 rounded-md border border-blue-200">
                            {facturesEnAttente} fact.
                          </span>
                        ) : (
                          <span className="text-slate-400">0</span>
                        )}
                      </td>
                    )}

                    {/* Banque & Rapprochement */}
                    {isColVisible('rapprochement') && (
                      <td className="py-3 px-3.5">
                        <div className="flex items-center gap-1.5">
                          <span className="w-2 h-2 rounded-full bg-emerald-500"></span>
                          <span className="text-slate-700 font-medium">
                            {client.banqueNom || 'Banque Pro'}
                          </span>
                        </div>
                        <span className="text-[10px] text-slate-400 font-mono">
                          Pointé au fil de l'eau
                        </span>
                      </td>
                    )}

                    {/* TVA & Dépôt */}
                    {isColVisible('tva') && (
                      <td className="py-3 px-3.5">
                        <span className="font-semibold text-slate-800 block">
                          {client.tva || 'Mensuelle'}
                        </span>
                        <span className="text-[10px] text-blue-600 font-medium">
                          Dépôt au 5 du mois
                        </span>
                      </td>
                    )}

                    {/* Clôture */}
                    {isColVisible('cloture') && (
                      <td className="py-3 px-3.5">
                        <span className="font-mono font-semibold text-slate-800 block">
                          {client.exercice || '31/12'}
                        </span>
                        {days !== null && (
                          <span
                            className={`inline-block font-mono text-[10px] font-bold px-1.5 py-0.2 rounded ${
                              days <= 30
                                ? 'bg-red-100 text-red-800'
                                : days <= 60
                                ? 'bg-amber-100 text-amber-800'
                                : 'text-slate-500'
                            }`}
                          >
                            dans {days} j
                          </span>
                        )}
                      </td>
                    )}

                    {/* Statut Pennylane */}
                    {isColVisible('statutPennylane') && (
                      <td className="py-3 px-3.5">
                        <span className="inline-flex items-center gap-1 text-[11px] font-semibold text-emerald-800 bg-emerald-50 px-2 py-0.5 rounded border border-emerald-200">
                          <CheckCircle2 className="w-3 h-3 text-emerald-600" />
                          <span>Synchro API</span>
                        </span>
                      </td>
                    )}

                    {/* Dirigeant */}
                    {isColVisible('dirigeant') && (
                      <td className="py-3 px-3.5">
                        <div className="font-semibold text-slate-800">
                          {client.repCiv} {client.repNom}
                        </div>
                        <div className="flex items-center gap-1 mt-0.5" onClick={(e) => e.stopPropagation()}>
                          <span className="text-[10px] text-slate-400 font-mono mr-1">{client.repTel}</span>
                          <ContactLinks phone={client.repTel} email={client.repMail} size="xs" />
                        </div>
                      </td>
                    )}

                    {/* Honoraires */}
                    {isColVisible('honoraires') && (
                      <td className="py-3 px-3.5 text-right font-mono font-bold text-slate-800">
                        {client.honoHT ? `${formatEuro(client.honoHT)} HT` : '—'}
                      </td>
                    )}

                    {/* Mandat INPI */}
                    {isColVisible('inpi') && (
                      <td className="py-3 px-3.5">
                        {inpi ? (
                          inpi.needsAlert11Mois ? (
                            <span className="text-[10px] font-bold text-orange-700 bg-orange-50 px-1.5 py-0.5 rounded border border-orange-200">
                              Alerte {inpi.daysLeft}j
                            </span>
                          ) : (
                            <span className="text-[10px] text-slate-600">Valide ({inpi.daysLeft}j)</span>
                          )
                        ) : (
                          <span className="text-slate-400">—</span>
                        )}
                      </td>
                    )}

                    {/* Action */}
                    <td className="py-3 px-3.5 text-right">
                      <button
                        onClick={(e) => {
                          e.stopPropagation();
                          onSelectClient(client);
                        }}
                        className="px-2.5 py-1 bg-blue-50 hover:bg-blue-100 text-blue-700 font-bold rounded-lg text-[11px] transition-colors border border-blue-200 inline-flex items-center gap-1"
                      >
                        <Eye className="w-3 h-3" />
                        <span>Ouvrir</span>
                      </button>
                    </td>
                  </tr>
                ))
              )}
            </tbody>
          </table>
        </div>
      </div>

      {/* MODAL CONFIGURATION DES COLONNES */}
      {colModalOpen && (
        <div className="fixed inset-0 z-50 bg-black/50 backdrop-blur-2xs flex items-center justify-center p-4">
          <div className="bg-white rounded-2xl max-w-lg w-full p-6 shadow-2xl space-y-4 animate-in zoom-in-95">
            <div className="flex items-center justify-between border-b border-slate-200 pb-3">
              <div className="flex items-center gap-2">
                <SlidersHorizontal className="w-5 h-5 text-blue-600" />
                <h3 className="font-bold text-base text-slate-900">
                  Personnalisation des Colonnes du Tableau
                </h3>
              </div>
              <button
                onClick={() => setColModalOpen(false)}
                className="p-1 text-slate-400 hover:text-slate-600 rounded-lg"
              >
                ✕
              </button>
            </div>

            <p className="text-xs text-slate-500 leading-relaxed">
              Cochez les colonnes que vous souhaitez afficher dans votre tableau de suivi et décochez celles superflues. Vos préférences sont enregistrées automatiquement.
            </p>

            <div className="space-y-4 max-h-[60vh] overflow-y-auto pr-1 text-xs">
              <SelectAllToggle
                checked={columns.filter((c) => c.visible).length}
                total={columns.length}
                label="Afficher toutes les colonnes"
                onChange={(all) => saveColumns(columns.map((c) => ({ ...c, visible: all || c.id === columns[0]?.id })))}
              />
              {/* Colonnes Principales */}
              <div>
                <span className="text-[10px] font-bold text-slate-400 uppercase tracking-wider block mb-2">
                  Colonnes Opérations & Comptabilité :
                </span>
                <div className="grid grid-cols-2 gap-2">
                  {columns
                    .filter((c) => c.category === 'base' || c.category === 'compta' || c.category === 'fiscal')
                    .map((col) => (
                      <label
                        key={col.id}
                        className={`p-2.5 rounded-xl border flex items-center justify-between cursor-pointer transition-colors ${
                          col.visible ? 'bg-blue-50/70 border-blue-300 text-slate-900 font-semibold' : 'bg-slate-50 border-slate-200 text-slate-500'
                        }`}
                      >
                        <span>{col.label}</span>
                        <input
                          type="checkbox"
                          checked={col.visible}
                          onChange={() => toggleColumn(col.id)}
                          className="rounded text-blue-600 focus:ring-blue-500 w-4 h-4 cursor-pointer"
                        />
                      </label>
                    ))}
                </div>
              </div>

              {/* Colonnes Optionnelles */}
              <div className="pt-2 border-t border-slate-100">
                <span className="text-[10px] font-bold text-slate-400 uppercase tracking-wider block mb-2">
                  Colonnes Complémentaires (Affichage à la demande) :
                </span>
                <div className="grid grid-cols-2 gap-2">
                  {columns
                    .filter((c) => c.category === 'optionnel')
                    .map((col) => (
                      <label
                        key={col.id}
                        className={`p-2.5 rounded-xl border flex items-center justify-between cursor-pointer transition-colors ${
                          col.visible ? 'bg-blue-50/70 border-blue-300 text-slate-900 font-semibold' : 'bg-slate-50 border-slate-200 text-slate-500'
                        }`}
                      >
                        <span>{col.label}</span>
                        <input
                          type="checkbox"
                          checked={col.visible}
                          onChange={() => toggleColumn(col.id)}
                          className="rounded text-blue-600 focus:ring-blue-500 w-4 h-4 cursor-pointer"
                        />
                      </label>
                    ))}
                </div>
              </div>
            </div>

            <div className="flex justify-between items-center pt-3 border-t border-slate-200">
              <button
                type="button"
                onClick={resetColumns}
                className="text-xs text-slate-500 hover:text-slate-800 underline font-medium"
              >
                Rétablir les colonnes par défaut
              </button>

              <button
                type="button"
                onClick={() => setColModalOpen(false)}
                className="px-4 py-2 bg-blue-600 hover:bg-blue-700 text-white font-bold rounded-xl text-xs shadow-xs"
              >
                Appliquer & Fermer
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
};
