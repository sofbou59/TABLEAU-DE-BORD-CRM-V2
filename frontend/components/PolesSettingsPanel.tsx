import React, { useState } from 'react';
import { DEFAULT_POLE_LABELS, POLE_ORDER, getPoleLabel as poleLabel } from '../utils/poles';
import * as XLSX from 'xlsx';
import { MissionItem, MissionPole } from '../types';
import { estExportPennylane, missionsDepuisProduits } from '../utils/pennylaneProduits';
import { formatEuro } from '../utils/calculations';
import { Settings, Users, BookOpen, Plus, Sparkles, Download, Upload, Scale, Lightbulb, Star, FileSpreadsheet } from 'lucide-react';
import { CabinetAdvancedSettings, saveStoredAdvancedSettings } from '../utils/cabinetSettingsStorage';
interface PolesProps {
  missions: MissionItem[];
  onUpdateMissions: (missions: MissionItem[]) => void;
  settings: CabinetAdvancedSettings;
  setSettings: (s: CabinetAdvancedSettings) => void;
  showSaveSuccess: (msg?: string) => void;
}

/** Paramètres › Grille des prestations (4 pôles, tarifs, import / export Excel). */
export const PolesSettingsPanel: React.FC<PolesProps> = ({ missions, onUpdateMissions, setSettings, settings, showSaveSuccess }) => {
  const getPoleLabel = (pole: MissionPole) => poleLabel(pole);
  const [activePoleTab, setActivePoleTab] = useState<MissionPole | 'all'>('all');
  const [importModalOpen, setImportModalOpen] = useState(false);
  const [addMissionModalOpen, setAddMissionModalOpen] = useState(false);
  const [newMissionForm, setNewMissionForm] = useState({
    code: '',
    label: '',
    pole: 'presentation_comptes' as MissionPole,
    priceAnnualHT: 1200,
    description: '',
  });
  const [pasteContent, setPasteContent] = useState('');
  const [importPreview, setImportPreview] = useState<MissionItem[]>([]);
  const [importStatus, setImportStatus] = useState<string | null>(null);
  const [importMode, setImportMode] = useState<'merge' | 'replace'>('merge');

  // Test Outlook Power Automate
  const handlePriceChange = (missionId: string, newPriceHT: number) => {
    const updated = missions.map((m) =>
      m.id === missionId ? { ...m, priceAnnualHT: Math.max(0, newPriceHT || 0) } : m
    );
    onUpdateMissions(updated);
  };

  const handleUpdateMissionField = (missionId: string, field: keyof MissionItem, val: any) => {
    const updated = missions.map((m) =>
      m.id === missionId ? { ...m, [field]: val } : m
    );
    onUpdateMissions(updated);
  };

  const handleDeleteMission = (missionId: string) => {
    const found = missions.find((m) => m.id === missionId);
    const updated = missions.filter((m) => m.id !== missionId);
    onUpdateMissions(updated);
    showSaveSuccess(`Prestation « ${found?.label || missionId} » retirée du catalogue.`);
  };

  const handleAddMissionSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    if (!newMissionForm.label.trim()) return;
    const code = newMissionForm.code.trim() || `MIS_${Date.now().toString().slice(-4)}`;
    const newMission: MissionItem = {
      id: `custom_${Date.now()}`,
      code: code.toUpperCase(),
      label: newMissionForm.label.trim(),
      category: (newMissionForm.pole === 'presentation_comptes' ? 'comptable' : newMissionForm.pole) as any,
      pole: newMissionForm.pole,
      priceAnnualHT: Math.max(0, newMissionForm.priceAnnualHT || 0),
      isFavorite: false,
      included: true,
      description: newMissionForm.description.trim() || 'Prestation du catalogue du cabinet.',
      details: ['Prestation intégrée au forfait annuel Q3.'],
    };
    onUpdateMissions([...missions, newMission]);
    setAddMissionModalOpen(false);
    setNewMissionForm({
      code: '',
      label: '',
      pole: 'presentation_comptes',
      priceAnnualHT: 1200,
      description: '',
    });
    showSaveSuccess(`Nouvelle prestation « ${newMission.label} » ajoutée avec succès !`);
  };

  const handleExportMissionsExcel = () => {
    const data = missions.map((m) => ({
      "Code Mission": m.code,
      "Intitulé de la mission": m.label,
      "Pôle Métier": getPoleLabel(m.pole || (m.category as any)),
      "Tarif Annuel HT (€)": m.priceAnnualHT,
      "Mensuel TTC (€)": Math.round((m.priceAnnualHT * 1.2) / 12),
      "Description": m.description,
      "Favori": m.isFavorite ? "Oui" : "Non",
    }));
    const ws = XLSX.utils.json_to_sheet(data);
    const wb = XLSX.utils.book_new();
    XLSX.utils.book_append_sheet(wb, ws, "Grille_Tarifaire_4_Poles");
    XLSX.writeFile(wb, `Grille_Tarifaire_4_Poles_Q3_${new Date().toISOString().slice(0, 10)}.xlsx`);
  };

  const toggleFavorite = (missionId: string) => {
    const updated = missions.map((m) =>
      m.id === missionId ? { ...m, isFavorite: !m.isFavorite } : m
    );
    onUpdateMissions(updated);
  };

  const getPoleIcon = (pole: MissionPole) => {
    switch (pole) {
      case 'presentation_comptes':
        return <BookOpen className="w-4 h-4 text-blue-600" />;
      case 'social':
        return <Users className="w-4 h-4 text-purple-600" />;
      case 'juridique':
        return <Scale className="w-4 h-4 text-amber-600" />;
      case 'conseil':
        return <Lightbulb className="w-4 h-4 text-emerald-600" />;
      default:
        return <Settings className="w-4 h-4 text-slate-500" />;
    }
  };

  const filteredMissions = missions.filter((m) => {
    if (activePoleTab === 'all') return true;
    const p = m.pole || (m.category as any);
    return p === activePoleTab;
  });

  // 7. Import Catalogue de missions (Excel / CSV)
  const handleDownloadSampleExcel = () => {
    const templateData = [
      {
        Code: "COMPTA_BASE_2026",
        Intitulé: "Mission de présentation des comptes annuels (Tenue, TVA, IS)",
        "Pôle (presentation_comptes / social / juridique / conseil)": "presentation_comptes",
        "Prix Annuel HT": 2400,
        Description: "Tenue complète, déclarations fiscales TVA & IS, liasse fiscale et bilan.",
      },
      {
        Code: "PAIE_MENSUELLE",
        Intitulé: "Gestion sociale mensuelle & Déclarations DSN",
        "Pôle (presentation_comptes / social / juridique / conseil)": "social",
        "Prix Annuel HT": 480,
        Description: "Bulletins de salaires mensuels, télédéclarations DSN et entrées/sorties salariés.",
      },
      {
        Code: "JURIDIQUE_AGO",
        Intitulé: "Secrétariat juridique annuel d'approbation des comptes",
        "Pôle (presentation_comptes / social / juridique / conseil)": "juridique",
        "Prix Annuel HT": 450,
        Description: "Rapport de gestion, PV d'assemblée générale ordinaire et dépôt au greffe.",
      },
      {
        Code: "CONSEIL_FLASH",
        Intitulé: "Tableau de bord mensuel & Rendez-vous de gestion",
        "Pôle (presentation_comptes / social / juridique / conseil)": "conseil",
        "Prix Annuel HT": 600,
        Description: "Point d'étape mensuel de pilotage de trésorerie et marges avec l'expert-comptable.",
      },
    ];

    const ws = XLSX.utils.json_to_sheet(templateData);
    const wb = XLSX.utils.book_new();
    XLSX.utils.book_append_sheet(wb, ws, "Modele_Import_Missions");
    XLSX.writeFile(wb, "Modele_Import_Missions_Q3_Expertise.xlsx");
  };

  const handleFileUpload = (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file) return;
    // Fichiers Excel limités à 2 Mo (la bibliothèque de lecture a des failles connues sur les fichiers piégés)
    if (file.size > 2 * 1024 * 1024 || !/\.(xlsx|xls|xlsm|csv)$/i.test(file.name)) {
      alert('Fichier refusé : importez un fichier Excel (.xlsx, .xls, .csv) de moins de 2 Mo.');
      return;
    }

    const reader = new FileReader();
    reader.onload = (evt) => {
      try {
        const bstr = evt.target?.result;
        const wb = XLSX.read(bstr, { type: 'binary' });
        const wsName = wb.SheetNames[0];
        const ws = wb.Sheets[wsName];
        const rawJson: any[] = XLSX.utils.sheet_to_json(ws);
        parseAndPreviewImport(rawJson);
      } catch (err) {
        setImportStatus("Erreur lors de la lecture du fichier Excel/CSV.");
      }
    };
    reader.readAsBinaryString(file);
  };

  const handleParsePastedText = () => {
    if (!pasteContent.trim()) return;
    try {
      const lines = pasteContent.trim().split('\n');
      const parsed: any[] = [];
      lines.forEach((line) => {
        const parts = line.split(/\t|;|\|/).map((s) => s.trim());
        if (parts.length >= 3) {
          parsed.push({
            Code: parts[0],
            Intitulé: parts[1],
            Pôle: parts[2],
            Prix: parts[3] ? parseFloat(parts[3].replace(/[^\d.,]/g, '').replace(',', '.')) : 1000,
            Description: parts[4] || '',
          });
        }
      });
      parseAndPreviewImport(parsed);
    } catch (err) {
      setImportStatus("Format de texte invalide. Vérifiez vos séparateurs.");
    }
  };

  const parseAndPreviewImport = (rawRows: any[]) => {
    // Export « Produits » de Pennylane : chaque produit rejoint la grille dans son pôle (prix, unité, identifiant)
    if (rawRows.length && estExportPennylane(rawRows[0])) {
      const produits = missionsDepuisProduits(rawRows).filter((m) => POLE_ORDER.includes(m.pole));
      setImportPreview(produits);
      setImportStatus(`${produits.length} prestations Pennylane détectées pour cet espace (pôles : ${POLE_ORDER.map(getPoleLabel).join(', ')}).`);
      return;
    }
    const converted: MissionItem[] = rawRows.map((row, idx) => {
      const code = String(row.Code || row["Code Mission"] || `MIS_${idx + 1}`).trim().toUpperCase();
      const label = String(row["Intitulé de la mission"] || row["Intitulé"] || row.Label || row.Nom || 'Nouvelle mission').trim();
      const rawPole = String(row["Pôle Métier"] || row["Pôle"] || row.Pole || '').toLowerCase();

      let pole: MissionPole = 'presentation_comptes';
      if (rawPole.includes('soc')) pole = 'social';
      else if (rawPole.includes('jur')) pole = 'juridique';
      else if (rawPole.includes('cons')) pole = 'conseil';
      else if (rawPole.includes('compt') || rawPole.includes('fisc') || rawPole.includes('pres')) pole = 'presentation_comptes';

      const priceVal =
        parseFloat(
          String(row["Tarif Annuel HT (€)"] || row["Prix Annuel HT"] || row["Prix"] || row.Price || 1200)
            .replace(/[^\d.,]/g, '')
            .replace(',', '.')
        ) || 1200;

      return {
        id: `import_${Date.now()}_${idx}`,
        code: code,
        label: label,
        category: (pole === 'presentation_comptes' ? 'comptable' : pole) as any,
        pole: pole,
        priceAnnualHT: priceVal,
        isFavorite: true,
        included: true,
        description: String(row.Description || 'Mission importée au catalogue tarifaire.').trim(),
        details: ['Prestation intégrée au forfait annuel.'],
      };
    });

    setImportPreview(converted);
    setImportStatus(`${converted.length} missions correctement détectées et prêtes à être intégrées.`);
  };

  const handleApplyImport = () => {
    if (importPreview.length === 0) return;

    let updatedList: MissionItem[];
    if (importMode === 'replace') {
      updatedList = importPreview;
    } else {
      const existingCodes = new Set(missions.map((m) => m.code.toUpperCase()));
      const newItems = importPreview.filter((m) => !existingCodes.has(m.code.toUpperCase()));
      const mergedExisting = missions.map((m) => {
        const found = importPreview.find((imp) => imp.code.toUpperCase() === m.code.toUpperCase());
        return found ? { ...m, priceAnnualHT: found.priceAnnualHT, label: found.label, description: found.description, unite: found.unite ?? m.unite, pennylaneId: found.pennylaneId ?? m.pennylaneId } : m;
      });
      updatedList = [...mergedExisting, ...newItems];
    }

    onUpdateMissions(updatedList);
    setImportModalOpen(false);
    setImportPreview([]);
    setPasteContent('');
    setImportStatus(null);
    showSaveSuccess(`✓ Catalogue mis à jour : ${updatedList.length} missions enregistrées !`);
  };

  // 8. Gestion de l'Équipe & Collaborateurs

  return (
    <div className="bg-white border border-slate-200 rounded-2xl p-6 shadow-2xs space-y-5 text-xs">
      {/* Noms des 4 pôles métiers (administrateur) */}
      <div className="p-4 bg-slate-50 border border-slate-200 rounded-xl space-y-2">
        <div className="font-bold text-slate-900">Noms des pôles métiers</div>
        <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-3">
          {POLE_ORDER.map((p, i) => (
            <label key={p} className="block">
              <span className="text-[11px] text-slate-500 block mb-0.5">Pôle {i + 1}</span>
              <input
                type="text"
                value={settings.poleLabels?.[p] ?? DEFAULT_POLE_LABELS[p]}
                onChange={(e) => {
                  const next = { ...settings, poleLabels: { ...(settings.poleLabels || {}), [p]: e.target.value } };
                  setSettings(next);
                  saveStoredAdvancedSettings(next);
                }}
                className="w-full p-2 bg-white border border-slate-300 rounded-lg font-semibold text-slate-900"
              />
            </label>
          ))}
        </div>
      </div>
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4 border-b border-slate-200 pb-4">
        <div>
          <h3 className="text-base font-bold text-slate-900 flex items-center gap-2">
            <BookOpen className="w-5 h-5 text-blue-600" />
            Grille des prestations par pôle & tarifs ({missions.length})
          </h3>
          <p className="text-slate-500 text-[11px] mt-0.5">
            Modifiez librement les noms des pôles, l’intitulé, la description et le tarif annuel HT de chaque prestation, ou importez votre propre liste.
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          <button
            type="button"
            onClick={() => setAddMissionModalOpen(true)}
            className="px-3.5 py-2 bg-emerald-600 hover:bg-emerald-700 text-white font-bold rounded-xl flex items-center gap-1.5 transition-colors shadow-xs"
          >
            <span>+ Ajouter une prestation</span>
          </button>

          <button
            type="button"
            onClick={() => setImportModalOpen(true)}
            className="px-3.5 py-2 bg-blue-600 hover:bg-blue-700 text-white font-bold rounded-xl flex items-center gap-1.5 transition-colors shadow-xs"
          >
            <Upload className="w-3.5 h-3.5" />
            <span>Importer Excel / CSV</span>
          </button>

          <button
            type="button"
            onClick={handleExportMissionsExcel}
            className="px-3 py-2 bg-slate-800 hover:bg-slate-900 text-slate-200 font-bold rounded-xl flex items-center gap-1.5 transition-colors"
            title="Exporter tout le catalogue au format Excel"
          >
            <FileSpreadsheet className="w-3.5 h-3.5 text-emerald-400" />
            <span>Export (.xlsx)</span>
          </button>

          <button
            type="button"
            onClick={handleDownloadSampleExcel}
            className="px-3 py-2 bg-slate-100 hover:bg-slate-200 text-slate-700 font-bold rounded-xl flex items-center gap-1.5 transition-colors"
            title="Télécharger la trame Excel type"
          >
            <Download className="w-3.5 h-3.5" />
            <span>Modèle type</span>
          </button>
        </div>
      </div>

      <div className="bg-blue-50 border border-blue-200 rounded-xl p-3 text-xs text-blue-900 flex items-center justify-between gap-3">
        <span className="flex items-center gap-1.5">
          <Sparkles className="w-4 h-4 text-blue-600 shrink-0" />
          <span><strong>Grille 100% modifiable :</strong> Modifiez les intitulés, descriptions, pôles et prix directement sur les fiches ci-dessous. Toutes les modifications sont enregistrées en temps réel.</span>
        </span>
        <span className="text-[11px] font-mono text-blue-700 shrink-0 font-bold">
          {filteredMissions.length} prestation(s)
        </span>
      </div>

      {/* Sous-onglets pour les 4 Pôles */}
      <div className="flex flex-wrap items-center gap-2 border-b border-slate-200 pb-2 text-xs">
        <button
          onClick={() => setActivePoleTab('all')}
          className={`px-3 py-1.5 rounded-lg font-semibold transition-colors ${
            activePoleTab === 'all'
              ? 'bg-[#0d1e38] text-white'
              : 'bg-white text-slate-600 hover:bg-slate-100 border border-slate-200'
          }`}
        >
          Tous les pôles ({missions.length})
        </button>

        <button
          onClick={() => setActivePoleTab('presentation_comptes')}
          className={`px-3 py-1.5 rounded-lg font-semibold transition-colors flex items-center gap-1.5 ${
            activePoleTab === 'presentation_comptes'
              ? 'bg-blue-600 text-white'
              : 'bg-white text-slate-700 hover:bg-slate-100 border border-slate-200'
          }`}
        >
          <BookOpen className="w-3.5 h-3.5" />
          <span>{poleLabel('presentation_comptes')}</span>
        </button>

        <button
          onClick={() => setActivePoleTab('social')}
          className={`px-3 py-1.5 rounded-lg font-semibold transition-colors flex items-center gap-1.5 ${
            activePoleTab === 'social'
              ? 'bg-purple-600 text-white'
              : 'bg-white text-slate-700 hover:bg-slate-100 border border-slate-200'
          }`}
        >
          <Users className="w-3.5 h-3.5" />
          <span>{poleLabel('social')}</span>
        </button>

        <button
          onClick={() => setActivePoleTab('juridique')}
          className={`px-3 py-1.5 rounded-lg font-semibold transition-colors flex items-center gap-1.5 ${
            activePoleTab === 'juridique'
              ? 'bg-amber-600 text-white'
              : 'bg-white text-slate-700 hover:bg-slate-100 border border-slate-200'
          }`}
        >
          <Scale className="w-3.5 h-3.5" />
          <span>{poleLabel('juridique')}</span>
        </button>

        <button
          onClick={() => setActivePoleTab('conseil')}
          className={`px-3 py-1.5 rounded-lg font-semibold transition-colors flex items-center gap-1.5 ${
            activePoleTab === 'conseil'
              ? 'bg-emerald-600 text-white'
              : 'bg-white text-slate-700 hover:bg-slate-100 border border-slate-200'
          }`}
        >
          <Lightbulb className="w-3.5 h-3.5" />
          <span>{poleLabel('conseil')}</span>
        </button>
      </div>

      {/* Grille des missions avec modification en ligne intégrale */}
      <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
        {filteredMissions.map((m) => {
          const monthlyTTC = Math.round((m.priceAnnualHT * 1.2) / 12);
          const pole = m.pole || (m.category as any);

          return (
            <div
              key={m.id}
              className={`p-4 bg-slate-50 border rounded-xl space-y-3 transition-colors ${
                m.isFavorite ? 'border-blue-300 bg-white ring-1 ring-blue-100' : 'border-slate-200 hover:border-slate-300'
              }`}
            >
              <div className="flex items-start justify-between gap-2">
                <div className="flex items-center gap-2">
                  <span className="p-1 rounded bg-slate-100 text-slate-700">{getPoleIcon(pole)}</span>
                  <span className="text-[11px] font-mono font-bold uppercase bg-slate-100 text-slate-700 px-2 py-0.5 rounded">
                    {m.code}
                  </span>
                  <select
                    value={pole}
                    onChange={(e) => handleUpdateMissionField(m.id, 'pole', e.target.value as any)}
                    className="text-[10px] text-slate-700 font-semibold bg-white border border-slate-200 rounded px-1.5 py-0.5"
                  >
                    {POLE_ORDER.map((p) => (
                      <option key={p} value={p}>{poleLabel(p)}</option>
                    ))}
                  </select>
                </div>

                <div className="flex items-center gap-1">
                  <button
                    type="button"
                    onClick={() => toggleFavorite(m.id)}
                    className={`p-1 rounded hover:bg-slate-100 transition-colors ${
                      m.isFavorite ? 'text-amber-500' : 'text-slate-300 hover:text-slate-500'
                    }`}
                    title={m.isFavorite ? 'Mission favorite' : 'Ajouter aux favoris'}
                  >
                    <Star className="w-4 h-4 fill-current" />
                  </button>

                  <button
                    type="button"
                    onClick={() => handleDeleteMission(m.id)}
                    className="p-1 text-slate-300 hover:text-rose-600 rounded transition-colors"
                    title="Supprimer cette prestation du catalogue"
                  >
                    ✕
                  </button>
                </div>
              </div>

              {/* Intitulé modifiable */}
              <div>
                <label className="text-[10px] text-slate-400 font-bold uppercase block mb-0.5">
                  Intitulé de la mission :
                </label>
                <input
                  type="text"
                  value={m.label}
                  onChange={(e) => handleUpdateMissionField(m.id, 'label', e.target.value)}
                  className="w-full p-2 bg-white border border-slate-300 rounded-lg font-bold text-slate-900 text-xs focus:ring-1 focus:ring-blue-500"
                />
              </div>

              {/* Description modifiable */}
              <div>
                <label className="text-[10px] text-slate-400 font-bold uppercase block mb-0.5">
                  Description & détails :
                </label>
                <textarea
                  rows={2}
                  value={m.description || ''}
                  onChange={(e) => handleUpdateMissionField(m.id, 'description', e.target.value)}
                  className="w-full p-2 bg-white border border-slate-300 rounded-lg text-slate-700 text-xs leading-relaxed focus:ring-1 focus:ring-blue-500"
                />
              </div>

              <div className="pt-3 border-t border-slate-200/80 flex items-center justify-between gap-2">
                <div className="flex items-center gap-2">
                  <select
                    value={m.unite || ''}
                    onChange={(e) => handleUpdateMissionField(m.id, 'unite', e.target.value || undefined)}
                    className="p-1 border border-slate-300 rounded text-[11px] font-semibold"
                    title="Forfait annuel (lettre de mission) ou prestation à l’acte / à l’heure (saisie des temps, facture Pennylane)"
                  >
                    <option value="">Forfait annuel HT</option>
                    <option value="acte">Prix HT à l’acte</option>
                    <option value="heure">Prix HT à l’heure</option>
                  </select>
                  <div className="relative">
                    <input
                      type="number"
                      value={m.priceAnnualHT}
                      onChange={(e) => handlePriceChange(m.id, parseFloat(e.target.value) || 0)}
                      className="w-28 p-1.5 pl-2 pr-6 bg-white border border-slate-300 rounded-lg font-mono font-bold text-slate-900 text-xs text-right"
                    />
                    <span className="absolute right-2 top-1.5 text-xs text-slate-400 font-bold">€</span>
                  </div>
                </div>

                {!m.unite && (
                  <div className="text-right">
                    <span className="text-[10px] text-slate-400 block">Mensuel TTC</span>
                    <span className="font-mono font-bold text-emerald-700 text-xs">{monthlyTTC} € / mois</span>
                  </div>
                )}
              </div>
            </div>
          );
        })}
      </div>

      {/* Modal Ajout d'une nouvelle Prestation */}
      {addMissionModalOpen && (
        <div className="fixed inset-0 bg-black/50 backdrop-blur-2xs z-50 flex items-center justify-center p-4">
          <div className="bg-white rounded-2xl max-w-lg w-full p-6 shadow-2xl space-y-4 animate-in zoom-in-95">
            <div className="flex items-center justify-between border-b border-slate-200 pb-3">
              <h3 className="font-bold text-slate-900 text-sm flex items-center gap-2">
                <Plus className="w-4 h-4 text-emerald-600" />
                Ajouter une Nouvelle Prestation au Catalogue
              </h3>
              <button
                onClick={() => setAddMissionModalOpen(false)}
                className="p-1 text-slate-400 hover:text-slate-600 rounded-lg"
              >
                ✕
              </button>
            </div>

            <form onSubmit={handleAddMissionSubmit} className="space-y-3.5 text-xs">
              <div>
                <label className="text-slate-700 font-bold block mb-1">Pôle Métier :</label>
                <select
                  value={newMissionForm.pole}
                  onChange={(e) => setNewMissionForm({ ...newMissionForm, pole: e.target.value as any })}
                  className="w-full p-2.5 bg-white border border-slate-300 rounded-xl font-bold text-slate-800"
                >
                  {POLE_ORDER.map((p) => (
                    <option key={p} value={p}>{poleLabel(p)}</option>
                  ))}
                </select>
              </div>

              <div className="grid grid-cols-3 gap-3">
                <div className="col-span-1">
                  <label className="text-slate-700 font-bold block mb-1">Code :</label>
                  <input
                    type="text"
                    placeholder="Ex: MIS_SOC"
                    value={newMissionForm.code}
                    onChange={(e) => setNewMissionForm({ ...newMissionForm, code: e.target.value })}
                    className="w-full p-2 bg-white border border-slate-300 rounded-xl font-mono uppercase"
                  />
                </div>
                <div className="col-span-2">
                  <label className="text-slate-700 font-bold block mb-1">Intitulé de la mission :</label>
                  <input
                    type="text"
                    required
                    placeholder="Ex: Établissement des bulletins de paie"
                    value={newMissionForm.label}
                    onChange={(e) => setNewMissionForm({ ...newMissionForm, label: e.target.value })}
                    className="w-full p-2 bg-white border border-slate-300 rounded-xl font-bold text-slate-900"
                  />
                </div>
              </div>

              <div>
                <label className="text-slate-700 font-bold block mb-1">Tarif Annuel HT (€) :</label>
                <input
                  type="number"
                  required
                  min={0}
                  value={newMissionForm.priceAnnualHT}
                  onChange={(e) => setNewMissionForm({ ...newMissionForm, priceAnnualHT: parseFloat(e.target.value) || 0 })}
                  className="w-full p-2 bg-white border border-slate-300 rounded-xl font-mono font-bold text-slate-900"
                />
                <span className="text-[10px] text-slate-400 mt-0.5 block">
                  Soit environ {Math.round((newMissionForm.priceAnnualHT * 1.2) / 12)} € TTC / mois lissé sur 12 mois.
                </span>
              </div>

              <div>
                <label className="text-slate-700 font-bold block mb-1">Description des travaux :</label>
                <textarea
                  rows={3}
                  placeholder="Précisez le périmètre de la prestation..."
                  value={newMissionForm.description}
                  onChange={(e) => setNewMissionForm({ ...newMissionForm, description: e.target.value })}
                  className="w-full p-2 bg-white border border-slate-300 rounded-xl text-slate-800"
                />
              </div>

              <div className="flex justify-end gap-2 pt-3 border-t border-slate-200">
                <button
                  type="button"
                  onClick={() => setAddMissionModalOpen(false)}
                  className="px-4 py-2 bg-slate-100 hover:bg-slate-200 text-slate-700 font-bold rounded-xl"
                >
                  Annuler
                </button>
                <button
                  type="submit"
                  className="px-5 py-2 bg-emerald-600 hover:bg-emerald-700 text-white font-bold rounded-xl shadow-xs"
                >
                  Créer la prestation
                </button>
              </div>
            </form>
          </div>
        </div>
      )}

      {/* Modal Import de Catalogue */}
      {importModalOpen && (
        <div className="fixed inset-0 bg-black/50 backdrop-blur-2xs z-50 flex items-center justify-center p-4">
          <div className="bg-white rounded-2xl max-w-2xl w-full p-6 shadow-2xl space-y-4 animate-in zoom-in-95 max-h-[90vh] overflow-y-auto">
            <div className="flex items-center justify-between border-b border-slate-200 pb-3">
              <div className="flex items-center gap-2">
                <Upload className="w-5 h-5 text-blue-600" />
                <h3 className="font-bold text-slate-900 text-sm">
                  Importer une Liste de Missions avec Produits & Prix
                </h3>
              </div>
              <button
                onClick={() => {
                  setImportModalOpen(false);
                  setImportPreview([]);
                  setPasteContent('');
                  setImportStatus(null);
                }}
                className="p-1 text-slate-400 hover:text-slate-600 rounded-lg"
              >
                ✕
              </button>
            </div>

            <div className="space-y-4 text-xs">
              <p className="text-slate-600 leading-relaxed">
                Chargez directement un fichier <strong>.xlsx</strong> ou <strong>.csv</strong>, ou collez les lignes de votre tableau Excel. Les colonnes attendues sont : <em>Code</em>, <em>Intitulé</em>, <em>Pôle</em>, <em>Prix Annuel HT</em>, <em>Description</em> — ou directement l’export « Produits » de Pennylane (.xlsx) : chaque produit rejoint son pôle.
              </p>

              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                {/* Fichier */}
                <div className="p-4 border-2 border-dashed border-slate-300 rounded-xl bg-slate-50 text-center space-y-2 hover:bg-slate-100 transition-colors cursor-pointer">
                  <FileSpreadsheet className="w-6 h-6 text-blue-600 mx-auto" />
                  <span className="font-bold text-slate-800 block text-xs">Choisir un fichier Excel ou CSV</span>
                  <input
                    type="file"
                    accept=".xlsx, .xls, .csv"
                    onChange={handleFileUpload}
                    className="text-xs text-slate-500 file:mr-2 file:py-1 file:px-2 file:rounded-lg file:border-0 file:text-xs file:font-semibold file:bg-blue-50 file:text-blue-700 cursor-pointer"
                  />
                </div>

                {/* Téléchargement modèle */}
                <div className="p-4 border border-slate-200 rounded-xl bg-slate-50 flex flex-col justify-between space-y-2">
                  <div>
                    <span className="font-bold text-slate-800 block text-xs">Trame prête à l'emploi</span>
                    <span className="text-[11px] text-slate-500">
                      Téléchargez notre modèle pré-rempli pour préparer vos données.
                    </span>
                  </div>
                  <button
                    type="button"
                    onClick={handleDownloadSampleExcel}
                    className="px-3 py-1.5 bg-white border border-slate-300 hover:bg-slate-100 text-slate-700 font-bold rounded-lg flex items-center justify-center gap-1.5 transition-colors"
                  >
                    <Download className="w-3.5 h-3.5" />
                    <span>Télécharger le modèle Excel</span>
                  </button>
                </div>
              </div>

              {/* Collage direct */}
              <div className="space-y-1.5">
                <label className="text-slate-700 font-bold block">Ou collez vos lignes de tableau Excel ici :</label>
                <textarea
                  rows={4}
                  value={pasteContent}
                  onChange={(e) => setPasteContent(e.target.value)}
                  placeholder="Collez ici les lignes depuis Excel (séparées par tabulations)..."
                  className="w-full p-2.5 bg-slate-50 border border-slate-300 rounded-xl font-mono text-[11px]"
                />
                <button
                  type="button"
                  onClick={handleParsePastedText}
                  className="px-3 py-1.5 bg-slate-800 hover:bg-slate-900 text-white font-bold rounded-lg text-xs"
                >
                  Analyser le texte collé
                </button>
              </div>

              {importStatus && (
                <div className="p-2.5 bg-blue-50 border border-blue-200 rounded-xl text-blue-900 font-semibold text-[11px]">
                  {importStatus}
                </div>
              )}

              {/* Prévisualisation */}
              {importPreview.length > 0 && (
                <div className="space-y-3 pt-2 border-t border-slate-200">
                  <div className="flex items-center justify-between">
                    <span className="font-bold text-slate-900 uppercase">
                      Aperçu des {importPreview.length} missions détectées :
                    </span>

                    <div className="flex items-center gap-2">
                      <label className="flex items-center gap-1 text-[11px] cursor-pointer">
                        <input
                          type="radio"
                          name="importMode"
                          checked={importMode === 'merge'}
                          onChange={() => setImportMode('merge')}
                          className="text-blue-600"
                        />
                        <span>Fusionner</span>
                      </label>
                      <label className="flex items-center gap-1 text-[11px] cursor-pointer">
                        <input
                          type="radio"
                          name="importMode"
                          checked={importMode === 'replace'}
                          onChange={() => setImportMode('replace')}
                          className="text-blue-600"
                        />
                        <span>Remplacer tout</span>
                      </label>
                    </div>
                  </div>

                  <div className="max-h-48 overflow-y-auto border border-slate-200 rounded-xl">
                    <table className="w-full text-[11px] text-left">
                      <thead className="bg-slate-100 text-slate-700 border-b border-slate-200 font-bold">
                        <tr>
                          <th className="p-2">Code</th>
                          <th className="p-2">Intitulé</th>
                          <th className="p-2">Pôle</th>
                          <th className="p-2 text-right">Prix HT</th>
                        </tr>
                      </thead>
                      <tbody className="divide-y divide-slate-100">
                        {importPreview.map((m, i) => (
                          <tr key={i} className="hover:bg-slate-50">
                            <td className="p-2 font-mono font-bold text-slate-800">{m.code}</td>
                            <td className="p-2 text-slate-900">{m.label}</td>
                            <td className="p-2">{getPoleLabel(m.pole)}</td>
                            <td className="p-2 text-right font-mono font-bold text-blue-700">
                              {formatEuro(m.priceAnnualHT)}
                            </td>
                          </tr>
                        ))}
                      </tbody>
                    </table>
                  </div>
                </div>
              )}
            </div>

            <div className="flex justify-end gap-2 pt-3 border-t border-slate-200">
              <button
                onClick={() => {
                  setImportModalOpen(false);
                  setImportPreview([]);
                  setPasteContent('');
                  setImportStatus(null);
                }}
                className="px-4 py-2 bg-slate-100 hover:bg-slate-200 text-slate-700 font-bold rounded-xl"
              >
                Annuler
              </button>
              <button
                disabled={importPreview.length === 0}
                onClick={handleApplyImport}
                className="px-5 py-2 bg-emerald-600 hover:bg-emerald-700 text-white font-bold rounded-xl disabled:opacity-50 transition-colors shadow-xs"
              >
                Intégrer les {importPreview.length} missions au catalogue
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
};
