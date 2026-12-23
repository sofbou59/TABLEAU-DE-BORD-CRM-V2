import React, { useState, useEffect, useRef } from 'react';
import { POLE_ORDER, getPoleLabel as poleLabel, getPoleName } from '../utils/poles';
import { MissionItem, MissionPole, ProspectClient } from '../types';
import { Settings, Mail, Video, FileCheck, Plus, Trash2, Check, Sparkles, RotateCcw, FolderPlus, Globe, Search } from 'lucide-react';
import {
  CabinetAdvancedSettings,
  getStoredAdvancedSettings,
  saveStoredAdvancedSettings,
  DEFAULT_ADVANCED_SETTINGS,
} from '../utils/cabinetSettingsStorage';
import {
  PieceDemandeeConfig,
  getStoredPiecesDemandees,
  saveStoredPiecesDemandees,
  poleOfPiece,
  familleOfPiece,
} from '../utils/piecesConfig';
import { UserProfile, USERS_LIST, getStoredTeamList } from '../utils/userSession';
import { getEspace, getServerIdentity } from '../serverSync';
import { SignatureSettingsPanel } from './SignatureSettingsPanel';
import { AccountsPanel } from './AccountsPanel';
import { PennylaneStatusPanel } from './PennylaneStatusPanel';
import { KeyyoSettingsPanel } from './KeyyoSettingsPanel';
import { NasStructurePanel } from './NasStructurePanel';
import { DroitsDossiersPanel } from './DroitsDossiersPanel';
import { SecuritePanel } from './SecuritePanel';
import { IaSettingsPanel } from './IaSettingsPanel';
import { InpiSettingsPanel } from './InpiSettingsPanel';
import { RelanceCloturePanel } from './RelanceCloturePanel';
import { TempsFacturationSettingsPanel } from './TempsFacturationSettingsPanel';
import { SitesSettingsPanel } from './SitesSettingsPanel';
import { MandatsViewer } from './MandatsViewer';
import { useComptes } from './CompteAccesMini';
import { EquipeSettingsPanel } from './EquipeSettingsPanel';
import { AudioSettingsPanel } from './AudioSettingsPanel';
import { PolesSettingsPanel } from './PolesSettingsPanel';
import { AgendaSettingsPanel } from './AgendaSettingsPanel';
import { RemiseAZeroPanel } from './RemiseAZeroPanel';
import { OutlookConnexionPanel } from './OutlookConnexionPanel';
import { JuridiqueSettingsPanel } from './JuridiqueSettingsPanel';
import { WordTemplatesPanel } from './WordTemplatesPanel';
import { LmTypesPanel } from './LmTypesPanel';
import { CustomEmailTemplatesPanel } from './CustomEmailTemplatesPanel';
import { isOutlookSendConfigured } from '../utils/outlookMail';

interface CabinetSettingsViewProps {
  prospects?: ProspectClient[];
  onUpdateProspect?: (p: ProspectClient) => void;
  missions: MissionItem[];
  onUpdateMissions: (missions: MissionItem[]) => void;
  /** Archive du code source (déplacée du menu vers les paramètres) */
}

/** Familles de paramètres : connexions (API), documents & prestations, communication, équipe & sécurité, IA. */

const PARAM_FAMILLES: { id: string; label: string; couleur: string; tabs: [string, string][] }[] = [
  {
    id: 'api',
    label: 'Connexions & API',
    couleur: 'bg-cyan-700',
    tabs: [
      ['outlook', 'Outlook & Power Automate'],
      ['teams', 'Teams, Visio & Keyyo'],
      ['nas_bdd', 'NAS & BDD'],
      ['pennylane', 'Pennylane'],
      ['temps', 'Facturation & Silae'],
      ['sites', 'Sites internet'],
      ['agendas', 'Agendas partagés'],
      ['inpi', 'AGO & INPI'],
    ],
  },
  {
    id: 'docs',
    label: 'Documents & prestations',
    couleur: 'bg-amber-600',
    tabs: [
      ['pieces', 'Pièces demandées'],
      ['poles', 'Grille des prestations'],
      ['juridique', 'Opérations juridiques'],
      ['modeles', 'Lettres de mission & modèles Word'],
      ['mandats_client', 'Mandats & LM d’un client'],
      ['relance', 'Relance avant clôture'],
    ],
  },
  {
    id: 'com',
    label: 'Communication',
    couleur: 'bg-indigo-600',
    tabs: [
      ['emails', 'Modèles d’e-mails'],
      ['signature', 'Logo & signature'],
      ['audio', 'Micro & transcription'],
    ],
  },
  {
    id: 'equipe',
    label: 'Équipe & sécurité',
    couleur: 'bg-emerald-700',
    tabs: [
      ['equipe', 'Équipe & collaborateurs'],
      ['comptes', 'Comptes d’accès & droits'],
      ['securite', 'Sécurité & journal d’audit'],
    ],
  },
  { id: 'ia', label: 'Intelligence artificielle', couleur: 'bg-violet-700', tabs: [['ia', 'IA, clés & consignes']] },
];

