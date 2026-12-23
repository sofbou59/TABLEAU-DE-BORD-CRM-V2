import { ContactBar } from './ContactBar';
import { RibField } from './RibField';
import React, { useState } from 'react';
import { HOUR_SLOTS, sameHour, slotLabel } from '../utils/rdv';
import { ProspectClient, MissionItem } from '../types';
import { DocumentCheckItem } from '../typesCompliance';
import { ClientComplianceTab } from './ClientComplianceTab';
import { ArborescenceDossierPermanent } from './ArborescenceDossierPermanent';
import { ContactLinks } from './ContactLinks';
import { calculateTtcMensuel, calculateHonoAnnuelFromTtc, formatEuro, formatIban, checkInpiValidity } from '../utils/calculations';
import { X, Building2, Euro, FileCheck, PhoneCall, FolderOpen, RefreshCw, AlertTriangle, Copy, ExternalLink, Sparkles, ArrowRight, ChevronLeft, ShieldCheck } from 'lucide-react';

interface ClientDetailDrawerProps {
  client: ProspectClient;
  missions: MissionItem[];
  onSave: (updated: ProspectClient) => void;
  onClose: () => void;
  onAdvanceStage: (newStage: number) => void;
  onViewMandats: () => void;
  documents?: DocumentCheckItem[];
  onUpdateDocuments?: (docs: DocumentCheckItem[]) => void;
  initialTab?: 'nas' | 'conformite' | 'identite' | 'hono' | 'mandats' | 'appel';
}

