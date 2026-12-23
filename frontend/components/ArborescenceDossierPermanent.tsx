import { apiJson, getEspace } from '../serverSync';
import React, { useEffect, useState } from 'react';
import { structuresOf } from '../utils/lmValues';
import { ProspectClient } from '../types';
import { Folder, FolderOpen, FileText, Download, Upload, Eye, CheckCircle2, Clock, HardDrive, Copy, Check, ChevronRight, ChevronDown, Sparkles, Trash2, Loader2, ArrowLeftRight } from 'lucide-react';
import {
  FILES_UPDATED_EVENT,
  StoredFile,
  clientFileUrl,
  deleteClientFile,
  formatFileSize,
  listClientFiles,
  uploadClientFile,
} from '../utils/filesApi';
import { formatSiren } from '../utils/calculations';

interface ArborescenceDossierPermanentProps {
  client: ProspectClient;
  onUploadDocToFolder?: (folderCode: string, fileName: string) => void;
}

interface DocItem {
  id: string;
  folder?: string;
  name: string;
  size: string;
  date: string;
  status: 'present' | 'manquant' | 'attente';
  author: string;
}

export const ArborescenceDossierPermanent: React.FC<ArborescenceDossierPermanentProps> = ({
  client,
  onUploadDocToFolder,
}) => {
  const [selectedFolder, setSelectedFolder] = useState<string>('0_B');
  const [expandedFolders, setExpandedFolders] = useState<Record<string, boolean>>({
    'root_0': true,
    'root_1': false,
    'root_2': false,
    '0_E': true,
  });
  const [copiedPath, setCopiedPath] = useState(false);
  const [uploadSuccess, setUploadSuccess] = useState<string | null>(null);
  const [files, setFiles] = useState<StoredFile[]>([]);
  const [busy, setBusy] = useState(false);

  // Documents réellement stockés sur le serveur pour ce client
  useEffect(() => {
    let cancelled = false;
    const load = () =>
      listClientFiles(client.id)
        .then((list) => !cancelled && setFiles(list))
        .catch(() => !cancelled && setFiles([]));
    load();
    const onUpdate = (e: Event) => {
      if ((e as CustomEvent).detail?.clientId === client.id) load();
    };
    window.addEventListener(FILES_UPDATED_EVENT, onUpdate);
    return () => {
      cancelled = true;
      window.removeEventListener(FILES_UPDATED_EVENT, onUpdate);
    };
  }, [client.id]);

  const toggleFolder = (folderKey: string) => {
    setExpandedFolders((prev) => ({
      ...prev,
      [folderKey]: !prev[folderKey],
    }));
  };

  const societeUpper = (client.raisonSociale || 'CLIENT').toUpperCase();
  const numCli = client.numClient || 1042;
  const nasRootPath = `\\\\NAS-Q3\\Dossiers_Clients\\${numCli}_${societeUpper}`;

  const copyNasPath = (subPath: string = '') => {
    const full = `${nasRootPath}\\${subPath}`;
    navigator.clipboard.writeText(full);
    setCopiedPath(true);
    setTimeout(() => setCopiedPath(false), 2000);
  };

  // Arborescence exacte selon la capture d'écran de l'utilisateur
  // 0 - Dossier permanent (A à H)
  // 1 - Dossier général annuel
  // 2 - Dossier de contrôle annuel
  // GED comptable (Q3 Expertise) et GED sociale (Q3 Social) : seules celles du dossier sont affichées
  const structures = structuresOf(client);
  const FOLDERS_STRUCTURE: any[] = [
    {
      id: 'root_0',
      num: '0',
      label: '0 - Dossier permanent',
      isRoot: true,
      children: [
        {
          id: '0_A',
          code: 'A',
          name: 'A - Définition, organisation et suivi de la mission',
          docs: [
            {
              id: 'doc_a1',
              name: `Lettre de mission signée (11p) — ${client.forme} ${client.raisonSociale}.pdf`,
              size: '482 Ko',
              date: client.dateLM || '09/10/2026',
              status: client.stage >= 7 ? 'present' : 'attente',
              author: client.expertComptable || 'F. Morouche',
            },
            {
              id: 'doc_a2',
              name: `Note de synthèse d'appel & Devis chiffré des 4 Pôles (${client.honoHT || 3600} € HT).pdf`,
              size: '245 Ko',
              date: client.dateLM || '09/10/2026',
              status: 'present',
              author: client.collaborateur || 'R. Dhainaut',
            },
            {
              id: 'doc_a3',
              name: `Compte-rendu RDV Teams Découverte du ${client.rdvDate || '15/10/2026'}.pdf`,
              size: '120 Ko',
              date: client.rdvDate || '15/10/2026',
              status: client.rdvCompteRendu ? 'present' : 'attente',
              author: client.expertComptable || 'F. Morouche',
            },
          ],
        },
        {
          id: '0_B',
          code: 'B',
          name: "B - Connaissance générale de l'entité",
          docs: [
            {
              id: 'doc_b1',
              name: `Carte Nationale d'Identité / Passeport — ${client.repCiv} ${client.repNom} ${client.repPrenom}.pdf`,
              size: '1.2 Mo',
              date: '09/10/2026',
              status: 'present',
              author: 'Client (Espace Sécurisé)',
            },
            {
              id: 'doc_b2',
              name: `Justificatif de domicile dirigeant (-3 mois).pdf`,
              size: '850 Ko',
              date: '09/10/2026',
              status: 'present',
              author: 'Client (Téléversé)',
            },
            {
              id: 'doc_b3',
              name: `Fiche d'identification prospect & Questionnaire LCB-FT.pdf`,
              size: '310 Ko',
              date: '09/10/2026',
              status: 'present',
              author: client.collaborateur || 'R. Dhainaut',
            },
          ],
        },
        {
          id: '0_C',
          code: 'C',
          name: 'C - Organisation comptable',
          docs: [
            {
              id: 'doc_c1',
              name: `Relevé d'Identité Bancaire officiel — ${client.banqueNom || 'Banque Pro'} (IBAN ${client.iban ? client.iban.slice(0, 10) + '...' : 'FR76...'}).pdf`,
              size: '220 Ko',
              date: '09/10/2026',
              status: client.iban ? 'present' : 'attente',
              author: 'Client / Mandat SEPA',
            },
            {
              id: 'doc_c2',
              name: 'Convention de raccordement bancaire Pennylane / Bridge API.pdf',
              size: '180 Ko',
              date: '10/10/2026',
              status: 'present',
              author: 'Système Pennylane',
            },
          ],
        },
        {
          id: '0_D',
          code: 'D',
          name: 'D - Documents comptables',
          docs: [
            {
              id: 'doc_d1',
              name: "Balance générale d'ouverture et grand livre N-1.pdf",
              size: '1.8 Mo',
              date: '02/10/2026',
              status: 'present',
              author: 'Reprise Comptable',
            },
            {
              id: 'doc_d2',
              name: 'Dernière liasse fiscale et plaquette des comptes clos N-1.pdf',
              size: '2.4 Mo',
              date: '02/10/2026',
              status: 'present',
              author: 'Ancien cabinet / Client',
            },
          ],
        },
        {
          id: '0_E',
          code: 'E',
          name: 'E - Fiscal',
          subcategories: [
            {
              id: '0_E_dirigeant',
              name: 'Fiscalité du dirigeant',
              docs: [
                {
                  id: 'doc_e_dir1',
                  name: `Dernier avis d'imposition sur les revenus — ${client.repCiv} ${client.repNom}.pdf`,
                  size: '640 Ko',
                  date: '09/10/2026',
                  status: 'present',
                  author: 'Client',
                },
                {
                  id: 'doc_e_dir2',
                  name: 'Déclaration 2042 / IFI (si applicable).pdf',
                  size: '410 Ko',
                  date: '09/10/2026',
                  status: 'attente',
                  author: 'Client',
                },
              ],
            },
            {
              id: '0_E_entreprise',
              name: "Fiscalité de l'entreprise",
              docs: [
                {
                  id: 'doc_e_ent1',
                  name: `Notification d'option fiscale (Régime IS / TVA ${client.tva || 'Mensuelle'}).pdf`,
                  size: '310 Ko',
                  date: '09/10/2026',
                  status: 'present',
                  author: 'DGFIP / Impots.gouv',
                },
                {
                  id: 'doc_e_ent2',
                  name: "Attestation de régularité fiscale (impots.gouv.fr).pdf",
                  size: '220 Ko',
                  date: '05/10/2026',
                  status: 'present',
                  author: 'Téléprocédure EDI',
                },
              ],
            },
          ],
          docs: [],
        },
        {
          id: '0_F',
          code: 'F',
          name: 'F - Social',
          docs: [
            {
              id: 'doc_f1',
              name: `Registre unique du personnel & Contrats de travail (${client.effectif || 2} salariés).pdf`,
              size: '1.4 Mo',
              date: '08/10/2026',
              status: (client.effectif || 0) > 0 ? 'present' : 'attente',
              author: 'Pôle Social Q3',
            },
            {
              id: 'doc_f2',
              name: 'Dernier bordereau DSN et attestations URSSAF.pdf',
              size: '590 Ko',
              date: '05/10/2026',
              status: (client.effectif || 0) > 0 ? 'present' : 'attente',
              author: 'Pôle Social Q3',
            },
          ],
        },
        {
          id: '0_G',
          code: 'G',
          name: 'G - Juridique',
          docs: [
            {
              id: 'doc_g1',
              name: `Extrait Kbis officiel de moins de 3 mois — SIREN ${formatSiren(client.siren)}.pdf`,
              size: '450 Ko',
              date: '09/10/2026',
              status: 'present',
              author: 'Infogreffe / INPI',
            },
            {
              id: 'doc_g2',
              name: `Statuts constitutifs signés et certifiés conformes — ${client.forme} ${client.raisonSociale}.pdf`,
              size: '2.1 Mo',
              date: '09/10/2026',
              status: 'present',
              author: 'Greffe Tribunal',
            },
            {
              id: 'doc_g3',
              name: 'Déclaration des Bénéficiaires Effectifs (RBE).pdf',
              size: '340 Ko',
              date: '09/10/2026',
              status: 'present',
              author: 'Greffe Tribunal',
            },
          ],
        },
        {
          id: '0_H',
          code: 'H',
          name: 'H - Gestion',
          docs: [
            {
              id: 'doc_h1',
              name: 'Budget prévisionnel d exploitation et plan de trésorerie initial.pdf',
              size: '780 Ko',
              date: '09/10/2026',
              status: 'present',
              author: 'Pôle Conseil Q3',
            },
            {
              id: 'doc_h2',
              name: 'Tableau de bord mensuel de pilotage de marge.pdf',
              size: '520 Ko',
              date: '10/10/2026',
              status: 'attente',
              author: 'Pôle Conseil Q3',
            },
          ],
        },
      ],
    },
    {
      id: 'root_1',
      num: '1',
      label: '1 - Dossier général annuel',
      isRoot: true,
      children: [
        {
          id: '1_2026',
          code: '2026',
          name: `Exercice 2026 (Clôture ${client.exercice || '31/12'})`,
          docs: [
            {
              id: 'doc_1_1',
              name: `Déclarations de TVA mensuelles Exercice 2026.pdf`,
              size: '410 Ko',
              date: '10/10/2026',
              status: 'present',
              author: client.collaborateur || 'R. Dhainaut',
            },
            {
              id: 'doc_1_2',
              name: `Rapprochements bancaires périodiques 2026.pdf`,
              size: '890 Ko',
              date: '10/10/2026',
              status: 'present',
              author: 'Pennylane / Q3',
            },
          ],
        },
        {
          id: '1_2025',
          code: '2025',
          name: 'Exercice 2025 (Archives annuelles)',
          docs: [
            {
              id: 'doc_1_3',
              name: 'Liasse fiscale déposée 2025.pdf',
              size: '1.9 Mo',
              date: '15/05/2026',
              status: 'present',
              author: 'DGFIP EDI-TDFC',
            },
          ],
        },
      ],
    },
    {
      id: 'root_2',
      num: '2',
      label: '2 - Dossier de contrôle annuel',
      isRoot: true,
      children: [
        {
          id: '2_cycles',
          code: 'Cycles',
          name: 'Cycles de révision & Contrôles de clôture',
          docs: [
            {
              id: 'doc_2_1',
              name: 'Cycle Trésorerie & Rapprochements de caisse.pdf',
              size: '340 Ko',
              date: '10/10/2026',
              status: 'present',
              author: client.collaborateur || 'R. Dhainaut',
            },
            {
              id: 'doc_2_2',
              name: 'Cycle Achats & Dettes Fournisseurs (CCA / FNP).pdf',
              size: '420 Ko',
              date: '10/10/2026',
              status: 'present',
              author: client.collaborateur || 'R. Dhainaut',
            },
            {
              id: 'doc_2_3',
              name: 'Cycle Ventes & Créances Clients (PCA / FAE).pdf',
              size: '390 Ko',
              date: '10/10/2026',
              status: 'present',
              author: client.collaborateur || 'R. Dhainaut',
            },
            {
              id: 'doc_2_4',
              name: 'Cycle Personnel & Charges Sociales.pdf',
              size: '510 Ko',
              date: '10/10/2026',
              status: 'present',
              author: 'Pôle Social',
            },
            {
              id: 'doc_2_5',
              name: 'Note de synthèse générale et arbitrage Expert-Comptable.pdf',
              size: '280 Ko',
              date: '10/10/2026',
              status: 'present',
              author: client.expertComptable || 'F. Morouche',
            },
          ],
        },
      ],
    },
    {
      id: 'root_S',
      num: 'S',
      label: 'S - Q3 Social (social)',
      isRoot: true,
      children: [
        { id: 'S_CONTRAT', code: '0', name: '0-Dossier général annuel (DGA) — contrat, mandat SEPA', docs: [] },
        { id: 'S_DECL', code: 'A', name: 'A-Urssaf - Pole Emploi', docs: [] },
        { id: 'S_RETRAITE', code: 'B', name: 'B-Caisse de retraite Salarié - Cadre', docs: [] },
        { id: 'S_PREVOYANCE', code: 'C', name: 'C-Organismes de Prévoyances', docs: [] },
        { id: 'S_CONGES', code: 'D', name: 'D-Caisse de congés payés', docs: [] },
        { id: 'S_MEDECINE', code: 'E', name: 'E-Médecine du travail', docs: [] },
        { id: 'S_MUTUELLE', code: 'F', name: 'F-Mutuelle collective salariés', docs: [] },
        { id: 'S_TAXE_SAL', code: 'G', name: 'G-Taxe sur les salaires', docs: [] },
        { id: 'S_APPRENTISSAGE', code: 'H', name: "H-Taxe d'apprentissage", docs: [] },
        { id: 'S_FORMATION', code: 'I', name: 'I-Formation professionnelle continue', docs: [] },
        { id: 'S_SALARIES', code: 'J', name: 'J-Salariés', docs: [] },
        { id: 'S_PAIE', code: 'J', name: 'J-Salariés › Bulletins de paye', docs: [] },
      ],
    },
    {
      id: 'root_R',
      num: 'R',
      label: 'R - Reçus des autres espaces',
      isRoot: true,
      children: [{ id: 'RECU_ESPACES', code: 'R', name: 'Documents envoyés par Q3 Expertise, Q3 Social ou Consulting', docs: [] }],
    },
  ].filter((root: any) => (root.id === 'root_R' ? true : root.id === 'root_S' ? structures.social : structures.compta));

  // Les documents affichés sont ceux réellement déposés (plus de liste fictive)
  const realDocs = (folderId: string): DocItem[] =>
    files
      .filter((f) => f.folder === folderId)
      .map((f) => ({
        id: `${f.folder}/${f.name}`,
        folder: f.folder,
        name: f.name,
        size: formatFileSize(f.size),
        date: new Date(f.addedAt).toLocaleDateString('fr-FR'),
        status: 'present' as const,
        author: f.source || f.author,
      }));
  FOLDERS_STRUCTURE.forEach((root: any) => {
    root.children?.forEach((child: any) => {
      if (child.docs || !child.subcategories) child.docs = realDocs(child.id);
      child.subcategories?.forEach((sub: any) => {
        sub.docs = realDocs(sub.id);
      });
    });
  });

  // Trouver le dossier sélectionné
  let currentFolderTitle = 'Dossier permanent';
  let currentDocs: DocItem[] = [];

  FOLDERS_STRUCTURE.forEach((root) => {
    root.children?.forEach((child: any) => {
      if (child.id === selectedFolder) {
        currentFolderTitle = `${root.label} > ${child.name}`;
        if (child.docs) currentDocs = [...child.docs];
        if (child.subcategories) {
          child.subcategories.forEach((sub: any) => {
            if (sub.docs) currentDocs = [...currentDocs, ...sub.docs];
          });
        }
      }
      if (child.subcategories) {
        child.subcategories.forEach((sub: any) => {
          if (sub.id === selectedFolder) {
            currentFolderTitle = `${root.label} > ${child.name} > ${sub.name}`;
            currentDocs = sub.docs || [];
          }
        });
      }
    });
  });

  const flash = (msg: string) => {
    setUploadSuccess(msg);
    setTimeout(() => setUploadSuccess(null), 3500);
  };

  const handleUpload = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    e.target.value = '';
    if (!file) return;
    setBusy(true);
    try {
      await uploadClientFile(client.id, selectedFolder, file);
      flash(`Fichier « ${file.name} » déposé dans ${currentFolderTitle}.`);
      if (onUploadDocToFolder) onUploadDocToFolder(selectedFolder, file.name);
    } catch (err: any) {
      alert(`Dépôt impossible : ${err.message}`);
    } finally {
      setBusy(false);
    }
  };

  // Vases communicants : le document part dans la GED (et le NAS) du même client dans un autre espace
  const espace = getEspace();
  const handleEnvoyer = async (doc: DocItem) => {
    if (!doc.folder) return;
    const choix = espace.autres.length === 1 ? espace.autres[0] : espace.autres.find((e) => e.nom === window.prompt(`Envoyer vers quel espace ?\n${espace.autres.map((e) => e.nom).join(' / ')}`, espace.autres[0]?.nom));
    if (!choix) return;
    const message = window.prompt(`Message joint pour ${choix.nom} (facultatif) :`, '');
    if (message === null) return;
    try {
      const r = await apiJson('/api/passerelle/document', { method: 'POST', body: JSON.stringify({ cible: choix.structure, clientId: client.id, dossier: doc.folder, nom: doc.name, message }) });
      alert(`${r.ok ? '✓' : '✗'} ${r.detail}`);
    } catch (err: any) {
      alert(`✗ Envoi impossible : ${err.message}`);
    }
  };

  const handleDelete = async (doc: DocItem) => {
    if (!doc.folder || !window.confirm(`Supprimer définitivement « ${doc.name} » ?`)) return;
    try {
      await deleteClientFile(client.id, doc.folder, doc.name);
      flash(`« ${doc.name} » supprimé.`);
    } catch (err: any) {
      alert(`Suppression impossible : ${err.message}`);
    }
  };

  return (
    <div className="bg-white border border-slate-200 rounded-2xl overflow-hidden shadow-2xs space-y-0">
      {/* Entête Bandeau Réseau NAS */}
      <div className="p-4 bg-slate-900 text-white flex flex-col md:flex-row md:items-center justify-between gap-3 border-b border-slate-800">
        <div className="flex items-center gap-2.5">
          <div className="w-9 h-9 rounded-xl bg-blue-600/30 border border-blue-400/40 flex items-center justify-center text-blue-400 shrink-0">
            <HardDrive className="w-5 h-5" />
          </div>
          <div>
            <div className="flex items-center gap-2">
              <span className="font-bold text-sm tracking-tight">
                Arborescence Officielle du Dossier Client & NAS
              </span>
              <span className="text-[10px] font-mono bg-blue-500/20 text-cyan-300 px-2 py-0.5 rounded font-bold">
                Structure Certifiée Q3
              </span>
            </div>
            <div className="text-[11px] text-slate-300 font-mono flex items-center gap-1.5 mt-0.5">
              <span>Chemin réseau :</span>
              <span className="bg-black/30 px-2 py-0.5 rounded text-cyan-300 select-all font-mono">
                {nasRootPath}
              </span>
            </div>
          </div>
        </div>

        <div className="flex items-center gap-2">
          <button
            onClick={() => copyNasPath()}
            className="px-3 py-1.5 bg-slate-800 hover:bg-slate-700 text-slate-200 text-xs font-semibold rounded-lg border border-slate-700 flex items-center gap-1.5 transition-colors"
            title="Copier le chemin réseau UNC pour l'explorateur Windows"
          >
            {copiedPath ? (
              <>
                <Check className="w-3.5 h-3.5 text-emerald-400" />
                <span className="text-emerald-400">Chemin copié !</span>
              </>
            ) : (
              <>
                <Copy className="w-3.5 h-3.5 text-slate-400" />
                <span>Copier le chemin NAS</span>
              </>
            )}
          </button>
        </div>
      </div>

      {uploadSuccess && (
        <div className="bg-emerald-50 border-b border-emerald-200 p-3 text-xs text-emerald-800 font-semibold flex items-center gap-2 animate-in fade-in">
          <CheckCircle2 className="w-4 h-4 text-emerald-600 shrink-0" />
          <span>{uploadSuccess}</span>
        </div>
      )}

      {/* Grid Arborescence (Gauche) vs Documents (Droite) */}
      <div className="grid grid-cols-1 md:grid-cols-12 min-h-[460px]">
        {/* Volet de Gauche : Explorateur des Dossiers 0, 1, 2 et A à H */}
        <div className="md:col-span-5 lg:col-span-4 bg-[#f8fafc] border-r border-slate-200 p-3 space-y-1 text-xs select-none overflow-y-auto max-h-[580px]">
          <div className="px-2 py-1.5 text-[10px] font-bold text-slate-400 uppercase tracking-wider flex items-center justify-between">
            <span>Dossiers & Sous-Dossiers :</span>
            <span className="text-slate-500 font-mono">{numCli} - {societeUpper}</span>
          </div>

          {FOLDERS_STRUCTURE.map((root) => {
            const isRootExpanded = expandedFolders[root.id] ?? false;
            return (
              <div key={root.id} className="space-y-0.5">
                {/* Dossier Racine (0, 1 ou 2) */}
                <div
                  onClick={() => toggleFolder(root.id)}
                  className="flex items-center justify-between p-2 rounded-xl cursor-pointer hover:bg-slate-200/70 text-slate-900 font-bold transition-colors group"
                >
                  <div className="flex items-center gap-2">
                    {isRootExpanded ? (
                      <ChevronDown className="w-4 h-4 text-slate-500" />
                    ) : (
                      <ChevronRight className="w-4 h-4 text-slate-400 group-hover:text-slate-600" />
                    )}
                    {isRootExpanded ? (
                      <FolderOpen className="w-4 h-4 text-amber-500 shrink-0" />
                    ) : (
                      <Folder className="w-4 h-4 text-amber-500 shrink-0" />
                    )}
                    <span className="truncate">{root.label}</span>
                  </div>
                  <span className="text-[10px] font-mono text-slate-400 bg-white px-1.5 py-0.5 rounded border border-slate-200">
                    {root.children?.length}
                  </span>
                </div>

                {/* Enfants de la racine */}
                {isRootExpanded && (
                  <div className="pl-4 space-y-0.5 border-l-2 border-slate-200 ml-4">
                    {root.children?.map((child: any) => {
                      const isSelected = selectedFolder === child.id;
                      const hasSub = Boolean(child.subcategories);
                      const isChildExpanded = expandedFolders[child.id] ?? true;

                      return (
                        <div key={child.id} className="space-y-0.5">
                          <div
                            onClick={() => {
                              setSelectedFolder(child.id);
                              if (hasSub) toggleFolder(child.id);
                            }}
                            className={`flex items-center justify-between p-2 rounded-lg cursor-pointer transition-colors ${
                              isSelected
                                ? 'bg-blue-600 text-white font-bold shadow-xs'
                                : 'hover:bg-slate-200/60 text-slate-700'
                            }`}
                          >
                            <div className="flex items-center gap-2 truncate">
                              {hasSub ? (
                                isChildExpanded ? (
                                  <ChevronDown className={`w-3.5 h-3.5 ${isSelected ? 'text-white' : 'text-slate-400'}`} />
                                ) : (
                                  <ChevronRight className={`w-3.5 h-3.5 ${isSelected ? 'text-white' : 'text-slate-400'}`} />
                                )
                              ) : (
                                <span className="w-3.5" />
                              )}
                              <Folder className={`w-4 h-4 shrink-0 ${isSelected ? 'text-amber-200' : 'text-amber-500'}`} />
                              <span className="truncate">{child.name}</span>
                            </div>
                            {child.docs && (
                              <span
                                className={`text-[10px] font-mono px-1.5 py-0.2 rounded font-semibold ${
                                  isSelected ? 'bg-white/20 text-white' : 'bg-slate-200/80 text-slate-500'
                                }`}
                              >
                                {child.docs.length}
                              </span>
                            )}
                          </div>

                          {/* Sous-dossiers spécifiques (Ex: Fiscalité dirigeant vs entreprise) */}
                          {hasSub && isChildExpanded && (
                            <div className="pl-6 space-y-0.5 border-l-2 border-slate-200 ml-4">
                              {child.subcategories.map((sub: any) => {
                                const isSubSelected = selectedFolder === sub.id;
                                return (
                                  <div
                                    key={sub.id}
                                    onClick={() => setSelectedFolder(sub.id)}
                                    className={`flex items-center justify-between p-1.5 rounded-lg cursor-pointer transition-colors text-[11px] ${
                                      isSubSelected
                                        ? 'bg-blue-500 text-white font-bold'
                                        : 'hover:bg-slate-200/60 text-slate-600'
                                    }`}
                                  >
                                    <div className="flex items-center gap-1.5 truncate">
                                      <Folder className={`w-3.5 h-3.5 shrink-0 ${isSubSelected ? 'text-white' : 'text-amber-500'}`} />
                                      <span className="truncate">{sub.name}</span>
                                    </div>
                                    <span
                                      className={`text-[9px] font-mono px-1 py-0.2 rounded ${
                                        isSubSelected ? 'bg-white/20 text-white' : 'bg-slate-200 text-slate-500'
                                      }`}
                                    >
                                      {sub.docs?.length || 0}
                                    </span>
                                  </div>
                                );
                              })}
                            </div>
                          )}
                        </div>
                      );
                    })}
                  </div>
                )}
              </div>
            );
          })}
        </div>

        {/* Volet de Droite : Contenu du Dossier & Documents Disponibles */}
        <div className="md:col-span-7 lg:col-span-8 p-5 space-y-4 flex flex-col justify-between">
          <div className="space-y-4">
            {/* Header du dossier sélectionné */}
            <div className="flex flex-wrap items-center justify-between gap-3 border-b border-slate-100 pb-3">
              <div>
                <span className="text-[10px] text-blue-600 font-bold uppercase tracking-wider block">
                  Emplacement actif :
                </span>
                <h3 className="font-bold text-sm text-slate-900 flex items-center gap-2">
                  <FolderOpen className="w-4 h-4 text-amber-500" />
                  <span>{currentFolderTitle}</span>
                </h3>
              </div>

              {/* Action déposer un document dans ce dossier précis */}
              <label className="cursor-pointer inline-flex items-center gap-1.5 px-3 py-1.5 bg-blue-600 hover:bg-blue-700 text-white text-xs font-semibold rounded-lg shadow-2xs transition-colors">
                {busy ? <Loader2 className="w-3.5 h-3.5 animate-spin" /> : <Upload className="w-3.5 h-3.5" />}
                <span>Déposer un document</span>
                <input
                  type="file"
                  disabled={busy}
                  onChange={handleUpload}
                  className="hidden"
                />
              </label>
            </div>

            {/* Liste des documents du dossier */}
            {currentDocs.length === 0 ? (
              <div className="text-center py-12 border-2 border-dashed border-slate-200 rounded-xl bg-slate-50/50 space-y-2">
                <FolderOpen className="w-8 h-8 text-slate-300 mx-auto" />
                <p className="text-xs text-slate-500 font-medium">
                  Aucun document actuellement stocké dans ce sous-dossier.
                </p>
                <p className="text-[11px] text-slate-400">
                  Déposez un fichier PDF ou numérisé pour le classer dans cette section.
                </p>
              </div>
            ) : (
              <div className="space-y-2">
                {currentDocs.map((doc) => (
                  <div
                    key={doc.id}
                    className="p-3 bg-white border border-slate-200 rounded-xl hover:border-blue-300 hover:shadow-2xs transition-all flex flex-col sm:flex-row sm:items-center justify-between gap-3 text-xs"
                  >
                    <div className="flex items-start gap-3">
                      <div className="w-8 h-8 rounded-lg bg-rose-50 border border-rose-200 flex items-center justify-center text-rose-600 shrink-0 mt-0.5">
                        <FileText className="w-4 h-4" />
                      </div>
                      <div>
                        <div className="font-bold text-slate-900 leading-snug">
                          {doc.name}
                        </div>
                        <div className="flex flex-wrap items-center gap-2 text-[11px] text-slate-400 mt-0.5">
                          <span>{doc.size}</span>
                          <span>•</span>
                          <span>Ajouté le {doc.date}</span>
                          <span>•</span>
                          <span>Auteur : {doc.author}</span>
                        </div>
                      </div>
                    </div>

                    <div className="flex items-center gap-2 self-end sm:self-auto shrink-0">
                      {doc.status === 'present' ? (
                        <span className="px-2 py-0.5 rounded text-[10px] font-bold bg-emerald-50 text-emerald-700 border border-emerald-200 flex items-center gap-1">
                          <CheckCircle2 className="w-3 h-3 text-emerald-600" /> Classé
                        </span>
                      ) : (
                        <span className="px-2 py-0.5 rounded text-[10px] font-bold bg-amber-50 text-amber-700 border border-amber-200 flex items-center gap-1">
                          <Clock className="w-3 h-3 text-amber-600" /> En attente
                        </span>
                      )}

                      <a
                        href={clientFileUrl(client.id, doc.folder || '', doc.name)}
                        target="_blank"
                        rel="noopener noreferrer"
                        className="p-1.5 text-slate-500 hover:text-blue-600 hover:bg-blue-50 rounded-lg transition-colors"
                        title="Ouvrir ce document"
                      >
                        <Eye className="w-4 h-4" />
                      </a>

                      <a
                        href={clientFileUrl(client.id, doc.folder || '', doc.name, true)}
                        className="p-1.5 text-slate-500 hover:text-emerald-600 hover:bg-emerald-50 rounded-lg transition-colors"
                        title="Télécharger ce document"
                      >
                        <Download className="w-4 h-4" />
                      </a>

                      {espace.passerelle && espace.autres.length > 0 && (
                        <button
                          onClick={() => handleEnvoyer(doc)}
                          className="p-1.5 text-slate-500 hover:text-indigo-600 hover:bg-indigo-50 rounded-lg transition-colors"
                          title="Envoyer ce document vers un autre espace (même client)"
                        >
                          <ArrowLeftRight className="w-4 h-4" />
                        </button>
                      )}

                      <button
                        onClick={() => handleDelete(doc)}
                        className="p-1.5 text-slate-500 hover:text-rose-600 hover:bg-rose-50 rounded-lg transition-colors"
                        title="Supprimer ce document"
                      >
                        <Trash2 className="w-4 h-4" />
                      </button>
                    </div>
                  </div>
                ))}
              </div>
            )}
          </div>

          {/* Pied avec rappel d'arborescence */}
          <div className="pt-3 border-t border-slate-100 flex flex-wrap items-center justify-between gap-2 text-[11px] text-slate-500">
            <span className="flex items-center gap-1.5">
              <Sparkles className="w-3.5 h-3.5 text-amber-500" />
              <span>
                Documents stockés sur le serveur sécurisé du cabinet.
              </span>
            </span>
            <span className="font-mono text-slate-400">
              {currentDocs.length} document(s) répertorié(s)
            </span>
          </div>
        </div>
      </div>

    </div>
  );
};