const PARAM_TUTOS: Record<string, string[]> = {
  outlook: ['Créez une application dans le portail Azure (Microsoft Entra) et copiez son identifiant client ici.', 'Cliquez « Enregistrer & connecter mon compte Outlook » (en bas de cette page).', 'Les e-mails, contacts et réunions Teams partent alors depuis cette boîte.'],
  teams: ['Teams : la réunion se crée par Outlook (compte Microsoft 365 avec Teams).', 'Keyyo : choisissez l’appel d’un clic (application du poste ou adresse Keyyo).', 'Appels entrants : copiez l’adresse proposée dans Keyyo Manager › ligne › Paramètres avancés › CTI › API serveur › URL de notification.'],
  nas_bdd: ['Indiquez le dossier du NAS monté sur le serveur (Q3 et Q3 Social).', 'Cliquez « Tester » : un vrai fichier est écrit puis supprimé.', 'Importez la BDD (Excel) pour reprendre les anciens dossiers.'],
  agendas: ['Dans Outlook : Paramètres › Calendrier › Calendriers partagés › Publier un calendrier › lien ICS.', 'Collez le lien ici, un par salarié et par ressource (salle de réception…).', 'Chacun voit son agenda par défaut et coche ceux des autres dans le menu « Agenda ».'],
  pennylane: ['Demandez à Pennylane l’« API Groupe » et sa documentation.', 'Recopiez l’adresse, les chemins et le modèle de requête.', 'Enregistrez le jeton (chiffré) puis « Tester la connexion ».'],
  temps: ['Facturation : jeton du compte Pennylane du cabinet + modèle de facture (documentation Pennylane).', 'Silae : adresse, clé et chemins de la documentation API Silae, puis « Tester ».'],
  sites: ['Ajoutez le site (nom + adresse https).', 'Cliquez « Formulaire à coller » et collez-le dans une page de votre site (bloc HTML).', 'Chaque demande crée une fiche prospect et un ticket pour l’expert.'],
  juridique: ['Les opérations proposées sont les prestations de la grille (pôle juridique ; contrats et avenants pour Q3 Social).', 'Ouvrez une opération pour adapter ses étapes et ses pièces (une par ligne).', 'Enregistrez : les nouvelles opérations reprennent ces listes.'],
  inpi: ['Saisissez l’identifiant du compte INPI du cabinet (mot de passe chiffré).', 'Cliquez « Tester » pour vérifier la connexion.'],
  pieces: ['Ajoutez, modifiez ou supprimez les pièces demandées aux clients.', 'Choisissez la famille (pôle) et l’usage : entrée en relation ou préparation des comptes.', 'Cochez « obligatoire » pour les pièces indispensables.'],
  poles: ['Modifiez intitulés, descriptions et prix des missions des 4 pôles.', 'Les missions cochées sur une fiche calculent les honoraires.', 'Import / export Excel possible.'],
  modeles: ['Déposez le fichier Word de la lettre de mission du cabinet (publipostage BDD).', 'Créez des types de LM (ex. soumis / non soumis à TVA).', 'Le fichier est utilisé tel quel : seuls les champs de fusion sont remplis.'],
  mandats_client: ['Choisissez le client.', 'Générez la lettre complète ou une seule partie (mandat INPI, SEPA, TDFC…).', 'Envoyez en signature Yousign ; les dates des mandats se mettent à jour à la signature.'],
  relance: ['Réglez le délai (15 jours avant la clôture par défaut) et le texte de l’e-mail.', 'Cochez les pièces demandées (une dizaine suffit) ou créez-en.', 'Chaque jour, les relances préparées arrivent dans « E-mails à envoyer ».'],
  emails: ['Modifiez l’objet et le texte de chaque e-mail type.', 'Insérez les variables ({RAISON_SOCIALE}, {REPRESENTANT}…) d’un clic.'],
  signature: ['Déposez le logo et complétez la signature de chaque collaborateur.'],
  audio: ['Testez le micro du poste et réglez la transcription des appels (information RGPD).'],
  equipe: ['Ajoutez chaque collaborateur (nom, poste, e-mail, téléphone).', 'Les collaborateurs apparaissent dans les listes (tickets, dossiers, temps).'],
  comptes: ['Créez un compte de connexion par personne (lien d’activation envoyé).', 'Cochez « Admin » pour les personnes qui gèrent les paramètres.', 'Attribuez les dossiers (fixe / suppléant) dans « Droits par dossier ».'],
  securite: ['Réglez la déconnexion après inactivité.', 'Consultez le journal d’audit (connexions, affichages de RIB, envois…).'],
  ia: ['Choisissez l’IA principale (Claude ou ChatGPT), collez la clé (chiffrée) puis « Tester ».', 'Ajoutez d’autres IA si besoin (Mistral, Gemini…) et choisissez l’IA de chaque tâche.', 'Adaptez les consignes (prompts) si vous le souhaitez.'],
};