export const ClientDetailDrawer: React.FC<ClientDetailDrawerProps> = ({
  client,
  missions,
  onSave,
  onClose,
  onAdvanceStage,
  onViewMandats,
  documents = [],
  onUpdateDocuments,
  initialTab = 'nas',
}) => {
  const [activeTab, setActiveTab] = useState<'nas' | 'conformite' | 'identite' | 'hono' | 'mandats' | 'appel'>(initialTab);
  const [formData, setFormData] = useState<ProspectClient>({ ...client });
  const [copiedMsg, setCopiedMsg] = useState<string | null>(null);

  const inpiStatus = checkInpiValidity(formData.dateMandatInpi, formData.inpiValiditeMois);
  const isRibChanged = Boolean(
    formData.lastIbanSepa &&
    formData.iban &&
    formData.lastIbanSepa.replace(/\s/g, '').toUpperCase() !== formData.iban.replace(/\s/g, '').toUpperCase()
  );

  const handleFieldChange = (field: keyof ProspectClient, value: any) => {
    setFormData((prev) => {
      const updated = { ...prev, [field]: value };

      // Si honoraires annuels HT changent, recalcule le TTC mensuel
      if (field === 'honoHT') {
        const num = parseFloat(value) || 0;
        updated.ttcMois = calculateTtcMensuel(num);
      }

      // Si le TTC mensuel change, recalcule l'annuel HT
      if (field === 'ttcMois') {
        const num = parseFloat(value) || 0;
        updated.honoHT = calculateHonoAnnuelFromTtc(num);
      }

      return updated;
    });
  };

  const handleRegenerateSepa = () => {
    const today = new Date().toISOString().slice(0, 10);
    const updated = {
      ...formData,
      lastIbanSepa: formData.iban,
      dateMandatSepa: today,
      sepaRegeneratedCount: (formData.sepaRegeneratedCount || 0) + 1,
      historique: [
        ...formData.historique,
        {
          at: new Date().toLocaleString('fr-FR'),
          msg: `Mandat SEPA régénéré suite au changement d'IBAN (${formatIban(formData.iban)})`,
        },
      ],
    };
    setFormData(updated);
    onSave(updated);
  };

  const handleRenewInpi = () => {
    const today = new Date().toISOString().slice(0, 10);
    const updated = {
      ...formData,
      dateMandatInpi: today,
      historique: [
        ...formData.historique,
        {
          at: new Date().toLocaleString('fr-FR'),
          msg: `Mandat INPI Guichet Unique renouvelé pour 12 mois (nouvelle échéance : ${today})`,
        },
      ],
    };
    setFormData(updated);
    onSave(updated);
  };

  const handleSaveAndClose = () => {
    onSave(formData);
    onClose();
  };

  const handleCopyPrompt = (type: 'appel' | 'rdv') => {
    const promptText = type === 'appel'
      ? `Tu es l'assistant de Q3 Expertise. Voici les notes brutes d'un appel prospect :
Entreprise : ${formData.forme} ${formData.raisonSociale}
Dirigeant : ${formData.repCiv} ${formData.repPrenom} ${formData.repNom} (Tél: ${formData.repTel})
Notes d'appel : ${formData.callNotes || 'Non renseignées'}

Rédige une synthèse d'appel concise destinée à l'expert-comptable (Projet, Calendrier, Besoins, Budget, Source, Recommandations).`
      : `Tu es l'assistant de Q3 Expertise. Voici le compte rendu de rendez-vous :
Client : ${formData.forme} ${formData.raisonSociale}
Honoraires proposés : ${formData.honoHT} € HT / an (${formData.ttcMois} € TTC / mois)
Compte rendu brut : ${formData.rdvCompteRendu || 'Non renseigné'}

Rédige un compte-rendu clair : activité, missions retenues, honoraires, points d'attention et engagement de dépôt des pièces au plus tard le 5 du mois pour la TVA.`;

    navigator.clipboard.writeText(promptText);
    setCopiedMsg(type === 'appel' ? 'Prompt appel copié pour Claude/ChatGPT' : 'Prompt RDV copié pour Claude/ChatGPT');
    setTimeout(() => setCopiedMsg(null), 2500);
  };

  const toggleMission = (missionId: string) => {
    const current = formData.missionsSelectionnees || [];
    const isSelected = current.includes(missionId);
    const updatedList = isSelected
      ? current.filter((id) => id !== missionId)
      : [...current, missionId];

    // Recalcule le tarif annuel estimé à partir des missions cochées
    const selectedMissions = missions.filter((m) => updatedList.includes(m.id));
    const newAnnualTotal = selectedMissions.reduce((acc, m) => acc + m.priceAnnualHT, 0);

    setFormData((prev) => ({
      ...prev,
      missionsSelectionnees: updatedList,
      honoHT: newAnnualTotal,
      ttcMois: calculateTtcMensuel(newAnnualTotal),
    }));
  };

  return (
    <div className="fixed inset-0 z-50 overflow-hidden bg-slate-900/60 backdrop-blur-xs flex justify-end">
      <div className="bg-white w-full max-w-3xl h-full shadow-2xl flex flex-col justify-between animate-in slide-in-from-right duration-200">
        {/* Drawer Header */}
        <div className="p-5 border-b border-slate-200 bg-slate-50/70 flex items-start justify-between gap-4">
          <div>
            <div className="flex items-center gap-2">
              <span className="text-xs font-mono font-bold uppercase bg-blue-100 text-blue-800 px-2 py-0.5 rounded">
                {formData.forme || 'SOCIÉTÉ'}
              </span>
              {formData.isTestClient && (
                <span className="text-xs font-semibold bg-amber-100 text-amber-800 px-2 py-0.5 rounded flex items-center gap-1">
                  <Sparkles className="w-3 h-3 text-amber-600" /> Client Test Permanent
                </span>
              )}
              <span className="text-xs text-slate-500">
                Dossier N° {formData.numClient || '—'}
              </span>
            </div>
            <h2 className="text-xl font-bold text-slate-900 mt-1">
              {formData.raisonSociale || 'Nouveau Dossier'}
            </h2>
            <p className="text-xs text-slate-500">
              SIREN : {formData.siren || '—'} • Dirigeant : {formData.repCiv} {formData.repPrenom} {formData.repNom}
            </p>
            <ContactBar client={formData} className="mt-1" />
          </div>

          <div className="flex items-center gap-2">
            <button
              onClick={() => onSave(formData)}
              className="px-3 py-1.5 text-xs font-semibold text-white bg-blue-600 hover:bg-blue-700 rounded-md transition-colors"
            >
              Enregistrer
            </button>
            <button
              onClick={onClose}
              className="p-1.5 rounded-md text-slate-400 hover:text-slate-600 hover:bg-slate-200 transition-colors"
            >
              <X className="w-5 h-5" />
            </button>
          </div>
        </div>

        {/* Tab Navigation sur 2 lignes structurées */}
        <div className="px-5 py-2 border-b border-slate-200 bg-slate-50 space-y-1.5 text-xs">
          {/* Ligne 1 : Dossier & Contrôle Documentaire */}
          <div className="flex flex-wrap items-center gap-1.5">
            <span className="text-[10px] uppercase font-bold text-slate-400 mr-1">Dossier :</span>
            <button
              onClick={() => setActiveTab('nas')}
              className={`py-1.5 px-3 rounded-lg font-semibold transition-all flex items-center gap-1.5 ${
                activeTab === 'nas'
                  ? 'bg-blue-600 text-white shadow-xs'
                  : 'bg-white border border-slate-200 text-slate-700 hover:bg-slate-100'
              }`}
            >
              <FolderOpen className="w-3.5 h-3.5 text-amber-500" />
              <span>Arborescence NAS (0 - Dossier permanent A-H, 1, 2)</span>
            </button>

            <button
              onClick={() => setActiveTab('conformite')}
              className={`py-1.5 px-3 rounded-lg font-semibold transition-all flex items-center gap-1.5 ${
                activeTab === 'conformite'
                  ? 'bg-blue-600 text-white shadow-xs'
                  : 'bg-white border border-slate-200 text-slate-700 hover:bg-slate-100'
              }`}
            >
              <ShieldCheck className="w-3.5 h-3.5 text-emerald-600" />
              <span>Contrôle & Pièces justificatives</span>
              {documents.some((d) => d.status === 'manquant' && d.mandatory) && (
                <span className="w-2 h-2 rounded-full bg-red-500 animate-pulse"></span>
              )}
            </button>
          </div>

          {/* Ligne 2 : Données & Fiche Client */}
          <div className="flex flex-wrap items-center gap-1.5 pt-1 border-t border-slate-200/60">
            <span className="text-[10px] uppercase font-bold text-slate-400 mr-1">Fiche :</span>
            <button
              onClick={() => setActiveTab('identite')}
              className={`py-1 px-2.5 rounded-lg font-medium transition-all flex items-center gap-1 ${
                activeTab === 'identite'
                  ? 'bg-slate-800 text-white font-bold'
                  : 'bg-white border border-slate-200 text-slate-600 hover:bg-slate-100'
              }`}
            >
              <Building2 className="w-3.5 h-3.5" />
              <span>Identité & Société</span>
            </button>

            <button
              onClick={() => setActiveTab('hono')}
              className={`py-1 px-2.5 rounded-lg font-medium transition-all flex items-center gap-1 ${
                activeTab === 'hono'
                  ? 'bg-slate-800 text-white font-bold'
                  : 'bg-white border border-slate-200 text-slate-600 hover:bg-slate-100'
              }`}
            >
              <Euro className="w-3.5 h-3.5" />
              <span>Chiffrage & Honoraires</span>
            </button>

            <button
              onClick={() => setActiveTab('mandats')}
              className={`py-1 px-2.5 rounded-lg font-medium transition-all flex items-center gap-1 ${
                activeTab === 'mandats'
                  ? 'bg-slate-800 text-white font-bold'
                  : 'bg-white border border-slate-200 text-slate-600 hover:bg-slate-100'
              }`}
            >
              <FileCheck className="w-3.5 h-3.5" />
              <span>Mandats (TDFC, SEPA, INPI)</span>
              {(isRibChanged || inpiStatus?.needsAlert11Mois) && (
                <span className="w-2 h-2 rounded-full bg-amber-500"></span>
              )}
            </button>

            <button
              onClick={() => setActiveTab('appel')}
              className={`py-1 px-2.5 rounded-lg font-medium transition-all flex items-center gap-1 ${
                activeTab === 'appel'
                  ? 'bg-slate-800 text-white font-bold'
                  : 'bg-white border border-slate-200 text-slate-600 hover:bg-slate-100'
              }`}
            >
              <PhoneCall className="w-3.5 h-3.5" />
              <span>Appel & RDV Teams</span>
            </button>
          </div>
        </div>

        {/* Tab Content Body */}
        <div className="flex-1 overflow-y-auto p-6 space-y-6">
          {/* TAB 1: IDENTITÉ */}
          {activeTab === 'identite' && (
            <div className="space-y-4">
              <h3 className="text-sm font-bold text-slate-900 border-b border-slate-100 pb-2">
                Informations Légales & Siège Social
              </h3>

              <div className="grid grid-cols-1 sm:grid-cols-3 gap-3 text-xs">
                <div>
                  <label className="text-slate-500 block mb-1">Raison Sociale</label>
                  <input
                    type="text"
                    value={formData.raisonSociale}
                    onChange={(e) => handleFieldChange('raisonSociale', e.target.value)}
                    className="w-full px-3 py-1.5 border border-slate-200 rounded font-semibold text-slate-800"
                  />
                </div>

                <div>
                  <label className="text-slate-500 block mb-1">Forme Juridique</label>
                  <select
                    value={formData.forme}
                    onChange={(e) => handleFieldChange('forme', e.target.value)}
                    className="w-full px-3 py-1.5 border border-slate-200 rounded text-slate-800"
                  >
                    <option value="SARL">SARL</option>
                    <option value="SAS">SAS</option>
                    <option value="SASU">SASU</option>
                    <option value="EURL">EURL</option>
                    <option value="SCI">SCI</option>
                    <option value="EI">EI</option>
                    <option value="BNC">BNC</option>
                    <option value="Association">Association</option>
                    <option value="SELARL">SELARL</option>
                  </select>
                </div>

                <div>
                  <label className="text-slate-500 block mb-1">Capital (€)</label>
                  <input
                    type="number"
                    value={formData.capital}
                    onChange={(e) => handleFieldChange('capital', parseFloat(e.target.value))}
                    className="w-full px-3 py-1.5 border border-slate-200 rounded text-slate-800 font-mono"
                  />
                </div>
              </div>

              <div className="grid grid-cols-1 sm:grid-cols-3 gap-3 text-xs">
                <div>
                  <label className="text-slate-500 block mb-1">N° SIRET (14 chiffres)</label>
                  <input
                    type="text"
                    value={formData.siret}
                    onChange={(e) => {
                      const clean = e.target.value.replace(/\D/g, '');
                      handleFieldChange('siret', clean);
                      if (clean.length >= 9) {
                        handleFieldChange('siren', clean.slice(0, 9));
                      }
                    }}
                    className="w-full px-3 py-1.5 border border-slate-200 rounded text-slate-800 font-mono"
                  />
                </div>

                <div>
                  <label className="text-slate-500 block mb-1">SIREN (calculé)</label>
                  <input
                    type="text"
                    readOnly
                    value={formData.siren}
                    className="w-full px-3 py-1.5 bg-slate-50 border border-slate-200 rounded text-slate-600 font-mono"
                  />
                </div>

                <div>
                  <label className="text-slate-500 block mb-1">R.C.S.</label>
                  <input
                    type="text"
                    value={formData.rcs}
                    onChange={(e) => handleFieldChange('rcs', e.target.value)}
                    className="w-full px-3 py-1.5 border border-slate-200 rounded text-slate-800"
                  />
                </div>
              </div>

              <div className="grid grid-cols-1 sm:grid-cols-3 gap-3 text-xs">
                <div className="sm:col-span-2">
                  <label className="text-slate-500 block mb-1">Adresse du Siège</label>
                  <input
                    type="text"
                    value={formData.siegeSociale}
                    onChange={(e) => handleFieldChange('siegeSociale', e.target.value)}
                    className="w-full px-3 py-1.5 border border-slate-200 rounded text-slate-800"
                  />
                </div>

                <div>
                  <label className="text-slate-500 block mb-1">Code Postal & Ville</label>
                  <div className="flex gap-2">
                    <input
                      type="text"
                      value={formData.cpSiege}
                      onChange={(e) => handleFieldChange('cpSiege', e.target.value)}
                      placeholder="59000"
                      className="w-20 px-2 py-1.5 border border-slate-200 rounded text-slate-800 font-mono"
                    />
                    <input
                      type="text"
                      value={formData.villeSiege}
                      onChange={(e) => handleFieldChange('villeSiege', e.target.value)}
                      placeholder="LILLE"
                      className="flex-1 px-2 py-1.5 border border-slate-200 rounded text-slate-800 uppercase"
                    />
                  </div>
                </div>
              </div>

              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3 text-xs pt-2">
                <div>
                  <label className="text-slate-500 block mb-1">Code APE / NAF</label>
                  <input
                    type="text"
                    value={formData.codeApe}
                    onChange={(e) => handleFieldChange('codeApe', e.target.value)}
                    className="w-full px-3 py-1.5 border border-slate-200 rounded text-slate-800 font-mono"
                  />
                </div>
                <div>
                  <label className="text-slate-500 block mb-1">Activité déclarée</label>
                  <input
                    type="text"
                    value={formData.activite}
                    onChange={(e) => handleFieldChange('activite', e.target.value)}
                    className="w-full px-3 py-1.5 border border-slate-200 rounded text-slate-800"
                  />
                </div>
              </div>

              <h3 className="text-sm font-bold text-slate-900 border-b border-slate-100 pb-2 pt-4">
                Représentant Légal & Contact
              </h3>

              <div className="grid grid-cols-1 sm:grid-cols-4 gap-3 text-xs">
                <div>
                  <label className="text-slate-500 block mb-1">Civilité</label>
                  <select
                    value={formData.repCiv}
                    onChange={(e) => handleFieldChange('repCiv', e.target.value)}
                    className="w-full px-3 py-1.5 border border-slate-200 rounded text-slate-800"
                  >
                    <option value="M.">M.</option>
                    <option value="Mme">Mme</option>
                  </select>
                </div>
                <div>
                  <label className="text-slate-500 block mb-1">Prénom</label>
                  <input
                    type="text"
                    value={formData.repPrenom}
                    onChange={(e) => handleFieldChange('repPrenom', e.target.value)}
                    className="w-full px-3 py-1.5 border border-slate-200 rounded text-slate-800"
                  />
                </div>
                <div>
                  <label className="text-slate-500 block mb-1">Nom</label>
                  <input
                    type="text"
                    value={formData.repNom}
                    onChange={(e) => handleFieldChange('repNom', e.target.value)}
                    className="w-full px-3 py-1.5 border border-slate-200 rounded text-slate-800 uppercase"
                  />
                </div>
                <div>
                  <label className="text-slate-500 block mb-1">Téléphone</label>
                  <div className="flex items-center gap-1.5">
                    <input
                      type="tel"
                      value={formData.repTel}
                      onChange={(e) => handleFieldChange('repTel', e.target.value)}
                      className="w-full px-3 py-1.5 border border-slate-200 rounded text-slate-800 font-mono"
                    />
                    <ContactLinks phone={formData.repTel} />
                  </div>
                </div>
              </div>

              <div className="text-xs">
                <label className="text-slate-500 block mb-1">Email pour envoi de la signature électronique</label>
                <div className="flex items-center gap-1.5">
                  <input
                    type="email"
                    value={formData.repMail}
                    onChange={(e) => handleFieldChange('repMail', e.target.value)}
                    className="w-full px-3 py-1.5 border border-slate-200 rounded text-slate-800"
                  />
                  <ContactLinks email={formData.repMail} />
                </div>
              </div>
            </div>
          )}

          {/* TAB 2: CHORAGE & HONORAIRES */}
          {activeTab === 'hono' && (
            <div className="space-y-5">
              <div className="bg-slate-50 border border-slate-200 p-4 rounded-xl flex items-center justify-between gap-4">
                <div>
                  <span className="text-xs text-slate-500 block">Composantes de chiffrage</span>
                  <span className="text-sm font-bold text-slate-900">
                    Calcul automatique de la mensualité TTC lissée sur 12 mois
                  </span>
                </div>
                <div className="text-right">
                  <span className="text-xs text-slate-500 block">Mensualité</span>
                  <span className="text-xl font-bold font-mono text-blue-700">
                    {formatEuro(formData.ttcMois)} / mois
                  </span>
                </div>
              </div>

              {/* 3 variables BDD */}
              <div className="grid grid-cols-1 sm:grid-cols-3 gap-3 text-xs">
                <div>
                  <label className="text-slate-600 font-medium block mb-1">Chiffre d'Affaires estimé (€)</label>
                  <input
                    type="number"
                    value={formData.caEstime}
                    onChange={(e) => handleFieldChange('caEstime', parseFloat(e.target.value))}
                    className="w-full px-3 py-2 border border-slate-200 rounded font-mono text-slate-900"
                  />
                </div>

                <div>
                  <label className="text-slate-600 font-medium block mb-1">Effectif salarié</label>
                  <input
                    type="number"
                    value={formData.effectif}
                    onChange={(e) => handleFieldChange('effectif', parseInt(e.target.value, 10))}
                    className="w-full px-3 py-2 border border-slate-200 rounded font-mono text-slate-900"
                  />
                </div>

                <div>
                  <label className="text-slate-600 font-medium block mb-1">Régime de TVA</label>
                  <select
                    value={formData.tva || 'Mensuelle'}
                    onChange={(e) => handleFieldChange('tva', e.target.value)}
                    className="w-full px-3 py-2 border border-slate-200 rounded text-slate-900 bg-white"
                  >
                    <option value="Mensuelle">TVA Mensuelle (dépôt au 5 du mois)</option>
                    <option value="Trimestrielle">TVA Trimestrielle</option>
                    <option value="Franchise">Franchise en base (non assujetti)</option>
                  </select>
                </div>
              </div>

              {/* Honoraires HT & TTC */}
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-4 p-4 bg-blue-50/50 border border-blue-100 rounded-xl text-xs">
                <div>
                  <label className="text-slate-700 font-bold block mb-1">
                    Honoraires forfaitaires HT
                  </label>
                  <div className="relative">
                    <input
                      type="number"
                      value={formData.honoHT}
                      onChange={(e) => handleFieldChange('honoHT', parseFloat(e.target.value))}
                      className="w-full px-3 py-2 bg-white border border-blue-200 rounded font-mono font-bold text-sm text-slate-900"
                    />
                    <span className="absolute right-3 top-2 text-slate-400">€ HT</span>
                  </div>
                  <span className="text-[10px] text-slate-500 mt-1 block">
                    Calcul : 12 × ({formData.ttcMois} € TTC / 1.2)
                  </span>
                </div>

                <div>
                  <label className="text-slate-700 font-bold block mb-1">
                    Mensualité de prélèvement TTC (/ 12)
                  </label>
                  <div className="relative">
                    <input
                      type="number"
                      value={formData.ttcMois}
                      onChange={(e) => handleFieldChange('ttcMois', parseFloat(e.target.value))}
                      className="w-full px-3 py-2 bg-white border border-blue-200 rounded font-mono font-bold text-sm text-blue-700"
                    />
                    <span className="absolute right-3 top-2 text-slate-400">€ TTC / mois</span>
                  </div>
                  <span className="text-[10px] text-slate-500 mt-1 block">
                    Calcul : ({formData.honoHT} € HT × 1.20) ÷ 12 mensualités
                  </span>
                </div>
              </div>

              {/* Missions à cocher */}
              <div className="space-y-3 pt-2">
                <div className="flex items-center justify-between">
                  <h4 className="text-xs font-bold text-slate-800 uppercase tracking-wider">
                    Missions incluses au contrat (4 favorites & options)
                  </h4>
                  <span className="text-xs text-slate-500">
                    {(formData.missionsSelectionnees || []).length} mission(s) retenue(s)
                  </span>
                </div>

                <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                  {missions.map((m) => {
                    const isChecked = (formData.missionsSelectionnees || []).includes(m.id);
                    return (
                      <div
                        key={m.id}
                        onClick={() => toggleMission(m.id)}
                        className={`p-3 rounded-lg border text-xs cursor-pointer transition-all flex items-start gap-3 ${
                          isChecked
                            ? 'bg-blue-50/80 border-blue-300 ring-1 ring-blue-200'
                            : 'bg-white border-slate-200 hover:border-slate-300'
                        }`}
                      >
                        <input
                          type="checkbox"
                          checked={isChecked}
                          onChange={() => {}}
                          className="mt-0.5 rounded text-blue-600 focus:ring-blue-500"
                        />
                        <div className="flex-1">
                          <div className="flex items-center justify-between">
                            <span className="font-semibold text-slate-900">{m.label}</span>
                          </div>
                          <div className="flex items-center justify-between mt-1 text-[11px] text-slate-500">
                            <span>{m.code}</span>
                            <span className="font-mono font-semibold text-slate-700">
                              {formatEuro(m.priceAnnualHT)} / an
                            </span>
                          </div>
                        </div>
                      </div>
                    );
                  })}
                </div>
              </div>
            </div>
          )}

          {/* TAB 3: MANDATS & RENOUVELLEMENTS */}
          {activeTab === 'mandats' && (
            <div className="space-y-5">
              <div className="flex items-center justify-between border-b border-slate-200 pb-3">
                <div>
                  <h3 className="text-sm font-bold text-slate-900">
                    Mandats Juridiques & Fiscaux
                  </h3>
                  <p className="text-xs text-slate-500">
                    Harmonisation des 3 mandats (TDFC, SEPA, INPI) avec détection automatique de changement de RIB.
                  </p>
                </div>
                <button
                  type="button"
                  onClick={onViewMandats}
                  className="px-3 py-1.5 text-xs font-semibold text-blue-700 bg-blue-50 border border-blue-200 rounded-md hover:bg-blue-100 flex items-center gap-1.5"
                >
                  <ExternalLink className="w-3.5 h-3.5" /> Prévisualiser la liasse
                </button>
              </div>

              {/* 1. MANDAT SEPA & COORDONNÉES BANCAIRES */}
              <div className="border border-slate-200 rounded-xl p-4 bg-white space-y-3">
                <div className="flex items-start justify-between gap-3">
                  <div>
                    <span className="text-xs font-bold text-slate-800 flex items-center gap-1.5">
                      <FileCheck className="w-4 h-4 text-blue-600" />
                      Annexe 4 : Mandat SEPA (ICS FR02ZZZ668595)
                    </span>
                    <span className="text-[11px] text-slate-500 block mt-0.5">
                      Dernière validation : {formData.dateMandatSepa || 'Non généré'}
                    </span>
                  </div>

                  {isRibChanged && (
                    <button
                      type="button"
                      onClick={handleRegenerateSepa}
                      className="px-3 py-1 bg-amber-600 hover:bg-amber-700 text-white font-semibold rounded text-xs flex items-center gap-1 shadow-xs"
                    >
                      <RefreshCw className="w-3.5 h-3.5" /> Régénérer SEPA
                    </button>
                  )}
                </div>

                {isRibChanged && (
                  <div className="p-3 bg-amber-50 border border-amber-200 rounded text-xs text-amber-900 flex items-start gap-2">
                    <AlertTriangle className="w-4 h-4 text-amber-600 shrink-0 mt-0.5" />
                    <div>
                      <strong>Changement de compte bancaire détecté !</strong>
                      <p className="text-[11px] mt-0.5">
                        L'IBAN a été modifié. Pour maintenir les prélèvements conformes, cliquez sur « Régénérer SEPA » pour créer le nouvel ordre SEPA.
                      </p>
                    </div>
                  </div>
                )}

                <div className="grid grid-cols-1 sm:grid-cols-2 gap-3 text-xs pt-1">
                  <div>
                    <label className="text-slate-600 font-medium block mb-1">Numéro IBAN</label>
                    <RibField clientId={formData.id} value={formData.iban} onChange={(v) => handleFieldChange('iban', v)} />
                  </div>

                  <div>
                    <label className="text-slate-600 font-medium block mb-1">Code BIC (8 ou 11 car.)</label>
                    <input
                      type="text"
                      value={formData.codeBic}
                      onChange={(e) => handleFieldChange('codeBic', e.target.value.toUpperCase())}
                      placeholder="BNPAFRPP"
                      className="w-full px-3 py-1.5 border border-slate-200 rounded font-mono text-slate-900"
                    />
                  </div>
                </div>

                <div className="grid grid-cols-1 sm:grid-cols-2 gap-3 text-xs">
                  <div>
                    <label className="text-slate-500 block mb-1">Nom de la Banque</label>
                    <input
                      type="text"
                      value={formData.banqueNom}
                      onChange={(e) => handleFieldChange('banqueNom', e.target.value)}
                      placeholder="BNP Paribas..."
                      className="w-full px-3 py-1.5 border border-slate-200 rounded text-slate-800"
                    />
                  </div>
                  <div>
                    <label className="text-slate-500 block mb-1">Jour de prélèvement</label>
                    <input
                      type="text"
                      value={formData.datePrlv}
                      onChange={(e) => handleFieldChange('datePrlv', e.target.value)}
                      placeholder="10 du mois"
                      className="w-full px-3 py-1.5 border border-slate-200 rounded text-slate-800"
                    />
                  </div>
                </div>
              </div>

              {/* 2. MANDAT INPI (12 MOIS & ALERTE À 11 MOIS) */}
              <div className="border border-slate-200 rounded-xl p-4 bg-white space-y-3">
                <div className="flex items-start justify-between gap-3">
                  <div>
                    <span className="text-xs font-bold text-slate-800 flex items-center gap-1.5">
                      <FileCheck className="w-4 h-4 text-emerald-600" />
                      Annexe 5 : Mandat Guichet Unique INPI (12 mois)
                    </span>
                    <span className="text-[11px] text-slate-500 block mt-0.5">
                      Donne pouvoir à Farid MOROUCHE, Président de SAS Q3 EXPERTISE.
                    </span>
                  </div>

                  <button
                    type="button"
                    onClick={handleRenewInpi}
                    className="px-3 py-1 bg-blue-600 hover:bg-blue-700 text-white font-semibold rounded text-xs flex items-center gap-1"
                  >
                    <RefreshCw className="w-3.5 h-3.5" /> Renouveler (12 mois)
                  </button>
                </div>

                {inpiStatus && (
                  <div
                    className={`p-3 rounded-lg text-xs flex items-center justify-between gap-3 ${
                      inpiStatus.isExpired
                        ? 'bg-red-50 border border-red-200 text-red-900'
                        : inpiStatus.needsAlert11Mois
                        ? 'bg-orange-50 border border-orange-200 text-orange-900'
                        : 'bg-emerald-50 border border-emerald-200 text-emerald-900'
                    }`}
                  >
                    <div className="flex items-center gap-2">
                      <AlertTriangle className="w-4 h-4 shrink-0" />
                      <span>
                        {inpiStatus.isExpired
                          ? 'Mandat INPI expiré ! Le renouvellement annuel est obligatoire pour continuer les formalités.'
                          : inpiStatus.needsAlert11Mois
                          ? `Alerte 11 mois : expire dans ${inpiStatus.daysLeft} jours (le ${inpiStatus.dateExpiration}).`
                          : `Mandat actif : expire dans ${inpiStatus.daysLeft} jours (le ${inpiStatus.dateExpiration}).`}
                      </span>
                    </div>
                  </div>
                )}

                <div className="grid grid-cols-2 gap-3 text-xs pt-1">
                  <div>
                    <label className="text-slate-500 block mb-1">Date d'effet du mandat INPI</label>
                    <input
                      type="date"
                      value={formData.dateMandatInpi}
                      onChange={(e) => handleFieldChange('dateMandatInpi', e.target.value)}
                      className="w-full px-3 py-1.5 border border-slate-200 rounded font-mono text-slate-800"
                    />
                  </div>
                  <div>
                    <label className="text-slate-500 block mb-1">Qualité validée</label>
                    <input
                      type="text"
                      readOnly
                      value="Représentant légal (validé)"
                      className="w-full px-3 py-1.5 bg-slate-50 border border-slate-200 rounded text-slate-700 font-semibold"
                    />
                  </div>
                </div>
              </div>

              {/* 3. MANDAT TDFC */}
              <div className="border border-slate-200 rounded-xl p-4 bg-white space-y-2">
                <div className="flex items-center justify-between">
                  <span className="text-xs font-bold text-slate-800 flex items-center gap-1.5">
                    <FileCheck className="w-4 h-4 text-indigo-600" />
                    Annexe 3 : Mandat TDFC (impots.gouv.fr)
                  </span>
                  <span className="text-[11px] text-emerald-600 font-semibold bg-emerald-50 px-2 py-0.5 rounded border border-emerald-200">
                    Mandat Permanent
                  </span>
                </div>
                <p className="text-[11px] text-slate-500">
                  Délégation EDI-TVA, CFE, IS et télétransmission des déclarations fiscales. Ne nécessite aucun renouvellement annuel sauf révocation expresse.
                </p>
              </div>
            </div>
          )}

          {/* TAB 4: APPEL & RENDEZ-VOUS */}
          {activeTab === 'appel' && (
            <div className="space-y-4">
              <div className="flex items-center justify-between border-b border-slate-100 pb-2">
                <h3 className="text-sm font-bold text-slate-900">
                  Notes d'Appel & Synthèse Commerciale
                </h3>
                <button
                  type="button"
                  onClick={() => handleCopyPrompt('appel')}
                  className="px-2.5 py-1 text-xs font-semibold text-slate-700 bg-slate-100 hover:bg-slate-200 rounded flex items-center gap-1"
                >
                  <Copy className="w-3.5 h-3.5" /> Copier consigne (Claude / ChatGPT)
                </button>
              </div>

              {copiedMsg && (
                <div className="p-2 bg-emerald-50 border border-emerald-200 text-emerald-800 text-xs rounded font-medium">
                  ✓ {copiedMsg}
                </div>
              )}

              <div className="text-xs">
                <label className="text-slate-500 block mb-1">Notes brutes de l'appel</label>
                <textarea
                  value={formData.callNotes || ''}
                  onChange={(e) => handleFieldChange('callNotes', e.target.value)}
                  rows={3}
                  className="w-full p-2.5 border border-slate-200 rounded text-slate-800 text-xs"
                  placeholder="Besoins exprimés, activité, volume de paie, souhaits du dirigeant..."
                />
              </div>

              <div className="text-xs">
                <label className="text-slate-500 block mb-1">Synthèse structurée de l'appel</label>
                <textarea
                  value={formData.callSynthese || ''}
                  onChange={(e) => handleFieldChange('callSynthese', e.target.value)}
                  rows={4}
                  className="w-full p-2.5 border border-slate-200 rounded text-slate-800 font-mono text-xs bg-slate-50"
                  placeholder="Synthèse formatée pour l'expert..."
                />
              </div>

              <h3 className="text-sm font-bold text-slate-900 border-b border-slate-100 pb-2 pt-2">
                Planification du Rendez-vous
              </h3>

              <div className="grid grid-cols-1 sm:grid-cols-3 gap-3 text-xs">
                <div>
                  <label className="text-slate-500 block mb-1">Date du RDV</label>
                  <input
                    type="date"
                    value={formData.rdvDate || ''}
                    onChange={(e) => handleFieldChange('rdvDate', e.target.value)}
                    className="w-full px-3 py-1.5 border border-slate-200 rounded font-mono text-slate-800"
                  />
                </div>
                <div>
                  <label className="text-slate-500 block mb-1">Heure</label>
                  <select
                    value={HOUR_SLOTS.find((sl) => sameHour(sl.id, formData.rdvHour))?.id || ''}
                    onChange={(e) => handleFieldChange('rdvHour', e.target.value)}
                    className="w-full px-3 py-1.5 border border-slate-200 rounded text-slate-800 bg-white"
                  >
                    <option value="">— Choisir —</option>
                    {HOUR_SLOTS.map((sl) => (
                      <option key={sl.id} value={sl.id}>
                        {slotLabel(sl.id)}
                      </option>
                    ))}
                  </select>
                </div>
                <div>
                  <label className="text-slate-500 block mb-1">Lien Teams (Visioconférence)</label>
                  <input
                    type="text"
                    value={formData.rdvTeamsLink || ''}
                    onChange={(e) => handleFieldChange('rdvTeamsLink', e.target.value)}
                    placeholder="https://teams.microsoft.com/..."
                    className="w-full px-3 py-1.5 border border-slate-200 rounded text-slate-800"
                  />
                </div>
              </div>

              <div className="text-xs">
                <div className="flex items-center justify-between mb-1">
                  <label className="text-slate-500">Compte rendu du rendez-vous & accords</label>
                  <button
                    type="button"
                    onClick={() => handleCopyPrompt('rdv')}
                    className="text-blue-600 hover:underline flex items-center gap-1"
                  >
                    <Copy className="w-3 h-3" /> Copier prompt CR
                  </button>
                </div>
                <textarea
                  value={formData.rdvCompteRendu || ''}
                  onChange={(e) => handleFieldChange('rdvCompteRendu', e.target.value)}
                  rows={3}
                  className="w-full p-2.5 border border-slate-200 rounded text-slate-800 text-xs"
                  placeholder="Décisions prises, acceptation de l'engagement de dépôt au 5 du mois..."
                />
              </div>
            </div>
          )}

          {/* TAB 5: DOSSIER NAS & ARBORESCENCE PERMANENTE */}
          {activeTab === 'nas' && (
            <div className="space-y-5">
              {/* Composant Arborescence Officielle Q3 : 0 - Dossier permanent (A-H), 1 - Général, 2 - Contrôle */}
              <ArborescenceDossierPermanent client={formData} />

              {/* Indicateurs Pennylane (DÉMO) */}
              <div className="border border-indigo-200 rounded-xl p-4 bg-indigo-50/40 space-y-3">
                <div className="flex items-center justify-between">
                  <span className="text-xs font-bold text-indigo-950 flex items-center gap-2">
                    <FolderOpen className="w-4 h-4 text-indigo-600" />
                    Indicateurs Comptables Pennylane
                  </span>
                  <span className="text-[10px] font-bold uppercase bg-amber-200 text-amber-900 px-2 py-0.5 rounded">
                    DÉMO
                  </span>
                </div>

                <div className="grid grid-cols-3 gap-3 text-xs">
                  <div className="bg-white p-3 rounded border border-indigo-100 text-center">
                    <span className="text-[10px] text-slate-500 block">Transactions à justifier</span>
                    <span className="text-lg font-bold font-mono text-amber-600">
                      {formData.pennylaneDemo?.transactionsAJustifier ?? 0}
                    </span>
                  </div>

                  <div className="bg-white p-3 rounded border border-indigo-100 text-center">
                    <span className="text-[10px] text-slate-500 block">Factures d'achat en attente</span>
                    <span className="text-lg font-bold font-mono text-blue-600">
                      {formData.pennylaneDemo?.facturesEnAttente ?? 0}
                    </span>
                  </div>

                  <div className="bg-white p-3 rounded border border-indigo-100 text-center">
                    <span className="text-[10px] text-slate-500 block">Dépôt TVA au fil de l'eau</span>
                    <span className="text-xs font-semibold text-emerald-700 block mt-1">
                      Conforme (5 du mois)
                    </span>
                  </div>
                </div>

                <p className="text-[11px] text-indigo-800/80 italic">
                  Ces indicateurs sont en mode démonstration jusqu'à l'activation de la clé API Pennylane du cabinet.
                </p>
              </div>

              {/* Historique des étapes */}
              <div className="border border-slate-200 rounded-xl p-4 bg-white space-y-2">
                <span className="text-xs font-bold text-slate-800 block">
                  Journal des Actions & Horodatage
                </span>
                <div className="space-y-1.5 max-h-40 overflow-y-auto">
                  {(formData.historique || []).map((h, i) => (
                    <div key={i} className="text-xs flex items-start gap-2 text-slate-600">
                      <span className="text-[10px] font-mono text-slate-400 shrink-0">{h.at}</span>
                      <span>{h.msg}</span>
                    </div>
                  ))}
                </div>
              </div>
            </div>
          )}

          {/* TAB 7: CONFORMITÉ & CONTRÔLE DOCUMENTAIRE */}
          {activeTab === 'conformite' && (
            <ClientComplianceTab
              client={formData}
              documents={documents}
              onUpdateDocuments={onUpdateDocuments || (() => {})}
              collaborateurNom={formData.collaborateur || 'M. DHAINAUT'}
            />
          )}
        </div>

        {/* Drawer Footer with Stage progression */}
        <div className="p-4 border-t border-slate-200 bg-slate-50 flex items-center justify-between gap-3">
          <div className="flex items-center gap-2">
            {formData.stage > 0 && (
              <button
                type="button"
                onClick={() => onAdvanceStage(formData.stage - 1)}
                className="px-3 py-1.5 text-xs text-slate-600 bg-white border border-slate-200 rounded hover:bg-slate-100 flex items-center gap-1 font-medium"
              >
                <ChevronLeft className="w-3.5 h-3.5" /> Étape précédente
              </button>
            )}
            <span className="text-xs text-slate-500">
              Étape actuelle : <strong className="text-slate-800">{formData.stage} / 9</strong>
            </span>
          </div>

          <div className="flex items-center gap-2">
            {formData.stage < 9 && (
              <button
                type="button"
                onClick={() => onAdvanceStage(formData.stage + 1)}
                className="px-3 py-1.5 text-xs font-semibold text-white bg-blue-600 hover:bg-blue-700 rounded flex items-center gap-1"
              >
                <span>Avancer à l'étape suivante</span>
                <ArrowRight className="w-3.5 h-3.5" />
              </button>
            )}
            <button
              type="button"
              onClick={handleSaveAndClose}
              className="px-4 py-1.5 text-xs font-semibold text-slate-700 bg-white border border-slate-300 hover:bg-slate-100 rounded"
            >
              Fermer
            </button>
          </div>
        </div>
      </div>
    </div>
  );
};