export const CabinetSettingsView: React.FC<CabinetSettingsViewProps> = ({
  prospects = [],
  onUpdateProspect,
  missions,
  onUpdateMissions,
}) => {
  const [mandatsClientId, setMandatsClientId] = useState<number | undefined>(undefined);
  // Sous-onglets Q3 Expertise / Q3 Social (logos & signature, équipe, modèles d'e-mails)
  // Un espace = une structure : ses réglages sont ceux de sa structure (plus de choix Q3 / Q3 Social ici)
  const entite: 'compta' | 'social' = getEspace().structure === 'social' ? 'social' : 'compta';
  const comptes = useComptes();
  const [activeTab, setActiveTab] = useState<
    'outlook' | 'nas_bdd' | 'pennylane' | 'teams' | 'pieces' | 'emails' | 'audio' | 'poles' | 'equipe' | 'signature' | 'comptes' | 'modeles' | 'securite' | 'ia' | 'relance' | 'inpi' | 'temps' | 'sites' | 'agendas' | 'mandats_client' | 'juridique'
  >(() => ((getServerIdentity()?.pendingPasswordRequests || 0) > 0 ? 'comptes' : 'signature'));

  // Paramètres avancés du cabinet
  const [settings, setSettings] = useState<CabinetAdvancedSettings>(() => getStoredAdvancedSettings());
  const [saveSuccessMsg, setSaveSuccessMsg] = useState<string | null>(null);

  // Pièces demandées éditables
  const [piecesList, setPiecesList] = useState<PieceDemandeeConfig[]>(() => getStoredPiecesDemandees());
  const [newPieceForm, setNewPieceForm] = useState<Partial<PieceDemandeeConfig>>({
    label: '',
    category: 'compta',
    detail: '',
    mandatory: true,
  });
  const [newPieceModalOpen, setNewPieceModalOpen] = useState(false);

  // Équipe & Collaborateurs
  const [team, setTeam] = useState<UserProfile[]>(() => getStoredTeamList());
  const [outlookTestLoading, setOutlookTestLoading] = useState(false);
  const [outlookTestResult, setOutlookTestResult] = useState<string | null>(null);

  // Test Pennylane


  // Test Audio & Micro
  const [isTestingMic, setIsTestingMic] = useState(false);
  const [micVolume, setMicVolume] = useState<number>(0);
  const audioContextRef = useRef<AudioContext | null>(null);
  const mediaStreamRef = useRef<MediaStream | null>(null);
  const recognitionRef = useRef<any>(null);
  useEffect(() => {
    return () => {
      stopMicTest();
    };
  }, []);

  const showSaveSuccess = (msg: string = 'Paramètres enregistrés avec succès !') => {
    setSaveSuccessMsg(msg);
    setTimeout(() => setSaveSuccessMsg(null), 3000);
  };

  const handleSaveSettings = () => {
    saveStoredAdvancedSettings(settings);
    showSaveSuccess();
  };

  // 1. & 2. Vérification réelle des liaisons (aucun résultat simulé)
  const fetchCapabilities = async () => {
    const r = await fetch('/api/onboarding/capabilities', { credentials: 'same-origin' });
    if (!r.ok) throw new Error(`Erreur ${r.status}`);
    return (await r.json()) as { nas: boolean; nasSocial: boolean; pennylane: boolean };
  };

  const handleTestPowerAutomateFlux = async () => {
    setOutlookTestLoading(true);
    setOutlookTestResult(null);
    try {
      const caps = await fetchCapabilities();
      const outlook = isOutlookSendConfigured();
      setOutlookTestResult(
        `${outlook ? '✓ Outlook relié (ID d’application saisi) : contact et dossier « N° - NOM » créés à la signature de la LM.' : '✗ Outlook non relié : saisissez l’ID d’application ci-dessous (Envoi en un clic par Outlook).'} ` +
          `${caps.pennylane ? '✓ Flux Pennylane configuré sur le serveur.' : '✗ Flux Pennylane non configuré (PENNYLANE_WEBHOOK_URL dans le fichier .env du serveur).'}`,
      );
    } catch (e: any) {
      setOutlookTestResult(`Vérification impossible : ${e.message}`);
    } finally {
      setOutlookTestLoading(false);
    }
  };


  // 3. Test Pennylane API
  // 4. Gestion des Pièces Demandées
  const handleAddPiece = () => {
    if (!newPieceForm.label || !newPieceForm.detail) {
      alert("Veuillez renseigner le nom de la pièce et son détail.");
      return;
    }
    const newId = `piece_custom_${Date.now()}`;
    const newPiece: PieceDemandeeConfig = {
      id: newId,
      label: newPieceForm.label,
      category: (newPieceForm.category as any) || 'compta',
      pole: newPieceForm.pole || (newPieceForm.category === 'social' ? 'social' : 'presentation_comptes'),
      categoryLabel: getPoleName(newPieceForm.pole || (newPieceForm.category === 'social' ? 'social' : 'presentation_comptes')),
      detail: newPieceForm.detail,
      mandatory: Boolean(newPieceForm.mandatory),
      contexte: newPieceForm.contexte || 'entree',
      isCustom: true,
    };
    const updated = [...piecesList, newPiece];
    setPiecesList(updated);
    saveStoredPiecesDemandees(updated);
    setNewPieceModalOpen(false);
    setNewPieceForm({ label: '', category: 'compta', detail: '', mandatory: true });
    showSaveSuccess("Nouvelle pièce justificative ajoutée au catalogue !");
  };

  const [pieceSearch, setPieceSearch] = useState('');
  const [pieceFamily, setPieceFamily] = useState('');
  const [pieceUsage, setPieceUsage] = useState<'' | 'entree' | 'cloture'>('');
  // 4 familles = les 4 pôles métiers (renommer un pôle renomme la famille partout)
  const pieceFamilies = POLE_ORDER;
  const normalize = (v: string) => v.normalize('NFD').replace(/[\u0300-\u036f]/g, '').toLowerCase();
  const visiblePieces = piecesList.filter(
    (p) =>
      (!pieceFamily || poleOfPiece(p) === pieceFamily) &&
      (!pieceUsage || (p.contexte || 'entree') === pieceUsage) &&
      (!pieceSearch.trim() || normalize(`${p.label} ${p.detail} ${familleOfPiece(p)}`).includes(normalize(pieceSearch.trim()))),
  );

  const handleDeletePiece = (id: string) => {
    const updated = piecesList.filter((p) => p.id !== id);
    setPiecesList(updated);
    saveStoredPiecesDemandees(updated);
    showSaveSuccess("Pièce retirée du catalogue.");
  };

  const handleTogglePieceMandatory = (id: string) => {
    const updated = piecesList.map((p) => (p.id === id ? { ...p, mandatory: !p.mandatory } : p));
    setPiecesList(updated);
    saveStoredPiecesDemandees(updated);
  };

  // 5. Test Audio & Micro
  const virtualTestTimerRef = useRef<any>(null);

  const stopMicTest = () => {
    if (virtualTestTimerRef.current) {
      clearInterval(virtualTestTimerRef.current);
      virtualTestTimerRef.current = null;
    }
    if (mediaStreamRef.current) {
      mediaStreamRef.current.getTracks().forEach((t) => t.stop());
      mediaStreamRef.current = null;
    }
    if (audioContextRef.current) {
      try {
        audioContextRef.current.close();
      } catch (e) {}
      audioContextRef.current = null;
    }
    if (recognitionRef.current) {
      try {
        recognitionRef.current.stop();
      } catch (e) {}
      recognitionRef.current = null;
    }
    setIsTestingMic(false);
    setMicVolume(0);
  };

  const getPoleLabel = (pole: MissionPole) => poleLabel(pole);


  return (
    <div className="space-y-6 text-slate-800">
      {/* Header Général */}
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4 bg-[#0a182d] text-white p-6 rounded-2xl shadow-md border border-[#1d3557]">
        <div>
          <div className="flex items-center gap-2">
            <Settings className="w-6 h-6 text-cyan-400" />
            <h2 className="text-xl font-bold tracking-tight">
              Paramètres — {getEspace().nom}
            </h2>
          </div>
          <p className="text-slate-300 text-xs mt-1">
            Connexions, documents et prestations par pôle, communication, équipe et sécurité, intelligence artificielle.
          </p>
        </div>

        <div className="flex items-center gap-3">
          {saveSuccessMsg && (
            <span className="text-xs font-semibold text-emerald-400 bg-emerald-950/80 px-3 py-1.5 rounded-lg border border-emerald-700/60 flex items-center gap-1.5 animate-in fade-in">
              <Check className="w-3.5 h-3.5" /> {saveSuccessMsg}
            </span>
          )}
          <button
            onClick={handleSaveSettings}
            className="px-5 py-2.5 bg-blue-600 hover:bg-blue-700 text-white font-bold text-xs rounded-xl shadow-md transition-all hover:scale-[1.02] flex items-center gap-2"
          >
            <Check className="w-4 h-4" />
            <span>Enregistrer tous les paramètres</span>
          </button>
        </div>
      </div>

      {/* Paramètres rangés par famille, puis par rubrique, avec un mode d'emploi court pour chaque réglage */}
      {(() => {
        // Rubriques propres à chaque espace : pas de bilan ni d'AGO en paie, pas de juridique ni de relance en conseil
        const st = getEspace().structure;
        const masque = st === 'social' ? ['relance', 'inpi'] : st === 'conseil' ? ['relance', 'juridique', 'inpi'] : [];
        const familles = PARAM_FAMILLES.map((f) => ({
          ...f,
          tabs: f.tabs.filter(([id]) => !masque.includes(id)).map(([id, l]) => [id, st === 'social' && id === 'juridique' ? 'Contrats & avenants' : l] as [string, string]),
        }));
        const fam = familles.find((f) => f.tabs.some((t) => t[0] === activeTab)) || familles[0];
        return (
          <div className="space-y-2 text-xs">
            <div className="flex flex-wrap gap-2">
              {familles.map((f) => (
                <button
                  key={f.id}
                  onClick={() => setActiveTab(f.tabs[0][0] as any)}
                  className={`px-4 py-2 rounded-xl font-bold ${fam.id === f.id ? `${f.couleur} text-white shadow` : 'bg-white border border-slate-200 text-slate-700 hover:bg-slate-100'}`}
                >
                  {f.label}
                </button>
              ))}
            </div>
            <div className="flex flex-wrap gap-1.5 border-b border-slate-200 pb-2">
              {fam.tabs.map(([id, label]) => (
                <button
                  key={id}
                  onClick={() => setActiveTab(id as any)}
                  className={`px-3 py-1.5 rounded-lg font-semibold ${activeTab === id ? 'bg-[#152a4a] text-white' : 'bg-white border border-slate-200 text-slate-700 hover:bg-slate-100'}`}
                >
                  {label}
                </button>
              ))}
            </div>
            {PARAM_TUTOS[activeTab] && (
              <details className="p-3 rounded-xl bg-amber-50 border border-amber-200" open>
                <summary className="font-bold cursor-pointer text-amber-900">Mode d’emploi</summary>
                <ol className="list-decimal pl-5 mt-1 space-y-0.5 text-amber-900">
                  {PARAM_TUTOS[activeTab].map((l, i) => (
                    <li key={i}>{l}</li>
                  ))}
                </ol>
              </details>
            )}
          </div>
        );
      })()}

      <p className="text-[11px] text-slate-500">Réglages de l’espace {getEspace().nom} uniquement : chaque structure a son propre espace et ses propres réglages.</p>

      {activeTab === 'modeles' && (
        <div className="space-y-6">
          <LmTypesPanel />
          <WordTemplatesPanel />
        </div>
      )}

      {activeTab === 'comptes' && (
        <div className="space-y-6">
          <AccountsPanel
            team={team}
            currentUser={team.find((u) => u.id === getServerIdentity()?.profileId) || USERS_LIST.find((u) => u.id === getServerIdentity()?.profileId)}
          />
          {onUpdateProspect && <DroitsDossiersPanel prospects={prospects} team={team} onUpdate={onUpdateProspect} />}
        </div>
      )}

      {activeTab === 'securite' && (
        <div className="space-y-4">
          <SecuritePanel />
          <RemiseAZeroPanel />
        </div>
      )}
      {activeTab === 'ia' && <IaSettingsPanel />}
      {activeTab === 'inpi' && <InpiSettingsPanel key={entite} entite={entite} />}
      {activeTab === 'temps' && <TempsFacturationSettingsPanel key={entite} entite={entite} />}
      {activeTab === 'agendas' && <AgendaSettingsPanel />}
      {activeTab === 'juridique' && <JuridiqueSettingsPanel settings={settings} setSettings={setSettings} showSaveSuccess={showSaveSuccess} />}
      {activeTab === 'sites' && <SitesSettingsPanel key={entite} entite={entite} />}
      {activeTab === 'mandats_client' && (
        <div className="space-y-3 text-xs">
          <select value={mandatsClientId ?? ''} onChange={(e) => setMandatsClientId(e.target.value ? Number(e.target.value) : undefined)} className="p-2 border border-slate-300 rounded-lg min-w-[320px]">
            <option value="">— Choisir un client ou un prospect —</option>
            {[...prospects]
              .filter((p) => p.statut !== 'PERDU')
              .sort((a, b) => (a.raisonSociale || '').localeCompare(b.raisonSociale || ''))
              .map((p) => (
                <option key={p.id} value={p.id}>
                  {[p.numClient, [p.forme, p.raisonSociale].filter(Boolean).join(' ') || p.repNom].filter(Boolean).join(' · ')}
                </option>
              ))}
          </select>
          {(() => {
            const c = prospects.find((p) => p.id === mandatsClientId);
            return c ? <MandatsViewer client={c} onUpdateClient={onUpdateProspect} /> : null;
          })()}
        </div>
      )}
      {activeTab === 'relance' && (
        <RelanceCloturePanel
          settings={settings}
          pieces={piecesList}
          onPiecesChange={(updated) => {
            setPiecesList(updated);
            saveStoredPiecesDemandees(updated);
          }}
          onSave={(next) => {
            setSettings(next);
            saveStoredAdvancedSettings(next);
            showSaveSuccess('Relance avant clôture enregistrée.');
          }}
        />
      )}

      {activeTab === 'signature' && (
        <SignatureSettingsPanel
          key={entite}
          structure={entite}
          settings={settings}
          onChange={setSettings}
          onSave={() => {
            saveStoredAdvancedSettings(settings);
            showSaveSuccess('Signature enregistrée : elle s’applique à tous les e-mails.');
          }}
          previewUser={
            team.find((u) => u.id === getServerIdentity()?.profileId) ||
            USERS_LIST.find((u) => u.id === getServerIdentity()?.profileId) ||
            team[0] ||
            USERS_LIST[0]
          }
        />
      )}

      {/* ========================================================= */}
      {/* 1. OUTLOOK & POWER AUTOMATE                               */}
      {/* ========================================================= */}
      {activeTab === 'outlook' && (
        <div className="bg-white border border-slate-200 rounded-2xl p-6 shadow-2xs space-y-6 text-xs">
          <div>
            <h3 className="text-base font-bold text-slate-900 flex items-center gap-2">
              <Mail className="w-5 h-5 text-blue-600" />
              Liaison Outlook, Microsoft 365 & Flux Power Automate
            </h3>
            <p className="text-slate-500 text-[11px] mt-0.5">
              Automatisez la création des sous-dossiers de messagerie dans votre boîte Outlook dès l'intégration d'un client dans la BDD.
            </p>
          </div>

          <div className="grid grid-cols-1 md:grid-cols-2 gap-5">
            <div className="space-y-4">
              <div>
                <label className="text-slate-700 font-bold block mb-1">
                  Boîte Outlook de {entite === 'social' ? settings.socialStructureName || 'Q3 Social' : 'Q3 Expertise'} (dossiers clients)
                </label>
                <input
                  type="email"
                  value={(entite === 'social' ? settings.socialEmail : settings.q3Email) || ''}
                  onChange={(e) => setSettings(entite === 'social' ? { ...settings, socialEmail: e.target.value } : { ...settings, q3Email: e.target.value })}
                  className="w-full p-2.5 bg-slate-50 border border-slate-200 rounded-xl font-mono text-slate-800"
                />
              </div>

              <div>
                <label className="text-slate-700 font-bold block mb-1">
                  Emplacement du dossier racine dans la boîte de réception
                </label>
                <input
                  type="text"
                  value={(entite === 'social' ? settings.outlookRootFolderSocial ?? 'Clients' : settings.outlookRootFolder) || ''}
                  onChange={(e) => setSettings(entite === 'social' ? { ...settings, outlookRootFolderSocial: e.target.value } : { ...settings, outlookRootFolder: e.target.value })}
                  className="w-full p-2.5 bg-slate-50 border border-slate-200 rounded-xl font-medium text-slate-800"
                />
                <span className="text-[10px] text-slate-400 mt-1 block">
                  Exemple : « Boîte de réception / Clients » ou « 01_CLIENTS_ACTIFS »
                </span>
              </div>

              <div>
                <label className="text-slate-700 font-bold block mb-1">
                  Modèle de nommage du sous-dossier client
                </label>
                <input
                  type="text"
                  value={settings.outlookSubfolderPattern}
                  onChange={(e) => setSettings({ ...settings, outlookSubfolderPattern: e.target.value })}
                  className="w-full p-2.5 bg-slate-50 border border-slate-200 rounded-xl font-mono text-blue-700 font-bold"
                />
                <span className="text-[10px] text-slate-500 mt-1 block">
                  Génère : <strong>1042 - GLOW CLINIC SAS</strong> (numéro chronologique suivant + nom en MAJUSCULES).
                </span>
              </div>

              <p className="p-3 bg-blue-50/60 border border-blue-200 rounded-xl text-blue-900 text-[11px]">
                Le contact Outlook et le dossier de messagerie sont créés à la signature de la lettre de mission (étape 5 de la fiche prospect), avec le même nom que le dossier du NAS.
              </p>
            </div>

            <div className="space-y-4 bg-slate-50 p-5 rounded-2xl border border-slate-200">
              <h4 className="font-bold text-slate-900 text-xs flex items-center gap-1.5 uppercase">
                <Sparkles className="w-4 h-4 text-blue-600" />
                Pennylane & liaisons du serveur
              </h4>
              <p className="text-[11px] text-slate-600 leading-relaxed">
                Pennylane ne propose pas de création de dossier par API publique : la création passe par un flux (Power Automate, Make…) dont l’URL reste secrète dans le fichier <code>.env</code> du serveur (<code>PENNYLANE_WEBHOOK_URL</code>), jamais dans le navigateur.
              </p>
              <div className="pt-2">
                <button
                  type="button"
                  disabled={outlookTestLoading}
                  onClick={handleTestPowerAutomateFlux}
                  className="px-4 py-2 bg-[#152a4a] hover:bg-[#1f3c66] text-white font-bold rounded-xl flex items-center gap-2 transition-colors disabled:opacity-50"
                >
                  <FolderPlus className="w-4 h-4 text-cyan-400" />
                  <span>Vérifier les liaisons Outlook et Pennylane</span>
                </button>
              </div>

              {outlookTestResult && (
                <div className="p-3 bg-emerald-50 border border-emerald-200 rounded-xl text-emerald-900 text-[11px] font-semibold flex items-center gap-2">
                  <Check className="w-4 h-4 text-emerald-600" />
                  <span>{outlookTestResult}</span>
                </div>
              )}

            </div>
          </div>
        </div>
      )}
      {activeTab === 'outlook' && (
        <div className="bg-white border border-slate-200 rounded-2xl p-6 shadow-2xs">
          <OutlookConnexionPanel
            key={entite}
            entite={entite}
            settings={settings}
            onChange={setSettings}
            onSave={() => {
              saveStoredAdvancedSettings(settings);
              showSaveSuccess('Connexion Outlook enregistrée.');
            }}
            email={getServerIdentity()?.login || ''}
          />
        </div>
      )}

      {/* ========================================================= */}
      {/* 2. NAS & FICHIER BDD EXCEL                                */}
      {/* ========================================================= */}
      {activeTab === 'nas_bdd' && (
        <div className="space-y-4">
          <NasStructurePanel key={entite} structure={entite} settings={settings} onChange={setSettings} />
        </div>
      )}

      {/* ========================================================= */}
      {/* 3. API PENNYLANE                                          */}
      {/* ========================================================= */}
      {activeTab === 'pennylane' && <PennylaneStatusPanel key={entite} entite={entite} />}

      {/* ========================================================= */}
      {/* 4. TEAMS & VISIO                                          */}
      {/* ========================================================= */}
      {activeTab === 'teams' && (
        <KeyyoSettingsPanel
          settings={settings}
          onSave={(next) => {
            setSettings(next);
            saveStoredAdvancedSettings(next);
            showSaveSuccess('Réglage Keyyo enregistré.');
          }}
        />
      )}

      {/* ========================================================= */}
      {/* 5. PIÈCES DEMANDÉES (CATALOGUE DYNAMIQUE)                 */}
      {/* ========================================================= */}
      {activeTab === 'pieces' && (
        <div className="bg-white border border-slate-200 rounded-2xl p-6 shadow-2xs space-y-6 text-xs">
          <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3 border-b border-slate-100 pb-4">
            <div>
              <h3 className="text-base font-bold text-slate-900 flex items-center gap-2">
                <FileCheck className="w-5 h-5 text-amber-600" />
                Catalogue Paramétrable des Pièces Justificatives Demandées
              </h3>
              <p className="text-slate-500 text-[11px] mt-0.5">
                Ajoutez, modifiez ou supprimez les pièces requises pour la constitution du dossier client.
              </p>
            </div>

            <button
              onClick={() => setNewPieceModalOpen(true)}
              className="px-4 py-2 bg-blue-600 hover:bg-blue-700 text-white font-bold rounded-xl flex items-center gap-2 transition-colors self-start sm:self-auto"
            >
              <Plus className="w-4 h-4" />
              <span>Ajouter une pièce justificative</span>
            </button>
          </div>

          {/* Recherche et filtres par famille */}
          <div className="flex flex-wrap items-center gap-2">
            <div className="relative">
              <Search className="w-3.5 h-3.5 text-slate-400 absolute left-2.5 top-1/2 -translate-y-1/2" />
              <input
                value={pieceSearch}
                onChange={(e) => setPieceSearch(e.target.value)}
                placeholder="Rechercher une pièce…"
                className="pl-8 pr-3 py-2 border border-slate-300 rounded-xl w-64"
              />
            </div>
            <select value={pieceFamily} onChange={(e) => setPieceFamily(e.target.value)} className="p-2 border border-slate-300 rounded-xl bg-white">
              <option value="">Toutes les familles</option>
              {pieceFamilies.map((f) => (
                <option key={f} value={f}>
                  {getPoleLabel(f)}
                </option>
              ))}
            </select>
            <select value={pieceUsage} onChange={(e) => setPieceUsage(e.target.value as any)} className="p-2 border border-slate-300 rounded-xl bg-white">
              <option value="">Tous les usages</option>
              <option value="entree">Entrée en relation</option>
              <option value="cloture">Préparation des comptes</option>
            </select>
            <span className="text-slate-500">
              {visiblePieces.length} / {piecesList.length} pièces
            </span>
          </div>

          <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
            {visiblePieces.map((piece) => (
              <div
                key={piece.id}
                className="p-4 bg-slate-50 border border-slate-200 rounded-xl space-y-2 flex flex-col justify-between hover:border-slate-300 transition-colors"
              >
                <div className="space-y-1.5">
                  <div className="flex items-center justify-between">
                    <span className="font-bold text-slate-900 text-xs">{piece.label}</span>
                    <span
                      className={`px-2 py-0.5 rounded text-[10px] font-bold uppercase ${
                        piece.category === 'social' ? 'bg-purple-100 text-purple-800' : 'bg-blue-100 text-blue-800'
                      }`}
                    >
                      {piece.category === 'social' ? 'Social & RH' : 'Comptable & Fiscal'}
                    </span>
                  </div>
                  <p className="text-[11px] text-slate-600 leading-relaxed">{piece.detail}</p>
                  <div className="flex flex-wrap gap-1 text-[10px]">
                    <span className="px-1.5 py-0.5 rounded bg-slate-100 text-slate-600">{familleOfPiece(piece)}</span>
                    {piece.contexte === 'cloture' ? (
                      <span className="px-1.5 py-0.5 rounded bg-amber-100 text-amber-800 font-semibold">Préparation des comptes</span>
                    ) : (
                      <span className="px-1.5 py-0.5 rounded bg-emerald-50 text-emerald-800 font-semibold">Entrée en relation</span>
                    )}
                    {piece.siReprise && <span className="px-1.5 py-0.5 rounded bg-blue-50 text-blue-800">reprise d’une société existante</span>}
                  </div>
                </div>

                <div className="pt-2 border-t border-slate-200 flex items-center justify-between text-[11px]">
                  <label className="flex items-center gap-1.5 cursor-pointer select-none">
                    <input
                      type="checkbox"
                      checked={piece.mandatory}
                      onChange={() => handleTogglePieceMandatory(piece.id)}
                      className="rounded text-blue-600 focus:ring-blue-500"
                    />
                    <span className={piece.mandatory ? 'font-bold text-slate-800' : 'text-slate-400'}>
                      {piece.mandatory ? 'Obligatoire' : 'Facultatif'}
                    </span>
                  </label>

                  {(
                    <button
                      onClick={() => window.confirm(`Supprimer « ${piece.label} » du catalogue ?`) && handleDeletePiece(piece.id)}
                      className="p-1 text-slate-400 hover:text-rose-600 transition-colors"
                      title="Supprimer cette pièce"
                    >
                      <Trash2 className="w-4 h-4" />
                    </button>
                  )}
                </div>
              </div>
            ))}
          </div>

          {/* Modal Nouvelle Pièce */}
          {newPieceModalOpen && (
            <div className="fixed inset-0 bg-black/50 backdrop-blur-2xs z-50 flex items-center justify-center p-4">
              <div className="bg-white rounded-2xl max-w-md w-full p-6 shadow-2xl space-y-4 animate-in zoom-in-95">
                <div className="flex items-center justify-between border-b border-slate-200 pb-3">
                  <h3 className="font-bold text-slate-900 text-sm">
                    Ajouter une Pièce Justificative au Catalogue
                  </h3>
                  <button
                    onClick={() => setNewPieceModalOpen(false)}
                    className="p-1 text-slate-400 hover:text-slate-600 rounded-lg"
                  >
                    ✕
                  </button>
                </div>

                <div className="space-y-3">
                  <div>
                    <label className="text-slate-700 font-semibold block mb-1">Catégorie</label>
                    <select
                      value={newPieceForm.category}
                      onChange={(e) => setNewPieceForm({ ...newPieceForm, category: e.target.value as any })}
                      className="w-full p-2 bg-white border border-slate-200 rounded-lg font-semibold"
                    >
                      <option value="compta">1. Partie Comptable, Fiscale & Juridique</option>
                      <option value="social">2. Partie Sociale & RH</option>
                    </select>
                  </div>

                  <div className="grid grid-cols-2 gap-2">
                    <label>
                      <span className="text-slate-700 font-semibold block mb-1">Famille (pôle)</span>
                      <select
                        value={newPieceForm.pole || (newPieceForm.category === 'social' ? 'social' : 'presentation_comptes')}
                        onChange={(e) => setNewPieceForm({ ...newPieceForm, pole: e.target.value as any, category: e.target.value === 'social' ? 'social' : 'compta' })}
                        className="w-full p-2 bg-white border border-slate-200 rounded-lg"
                      >
                        {pieceFamilies.map((f) => (
                          <option key={f} value={f}>
                            {getPoleLabel(f)}
                          </option>
                        ))}
                      </select>
                    </label>
                    <label>
                      <span className="text-slate-700 font-semibold block mb-1">Usage</span>
                      <select
                        value={newPieceForm.contexte || 'entree'}
                        onChange={(e) => setNewPieceForm({ ...newPieceForm, contexte: e.target.value as any })}
                        className="w-full p-2 bg-white border border-slate-200 rounded-lg"
                      >
                        <option value="entree">Entrée en relation</option>
                        <option value="cloture">Préparation des comptes</option>
                      </select>
                    </label>
                  </div>

                  <div>
                    <label className="text-slate-700 font-semibold block mb-1">Intitulé court</label>
                    <input
                      type="text"
                      value={newPieceForm.label}
                      onChange={(e) => setNewPieceForm({ ...newPieceForm, label: e.target.value })}
                      placeholder="Ex: Attestation de vigilance URSSAF"
                      className="w-full p-2 bg-white border border-slate-200 rounded-lg font-bold"
                    />
                  </div>

                  <div>
                    <label className="text-slate-700 font-semibold block mb-1">Détail affiché dans l'e-mail</label>
                    <textarea
                      rows={3}
                      value={newPieceForm.detail}
                      onChange={(e) => setNewPieceForm({ ...newPieceForm, detail: e.target.value })}
                      placeholder="Ex: Attestation de vigilance URSSAF datée de moins de 3 mois..."
                      className="w-full p-2 bg-white border border-slate-200 rounded-lg text-xs"
                    />
                  </div>

                  <label className="flex items-center gap-2 cursor-pointer select-none">
                    <input
                      type="checkbox"
                      checked={newPieceForm.mandatory}
                      onChange={(e) => setNewPieceForm({ ...newPieceForm, mandatory: e.target.checked })}
                      className="rounded text-blue-600 focus:ring-blue-500"
                    />
                    <span className="font-semibold text-slate-700 text-xs">
                      Pièce obligatoire pour finaliser la lettre de mission
                    </span>
                  </label>
                </div>

                <div className="flex justify-end gap-2 pt-3 border-t border-slate-200">
                  <button
                    onClick={() => setNewPieceModalOpen(false)}
                    className="px-4 py-2 bg-slate-100 hover:bg-slate-200 text-slate-700 font-bold rounded-xl"
                  >
                    Annuler
                  </button>
                  <button
                    onClick={handleAddPiece}
                    className="px-4 py-2 bg-blue-600 hover:bg-blue-700 text-white font-bold rounded-xl"
                  >
                    Ajouter la pièce
                  </button>
                </div>
              </div>
            </div>
          )}
        </div>
      )}

      {/* ========================================================= */}
      {/* 6. MODÈLES & OBJETS D'EMAILS (OBJET ET CORPS MODIFIABLES) */}
      {/* ========================================================= */}
      {activeTab === 'emails' && (
        <div className="bg-white border border-slate-200 rounded-2xl p-6 shadow-2xs space-y-6 text-xs">
          <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3 border-b border-slate-100 pb-4">
            <div>
              <h3 className="text-base font-bold text-slate-900 flex items-center gap-2">
                <Globe className="w-5 h-5 text-purple-600" />
                Personnalisation des Objets & Textes des Emails Types
              </h3>
              <p className="text-slate-500 text-[11px] mt-0.5">
                Modifiez librement l'objet ET le corps de chaque e-mail type du cabinet. Vos modifications sont sauvegardées immédiatement.
              </p>
            </div>

            <button
              type="button"
              onClick={() => {
                setSettings({
                  ...settings,
                  emailMissingDocsSubject: DEFAULT_ADVANCED_SETTINGS.emailMissingDocsSubject,
                  emailMissingDocsBodyTemplate: DEFAULT_ADVANCED_SETTINGS.emailMissingDocsBodyTemplate,
                  emailRdvTeamsSubject: DEFAULT_ADVANCED_SETTINGS.emailRdvTeamsSubject,
                  emailRdvTeamsBodyTemplate: DEFAULT_ADVANCED_SETTINGS.emailRdvTeamsBodyTemplate,
                  emailSyntheseExpertSubject: DEFAULT_ADVANCED_SETTINGS.emailSyntheseExpertSubject,
                  emailSyntheseExpertBodyTemplate: DEFAULT_ADVANCED_SETTINGS.emailSyntheseExpertBodyTemplate,
                });
                showSaveSuccess("Modèles d'e-mails réinitialisés aux valeurs standards !");
              }}
              className="px-3 py-1.5 bg-slate-100 hover:bg-slate-200 text-slate-700 font-semibold rounded-lg flex items-center gap-1.5 self-start sm:self-auto"
            >
              <RotateCcw className="w-3.5 h-3.5" />
              <span>Restaurer les modèles d'origine</span>
            </button>
          </div>

          <CustomEmailTemplatesPanel
            key={entite}
            structure={entite}
            settings={settings}
            onSave={(next) => {
              setSettings(next);
              saveStoredAdvancedSettings(next);
              showSaveSuccess('Modèles d’e-mail enregistrés.');
            }}
          />

          {entite === 'social' && (
            <p className="p-3 rounded-xl bg-purple-50 border border-purple-200 text-purple-900">Les e-mails types ci-dessous (pièces manquantes, rendez-vous, synthèse) sont ceux de Q3 Expertise. Pour Q3 Social, créez vos modèles ci-dessus : ils sont signés et envoyés au nom de Q3 Social.</p>
          )}
          <div className={entite === 'social' ? 'hidden' : 'space-y-6'}>
            {/* 1. Relance Pièces Manquantes */}
            <div className="p-5 bg-slate-50 border border-slate-200 rounded-2xl space-y-3">
              <div className="flex flex-wrap items-center justify-between gap-2 border-b border-slate-200/80 pb-2">
                <span className="font-bold text-slate-900 uppercase flex items-center gap-1.5 text-xs">
                  <FileCheck className="w-4 h-4 text-purple-600" />
                  1. E-mail de relance des pièces justificatives manquantes
                </span>
                <span className="text-[10px] text-purple-700 bg-purple-100 font-bold px-2 py-0.5 rounded">
                  Variables : {'{REPRESENTANT}'}, {'{FORME}'}, {'{RAISON_SOCIALE}'}, {'{SECTION_COMPTA}'}, {'{SECTION_SOCIAL}'}, {'{COLLABORATEUR_SIGNATURE}'}
                </span>
              </div>

              <div>
                <label className="text-slate-700 font-bold block mb-1">Objet de l'e-mail :</label>
                <input
                  type="text"
                  value={settings.emailMissingDocsSubject}
                  onChange={(e) => setSettings({ ...settings, emailMissingDocsSubject: e.target.value })}
                  className="w-full p-2.5 bg-white border border-slate-300 rounded-xl font-bold text-slate-900"
                />
              </div>

              <div>
                <label className="text-slate-700 font-bold block mb-1">Corps du texte (Modèle type modifiable) :</label>
                <textarea
                  rows={8}
                  value={settings.emailMissingDocsBodyTemplate || DEFAULT_ADVANCED_SETTINGS.emailMissingDocsBodyTemplate}
                  onChange={(e) => setSettings({ ...settings, emailMissingDocsBodyTemplate: e.target.value })}
                  className="w-full p-3 bg-white border border-slate-300 rounded-xl font-sans text-xs text-slate-800 leading-relaxed focus:ring-2 focus:ring-purple-600"
                />
              </div>
            </div>

            {/* 2. Confirmation RDV Teams */}
            <div className="p-5 bg-slate-50 border border-slate-200 rounded-2xl space-y-3">
              <div className="flex flex-wrap items-center justify-between gap-2 border-b border-slate-200/80 pb-2">
                <span className="font-bold text-slate-900 uppercase flex items-center gap-1.5 text-xs">
                  <Video className="w-4 h-4 text-blue-600" />
                  2. E-mail de confirmation de RDV Découverte Teams & Visio
                </span>
                <span className="text-[10px] text-blue-700 bg-blue-100 font-bold px-2 py-0.5 rounded">
                  Variables : {'{REPRESENTANT}'}, {'{DATE_RDV}'}, {'{HEURE_RDV}'}, {'{TEAMS_LINK}'}, {'{ACTIVITE}'}, {'{EXPERT_COMPTABLE}'}
                </span>
              </div>

              <div>
                <label className="text-slate-700 font-bold block mb-1">Objet de l'e-mail :</label>
                <input
                  type="text"
                  value={settings.emailRdvTeamsSubject}
                  onChange={(e) => setSettings({ ...settings, emailRdvTeamsSubject: e.target.value })}
                  className="w-full p-2.5 bg-white border border-slate-300 rounded-xl font-bold text-slate-900"
                />
              </div>

              <div>
                <label className="text-slate-700 font-bold block mb-1">Corps du texte (Modèle type modifiable) :</label>
                <textarea
                  rows={8}
                  value={settings.emailRdvTeamsBodyTemplate || DEFAULT_ADVANCED_SETTINGS.emailRdvTeamsBodyTemplate}
                  onChange={(e) => setSettings({ ...settings, emailRdvTeamsBodyTemplate: e.target.value })}
                  className="w-full p-3 bg-white border border-slate-300 rounded-xl font-sans text-xs text-slate-800 leading-relaxed focus:ring-2 focus:ring-blue-600"
                />
              </div>
            </div>

            {/* 3. Transmission Synthèse d'Appel à l'Expert */}
            <div className="p-5 bg-slate-50 border border-slate-200 rounded-2xl space-y-3">
              <div className="flex flex-wrap items-center justify-between gap-2 border-b border-slate-200/80 pb-2">
                <span className="font-bold text-slate-900 uppercase flex items-center gap-1.5 text-xs">
                  <Mail className="w-4 h-4 text-emerald-600" />
                  3. E-mail de transmission de la synthèse d'appel à l'Expert-Comptable
                </span>
                <span className="text-[10px] text-emerald-700 bg-emerald-100 font-bold px-2 py-0.5 rounded">
                  Variables : {'{COLLABORATEUR}'}, {'{FORME}'}, {'{RAISON_SOCIALE}'}, {'{SYNTHESE}'}, {'{REPRESENTANT}'}, {'{TELEPHONE}'}, {'{EMAIL}'}
                </span>
              </div>

              <div>
                <label className="text-slate-700 font-bold block mb-1">Objet de l'e-mail :</label>
                <input
                  type="text"
                  value={settings.emailSyntheseExpertSubject || DEFAULT_ADVANCED_SETTINGS.emailSyntheseExpertSubject}
                  onChange={(e) => setSettings({ ...settings, emailSyntheseExpertSubject: e.target.value })}
                  className="w-full p-2.5 bg-white border border-slate-300 rounded-xl font-bold text-slate-900"
                />
              </div>

              <div>
                <label className="text-slate-700 font-bold block mb-1">Corps du texte (Modèle type modifiable) :</label>
                <textarea
                  rows={8}
                  value={settings.emailSyntheseExpertBodyTemplate || DEFAULT_ADVANCED_SETTINGS.emailSyntheseExpertBodyTemplate}
                  onChange={(e) => setSettings({ ...settings, emailSyntheseExpertBodyTemplate: e.target.value })}
                  className="w-full p-3 bg-white border border-slate-300 rounded-xl font-sans text-xs text-slate-800 leading-relaxed focus:ring-2 focus:ring-emerald-600"
                />
              </div>
            </div>
          </div>
        </div>
      )}

      {/* ========================================================= */}
      {/* 7. TEST MICRO & ENREGISTREMENT AUDIO                      */}
      {/* ========================================================= */}
      {activeTab === 'audio' && <AudioSettingsPanel audioContextRef={audioContextRef} isTestingMic={isTestingMic} mediaStreamRef={mediaStreamRef} micVolume={micVolume} recognitionRef={recognitionRef} setIsTestingMic={setIsTestingMic} setMicVolume={setMicVolume} setSettings={setSettings} settings={settings} showSaveSuccess={showSaveSuccess} stopMicTest={stopMicTest} />}

      {/* ========================================================= */}
      {/* 8. LES 4 PÔLES MÉTIERS & IMPORT DE CATALOGUE              */}
      {/* ========================================================= */}
      {activeTab === 'poles' && <PolesSettingsPanel missions={missions} onUpdateMissions={onUpdateMissions} setSettings={setSettings} settings={settings} showSaveSuccess={showSaveSuccess} />}

      {/* ========================================================= */}
      {/* 9. ÉQUIPE & COLLABORATEURS DU CABINET                     */}
      {/* ========================================================= */}
      {activeTab === 'equipe' && <EquipeSettingsPanel comptes={comptes} entite={entite} setTeam={setTeam} settings={settings} showSaveSuccess={showSaveSuccess} team={team} />}
    </div>
  );
};
