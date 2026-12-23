import {Day,type Jump} from './components/Workspace';
import {etapeCourante} from './components/ProspectsSuiviView';
import {apiJson} from './serverSync';
const weekEvents=(du:string,au:string)=>apiJson('/api/agenda/evenements?du='+du+'&au='+au);
import { AgoView } from './components/AgoView';
import { OperationsJuridiquesPanel } from './components/OperationsJuridiquesPanel';
import { ProspectsSuiviView } from './components/ProspectsSuiviView';
import { AgendaView } from './components/AgendaView';
import { MAIL_QUEUE_EVENT, MailQueuePanel, MailQueueItem, myPendingMails, readMailQueue } from './components/MailQueuePanel';
import { useState, useEffect, useMemo, useRef } from 'react';
import { ProspectClient, MissionItem, MissionPole, CabinetConfig } from './types';
import { POLE_ORDER } from './utils/poles';
import { DocumentCheckItem } from './typesCompliance';
import {
  CLIENT_TEST_PERMANENT,
  MISSIONS_CATALOG,
  CABINET_CONFIG,
} from './data/mockData';
import { initializeClientDocuments, calculateDocumentStatus, syncComplianceFromProspect } from './utils/complianceEngine';
import { UserProfile, USERS_LIST, getStoredTeamList, subscribeToSyncEvents, broadcastSyncEvent } from './utils/userSession';
import { api, getEspace, getServerIdentity, logout, REMOTE_UPDATE_EVENT } from './serverSync';
import { Sidebar } from './components/Sidebar';
import { TwoFactorSetup } from './components/TwoFactorSetup';
import { CrmProspectsView } from './components/CrmProspectsView';
import { PortefeuilleView } from './components/PortefeuilleView';
import { DossierClientView } from './components/DossierClientView';
import { MandatsViewer } from './components/MandatsViewer';
import { CabinetSettingsView } from './components/CabinetSettingsView';
import { ControleDocumentaireView } from './components/ControleDocumentaireView';
import { ClientDetailDrawer } from './components/ClientDetailDrawer';

import { TicketsView } from './components/TicketsView';
import { TempsView } from './components/TempsView';
import { RechercheView } from './components/RechercheView';
import { AppelClientView, clientParTelephone } from './components/AppelClientView';
import { useTickets } from './utils/ticketsApi';
export default function App() {
  // Le collaborateur connecté est celui authentifié par le serveur (plus de sélecteur libre)
  const [currentUser] = useState<UserProfile>(() => {
    const identity = getServerIdentity();
    const profileId = identity?.profileId || '';
    const found =
      getStoredTeamList().find((u) => u.id === profileId) || USERS_LIST.find((u) => u.id === profileId);
    if (found) return found;
    return {
      id: profileId || 'inconnu',
      nom: identity?.login || 'Utilisateur',
      prenom: '',
      initiales: (identity?.login || '?').slice(0, 2).toUpperCase(),
      role: identity?.role === 'admin' ? 'expert_admin' : 'collaborateur',
      roleLabel: identity?.role === 'admin' ? 'Administrateur' : 'Collaborateur',
      titre: '',
      email: identity?.login || '',
      tel: '',
      avatarColor: 'bg-slate-600',
    };
  });

  const [prospects, setProspects] = useState<ProspectClient[]>(() => {
    try {
      const saved = localStorage.getItem('q3_prospects_crm_v8');
      if (saved) {
        const parsed = JSON.parse(saved);
        if (!parsed.some((p: ProspectClient) => p.isTestClient)) {
          return [CLIENT_TEST_PERMANENT, ...parsed];
        }
        return parsed;
      }
    } catch (e) {
      console.error(e);
    }
    // Premier lancement : seulement le client test (les vrais dossiers viennent du serveur)
    return [CLIENT_TEST_PERMANENT];
  });

  // Version toujours à jour de la liste : les mises à jour asynchrones (dictée vocale,
  // téléchargements) ne doivent pas réécrire une copie périmée et perdre des modifications.
  const prospectsRef = useRef(prospects);
  prospectsRef.current = prospects;

  const [missions, setMissions] = useState<MissionItem[]>(() => {
    try {
      const saved = localStorage.getItem('q3_missions_crm_v8');
      if (saved) return JSON.parse(saved);
    } catch (e) {}
    return MISSIONS_CATALOG;
  });

  // Grille de l'espace : seulement ses pôles (les autres structures ont leur propre espace)
  const missionsEspace = missions.filter((m) => POLE_ORDER.includes((m.pole || m.category) as MissionPole));

  // Compliance documents per client ID
  const [clientsDocuments, setClientsDocuments] = useState<Record<number, DocumentCheckItem[]>>(() => {
    try {
      const saved = localStorage.getItem('q3_clients_docs_v1');
      if (saved) return JSON.parse(saved);
    } catch (e) {}
    const initialMap: Record<number, DocumentCheckItem[]> = {};
    initialMap[CLIENT_TEST_PERMANENT.id] = initializeClientDocuments(CLIENT_TEST_PERMANENT);
    return initialMap;
  });

  const [cabinet] = useState<CabinetConfig>(CABINET_CONFIG);
  const isAdmin = getServerIdentity()?.role === 'admin';
  const [show2faSetup, setShow2faSetup] = useState(false);
  const [currentView, setCurrentView] = useState<
    'prospects' | 'portefeuille' | 'dossier_client' | 'controle' | 'mandats' | 'settings' | 'emails' | 'ago' | 'tickets' | 'temps' | 'appel_client' | 'recherche' | 'agenda' | 'prospects_suivi' | 'juridique'
    | 'today'
  >('today');
  const [mailQueue, setMailQueue] = useState<MailQueueItem[]>(readMailQueue);
  useEffect(() => {
    const reload = () => setMailQueue(readMailQueue());
    window.addEventListener(REMOTE_UPDATE_EVENT, reload);
    window.addEventListener(MAIL_QUEUE_EVENT, reload);
    return () => {
      window.removeEventListener(REMOTE_UPDATE_EVENT, reload);
      window.removeEventListener(MAIL_QUEUE_EVENT, reload);
    };
  }, []);
  
  // Selected prospect/client ID
  const [selectedProspectId, setSelectedProspectId] = useState<number>(() => {
    return CLIENT_TEST_PERMANENT.id;
  });

  const [drawerOpen, setDrawerOpen] = useState(false);
  const [drawerInitialTab, setDrawerInitialTab] = useState<'identite' | 'hono' | 'mandats' | 'appel' | 'nas' | 'conformite'>('identite');

  const selectedProspect = prospects.find((p) => p.id === selectedProspectId) || prospects[0];

  // Les prospects ajoutés après le premier lancement n'avaient aucune liste de pièces :
  // ils n'apparaissaient jamais dans le contrôle documentaire. On l'initialise à la volée.
  const documentsByClient = useMemo(() => {
    const map: Record<number, DocumentCheckItem[]> = { ...clientsDocuments };
    prospects.forEach((p) => {
      if (!map[p.id]) map[p.id] = initializeClientDocuments(p);
    });
    return map;
  }, [clientsDocuments, prospects]);

  // Rechargement des données depuis le stockage (autre onglet ou modification d'un collègue via le serveur)
  useEffect(() => {
    const reloadFromStorage = () => {
      try {
        const savedProspects = localStorage.getItem('q3_prospects_crm_v8');
        if (savedProspects) setProspects(JSON.parse(savedProspects));
        const savedDocs = localStorage.getItem('q3_clients_docs_v1');
        if (savedDocs) setClientsDocuments(JSON.parse(savedDocs));
        const savedMissions = localStorage.getItem('q3_missions_crm_v8');
        if (savedMissions) setMissions(JSON.parse(savedMissions));
      } catch (e) {}
    };
    const unsubscribe = subscribeToSyncEvents(reloadFromStorage);
    window.addEventListener(REMOTE_UPDATE_EVENT, reloadFromStorage);
    return () => {
      unsubscribe();
      window.removeEventListener(REMOTE_UPDATE_EVENT, reloadFromStorage);
    };
  }, []);

  // Save compliance docs state
  const saveClientDocs = (clientId: number, docs: DocumentCheckItem[]) => {
    const updated = { ...documentsByClient, [clientId]: docs };
    setClientsDocuments(updated);
    try {
      localStorage.setItem('q3_clients_docs_v1', JSON.stringify(updated));
    } catch (e) {}
  };

  // Save changes to state, localStorage & broadcast live to other users
  const saveProspectsState = (updated: ProspectClient[]) => {
    prospectsRef.current = updated;
    setProspects(updated);
    try {
      localStorage.setItem('q3_prospects_crm_v8', JSON.stringify(updated));
    } catch (e) {}
    broadcastSyncEvent({
      type: 'PROSPECT_UPDATED',
      userId: currentUser.id,
      userName: `${currentUser.prenom} ${currentUser.nom}`,
      message: 'Mise à jour base de données effectuée',
    });
  };

  const handleUpdateProspect = (updated: ProspectClient) => {
    const current = prospectsRef.current;
    // Pièces validées / signature : même information dans le contrôle documentaire
    const previous = current.find((p) => p.id === updated.id);
    setClientsDocuments((docsMap) => {
      const docs = docsMap[updated.id] || initializeClientDocuments(updated);
      const synced = syncComplianceFromProspect(previous, updated, docs);
      if (!synced) return docsMap;
      const map = { ...docsMap, [updated.id]: synced };
      try {
        localStorage.setItem('q3_clients_docs_v1', JSON.stringify(map));
      } catch (e) {}
      return map;
    });
    const exists = current.some((p) => p.id === updated.id);
    const list = exists
      ? current.map((p) => (p.id === updated.id ? updated : p))
      : [updated, ...current];
    saveProspectsState(list);
    setSelectedProspectId(updated.id);
  };

  // Suppression d'une fiche brouillon abandonnée (« Nouvel appel » sans enregistrement)
  const handleDeleteProspect = (id: number) => {
    const list = prospectsRef.current.filter((p) => p.id !== id);
    saveProspectsState(list);
    if (selectedProspectId === id && list[0]) setSelectedProspectId(list[0].id);
  };

  // Documents officiels (avis INSEE / extrait RNE) téléchargés : la pièce « Kbis ou avis INSEE » est reçue
  const handleLegalDocsFetched = (clientId: number) => {
    setClientsDocuments((prev) => {
      const prospect = prospectsRef.current.find((p) => p.id === clientId);
      const docs = prev[clientId] || (prospect ? initializeClientDocuments(prospect) : []);
      const today = new Date();
      const expiration = new Date(today);
      expiration.setMonth(expiration.getMonth() + 3);
      const updatedDocs = docs.map((d) => {
        if (d.id !== 'doc_kbis') return d;
        const item: DocumentCheckItem = {
          ...d,
          received: true,
          dateReception: today.toLocaleDateString('fr-FR'),
          dateEmission: today.toLocaleDateString('fr-FR'),
          dateExpiration: expiration.toLocaleDateString('fr-FR'),
          storagePath: 'G - Juridique',
          notes: 'Téléchargé automatiquement (INSEE / INPI)',
          status: 'manquant',
        };
        item.status = calculateDocumentStatus(item);
        return item;
      });
      const updated = { ...prev, [clientId]: updatedDocs };
      try {
        localStorage.setItem('q3_clients_docs_v1', JSON.stringify(updated));
      } catch (e) {}
      return updated;
    });
  };

  const handleSelectTestClient = () => {
    let testC = prospects.find((p) => p.isTestClient);
    if (!testC) {
      testC = CLIENT_TEST_PERMANENT;
      saveProspectsState([testC, ...prospects]);
    }
    setSelectedProspectId(testC.id);
    setCurrentView('prospects');
  };

  const handleAdvanceStage = (prospectId: number, nextStage: number) => {
    const list = prospectsRef.current.map((p) => {
      if (p.id === prospectId) {
        return {
          ...p,
          stage: nextStage as any,
          historique: [
            ...p.historique,
            {
              at: new Date().toLocaleDateString('fr-FR') + ' ' + new Date().toLocaleTimeString('fr-FR', { hour: '2-digit', minute: '2-digit' }),
              msg: `Passage à l'étape ${nextStage} par ${currentUser.prenom} ${currentUser.nom}`,
            },
          ],
        };
      }
      return p;
    });
    saveProspectsState(list);
  };


  // Maj+T partout (hors champ de saisie) : nouveau temps, sur le client ouvert s'il y en a un
  const [nouveauTemps, setNouveauTemps] = useState<{ n: number; dossierId?: number }>({ n: 0 });
  const clientOuvertRef = useRef<number | undefined>(undefined);
  clientOuvertRef.current = currentView === 'dossier_client' ? selectedProspect?.id : undefined;
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      const t = e.target as HTMLElement | null;
      if (!e.shiftKey || e.ctrlKey || e.metaKey || e.altKey || e.key.toLowerCase() !== 't') return;
      if (t && (t.isContentEditable || /^(INPUT|TEXTAREA|SELECT)$/.test(t.tagName))) return;
      e.preventDefault();
      setNouveauTemps((s) => ({ n: s.n + 1, dossierId: clientOuvertRef.current }));
      setCurrentView('temps');
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, []);

  const { tickets } = useTickets();
  const [appelClientId, setAppelClientId] = useState<number | undefined>(undefined);
  const [retourMandats, setRetourMandats] = useState<string | null>(null);
  // Recherche limitée à un dossier (bouton « Rechercher dans ce dossier »)
  const [rechercheDossier, setRechercheDossier] = useState<number | undefined>(undefined);
  useEffect(() => {
    const on = (e: Event) => {
      setRechercheDossier((e as CustomEvent).detail?.id);
      setCurrentView('recherche');
    };
    window.addEventListener('q3:recherche', on);
    return () => window.removeEventListener('q3:recherche', on);
  }, []);
  // ─── Appel entrant : client connu → onglet Appel client ; prospect connu → sa fiche ; inconnu → nouvelle fiche prospect
  const [appelEntrant, setAppelEntrant] = useState<{ numero: string; n: number } | undefined>(undefined);
  const [sonnerie, setSonnerie] = useState<{ numero: string; client?: ProspectClient; prospect?: ProspectClient } | null>(null);
  const identifier = (numero: string) => {
    const client = clientParTelephone(prospectsRef.current, numero);
    const d = numero.replace(/\D/g, '').replace(/^33/, '0').slice(-9);
    const prospect = client ? undefined : prospectsRef.current.find((p) => p.statut === 'PROSPECT' && d.length === 9 && (p.repTel || '').replace(/\D/g, '').slice(-9) === d);
    return { numero, client, prospect };
  };
  const prendreAppel = (a: { numero: string; client?: ProspectClient; prospect?: ProspectClient }) => {
    setSonnerie(null);
    if (a.client) {
      setAppelClientId(a.client.id);
      setCurrentView('appel_client');
    } else if (a.prospect) {
      setSelectedProspectId(a.prospect.id);
      setCurrentView('prospects');
    } else {
      setCurrentView('prospects');
      setAppelEntrant((cur) => ({ numero: a.numero, n: (cur?.n || 0) + 1 }));
    }
  };
  const viewRef = useRef(currentView);
  viewRef.current = currentView;
  useEffect(() => {
    let since = -1;
    const tick = async () => {
      try {
        const r = await api(`/api/appels/entrants?since=${since}`, { headers: { 'X-Q3-Poll': '1' } });
        const d = await r.json();
        if (since >= 0 && d.appels?.length) {
          const a = identifier(d.appels[d.appels.length - 1].numero);
          // Déjà sur l'écran des appels : la bonne fiche s'ouvre toute seule ; ailleurs, une alerte propose de prendre l'appel
          if (viewRef.current === 'prospects' || viewRef.current === 'appel_client') prendreAppel(a);
          else setSonnerie(a);
        }
        since = typeof d.dernier === 'number' ? d.dernier : since;
      } catch {
        /* hors ligne : nouvel essai au prochain relevé */
      }
    };
    tick();
    const t = setInterval(tick, 3000);
    return () => clearInterval(t);
  }, []);

  // « Note d'appel » depuis n'importe quel écran : ouvre l'appel client sur ce dossier
  useEffect(() => {
    const on = (e: Event) => {
      setAppelClientId((e as CustomEvent).detail?.id);
      setCurrentView('appel_client');
    };
    window.addEventListener('q3:appel-client', on);
    return () => window.removeEventListener('q3:appel-client', on);
  }, []);
  const [focusTicket,setFocusTicket]=useState<string>();
  const [newDraft,setNewDraft]=useState(false);
  const go:Jump=(view,id,stage,ticket)=>{
    setFocusTicket(ticket);setAppelEntrant(undefined);setNewDraft(false);
    if(id!=null){setSelectedProspectId(id);if(stage)sessionStorage.setItem('q3_etape_'+id,String(stage))}
    if(view==='recherche')setRechercheDossier(undefined);
    setCurrentView(view);window.scrollTo(0,0)
  };
  const myOpenTickets = tickets.filter((t) => t.assigneA === getServerIdentity()?.profileId && (t.statut === 'a_faire' || t.statut === 'en_cours')).length;

  // Count global anomalies for sidebar notification badge
  const totalAnomaliesCount = Object.values(documentsByClient).reduce((acc, docs) => {
    return acc + docs.filter((d) => d.status === 'manquant' && d.mandatory).length;
  }, 0);

  return (
    <div className="studio">
      {/* 1. Left Sidebar Navigation */}
      <Sidebar
        currentView={currentView}
        onNavigate={go}
        anomaliesCount={totalAnomaliesCount}
        mailQueueCount={myPendingMails(mailQueue, prospects).length}
        ticketsCount={myOpenTickets}
        currentUser={currentUser}
        onLogout={logout}
        isAdmin={isAdmin}
        onEnable2fa={getServerIdentity()?.twoFactorEnabled ? undefined : () => setShow2faSetup(true)}
      />
      {show2faSetup && (
        <TwoFactorSetup onDone={() => window.location.reload()} onCancel={() => setShow2faSetup(false)} />
      )}

      {/* 2. Main Content Viewport */}
      <main className="flex-1 min-w-0 p-4 lg:p-5 overflow-y-auto">
        {currentView==='today'&&<Day prospects={prospects} tickets={tickets.filter(t=>t.assigneA===getServerIdentity()?.profileId&&(t.statut==='a_faire'||t.statut==='en_cours'))} mails={myPendingMails(mailQueue,prospects)} firstName={currentUser.prenom} go={go} step={etapeCourante} events={weekEvents} newFile={()=>{go('prospects');setNewDraft(true)}}/>}
        {isAdmin && (getServerIdentity()?.pendingPasswordRequests || 0) > 0 && currentView !== 'settings' && (
          <button
            onClick={() => setCurrentView('settings')}
            className="mb-4 w-full text-left p-3 rounded-xl bg-amber-50 border border-amber-300 text-amber-900 text-xs font-semibold"
          >
            🔑 {getServerIdentity()?.pendingPasswordRequests} demande(s) « mot de passe oublié » en attente — cliquez pour envoyer un lien de réinitialisation
          </button>
        )}
        {!selectedProspect && currentView === 'mandats' && (
          <div className="p-6 rounded-xl bg-white border border-slate-200 text-sm text-slate-600">
            Aucun prospect ni client enregistré pour le moment.
          </div>
        )}
        {currentView === 'tickets' && <TicketsView initialId={focusTicket} prospects={prospects} />}
        {currentView === 'agenda' && <AgendaView />}
        {currentView === 'recherche' && (
          <RechercheView
            prospects={prospects}
            key={rechercheDossier ?? 'tout'}
            dossierInitial={rechercheDossier}
            onOpen={(p) => {
              setSelectedProspectId(p.id);
              setCurrentView(p.statut === 'ACTIF' ? 'dossier_client' : 'prospects');
            }}
          />
        )}
        {currentView === 'temps' && <TempsView prospects={prospects} onUpdateProspect={handleUpdateProspect} nouveau={nouveauTemps} />}
        {(currentView === 'controle' || currentView === 'ago' || currentView === 'juridique') && (
          <div className="px-6 flex gap-1 border-b border-slate-200 text-xs font-semibold">
            {(getEspace().structure === 'social'
              ? ([['juridique', 'Contrats & avenants']] as const)
              : ([
                  ['juridique', 'Opérations juridiques'],
                  ['ago', 'Assemblées générales'],
                  ['controle', 'Contrôle documentaire'],
                ] as const)
            ).map(([v, label]) => (
              <button
                key={v}
                onClick={() => setCurrentView(v)}
                className={`px-4 py-2 rounded-t-lg border-b-2 ${currentView === v ? 'border-blue-600 text-blue-700 bg-white' : 'border-transparent text-slate-600 hover:text-slate-900'}`}
              >
                {label}
              </button>
            ))}
          </div>
        )}
        {currentView === 'juridique' && (
          <div className="p-6">
            <OperationsJuridiquesPanel prospects={prospects} auteur={currentUser ? `${currentUser.prenom} ${currentUser.nom}` : 'Utilisateur'} onUpdate={handleUpdateProspect} />
          </div>
        )}
        {currentView === 'ago' && currentUser && <AgoView prospects={prospects} currentUser={currentUser} onUpdateProspect={handleUpdateProspect} />}
        {currentView === 'emails' && currentUser && (
          <MailQueuePanel prospects={prospects} currentUser={currentUser} onUpdateProspect={handleUpdateProspect} />
        )}
        {(currentView === 'prospects' || currentView === 'appel_client' || currentView === 'prospects_suivi') && (
          <div className="px-6 flex gap-1 border-b border-slate-200 text-xs font-semibold">
            {(
              [
                ['prospects', 'Prospects'],
                ['prospects_suivi', 'Suivi des prospects'],
                ['appel_client', 'Clients'],
              ] as const
            ).map(([v, label]) => (
              <button
                key={v}
                onClick={() => setCurrentView(v)}
                className={`px-5 py-2 rounded-t-lg font-bold ${
                  v !== 'appel_client'
                    ? currentView === v
                      ? 'bg-blue-600 text-white'
                      : 'bg-blue-100 text-blue-800 hover:bg-blue-200'
                    : currentView === v
                      ? 'bg-emerald-600 text-white'
                      : 'bg-emerald-100 text-emerald-800 hover:bg-emerald-200'
                }`}
              >
                {label}
              </button>
            ))}
            <form
              className="ml-auto flex items-center gap-1 pb-1"
              onSubmit={(e) => {
                e.preventDefault();
                const v = String(new FormData(e.currentTarget).get('numero') || '').trim();
                if (v.replace(/\D/g, '').length >= 9) prendreAppel(identifier(v));
                e.currentTarget.reset();
              }}
            >
              <input name="numero" placeholder="Appel entrant : n° de téléphone" className="p-1.5 border border-slate-300 rounded-lg w-56 font-normal" />
              <button className="px-3 py-1.5 bg-emerald-600 text-white rounded-lg">Ouvrir la bonne fiche</button>
            </form>
          </div>
        )}
        {sonnerie && (
          <div className="fixed top-3 right-3 z-50 bg-white border-2 border-emerald-500 rounded-2xl shadow-xl p-4 text-xs w-80 space-y-2">
            <div className="font-bold text-sm">📞 Appel entrant : {sonnerie.numero}</div>
            <div>
              {sonnerie.client
                ? `Client : ${[sonnerie.client.forme, sonnerie.client.raisonSociale].filter(Boolean).join(' ') || sonnerie.client.repNom}`
                : sonnerie.prospect
                  ? `Prospect : ${sonnerie.prospect.raisonSociale || sonnerie.prospect.repNom}`
                  : 'Numéro inconnu : nouveau prospect'}
            </div>
            <div className="flex gap-2">
              <button onClick={() => prendreAppel(sonnerie)} className="px-3 py-1.5 bg-emerald-600 text-white rounded-lg font-bold">
                Prendre l’appel
              </button>
              <button onClick={() => setSonnerie(null)} className="px-3 py-1.5 border border-slate-300 rounded-lg">
                Ignorer
              </button>
            </div>
          </div>
        )}
        {currentView === 'appel_client' && (
          <AppelClientView
            key={appelClientId}
            prospects={prospects}
            initialId={appelClientId}
            onUpdate={handleUpdateProspect}
            onOpenDossier={(c) => {
              setSelectedProspectId(c.id);
              setCurrentView('dossier_client');
            }}
          />
        )}
        {currentView === 'prospects_suivi' && (
          <ProspectsSuiviView
            prospects={prospects}
            onUpdate={handleUpdateProspect}
            onDelete={handleDeleteProspect}
            onOpen={(p, etape) => {
              try {
                sessionStorage.setItem(`q3_etape_${p.id}`, String(etape));
              } catch {
                /* stockage indisponible */
              }
              setSelectedProspectId(p.id);
              setCurrentView('prospects');
            }}
          />
        )}
        {/* VUE 1 : PROSPECTS (Pipeline & Saisie progressive séquentielle) */}
        {currentView === 'prospects' && (
          <CrmProspectsView newDraft={newDraft} onDraftOpened={()=>setNewDraft(false)}
            prospects={prospects}
            selectedProspect={selectedProspect}
            currentUser={currentUser}
            onSelectProspect={(p) => setSelectedProspectId(p.id)}
            onUpdateProspect={handleUpdateProspect}
            onAdvanceStage={handleAdvanceStage}
            onDeleteProspect={handleDeleteProspect}
            onOpenMandats={() => {
              setRetourMandats(currentView);
              setCurrentView('mandats');
            }}
            onLegalDocsFetched={handleLegalDocsFetched}
            missions={missionsEspace}
            appelEntrant={appelEntrant}
            onAppelClient={(c) => {
              setAppelClientId(c.id);
              setCurrentView('appel_client');
            }}
          />
        )}

        {/* VUE 2 : CONTRÔLE DOCUMENTAIRE (Anomalies & Relances par E-mail ciblées) */}
        {currentView === 'controle' && (
          <ControleDocumentaireView
            prospects={prospects}
            onUpdateProspect={handleUpdateProspect}
            clientsDocuments={documentsByClient}
            currentUser={currentUser}
            onSelectProspect={(p) => {
              setSelectedProspectId(p.id);
              setCurrentView('prospects');
            }}
            onOpenComplianceTab={(p) => {
              setSelectedProspectId(p.id);
              setDrawerInitialTab('conformite');
              setDrawerOpen(true);
            }}
          />
        )}

        {/* VUE 3 : TABLEAU DE SUIVI (Portefeuille des clients BDD & Clôtures) */}
        {currentView === 'portefeuille' && (
          <PortefeuilleView
            clients={prospects}
            onSelectClient={(c) => {
              setSelectedProspectId(c.id);
              setCurrentView('dossier_client'); // Ouvre directement le DOSSIER CLIENT (sans redirection erronée vers prospects !)
            }}
            onSelectTestClient={handleSelectTestClient}
          />
        )}

        {/* VUE 3-BIS : DOSSIER CLIENT UNIQUE PANORAMIQUE (D'un coup d'œil sans sous-onglets encombrants) */}
        {currentView === 'dossier_client' && selectedProspect && (
          <DossierClientView
            client={selectedProspect}
            missions={missionsEspace}
            documents={documentsByClient[selectedProspect.id] || []}
            cabinet={cabinet}
            currentUser={currentUser}
            onBackToTableau={() => setCurrentView('portefeuille')}
            onDelete={() => {
              handleDeleteProspect(selectedProspect.id);
              setCurrentView('portefeuille');
            }}
            onOpenMandats={() => {
              setRetourMandats(currentView);
              setCurrentView('mandats');
            }}
            onUpdateClient={handleUpdateProspect}
            onUpdateDocuments={(docs) => saveClientDocs(selectedProspect.id, docs)}
            onOpenSection={(tab) => {
              setDrawerInitialTab(tab);
              setDrawerOpen(true);
            }}
          />
        )}

        {/* VUE 4 : MANDATS & LETTRE DE MISSION CONTRACTUELLE (11 Pages + Annexes) */}
        {currentView === 'mandats' && selectedProspect && retourMandats && (
          <div className="px-6 pt-4">
            <button onClick={() => setCurrentView(retourMandats as any)} className="px-3 py-1.5 bg-[#152a4a] text-white rounded-lg text-xs font-bold">
              ← Retour {retourMandats === 'prospects' ? 'à la fiche prospect (même étape)' : 'au dossier'}
            </button>
          </div>
        )}
        {currentView === 'mandats' && selectedProspect && (
          <MandatsViewer client={selectedProspect} onUpdateClient={handleUpdateProspect} />
        )}

        {/* VUE 6 : PARAMÈTRES AVANCÉS DU CABINET, OUTLOOK, NAS, PENNYLANE & 4 PÔLES */}
        {currentView === 'settings' && !isAdmin && (
          <div className="p-6 rounded-xl bg-white border border-slate-200 text-sm text-slate-600">
            Les paramètres du cabinet sont réservés aux administrateurs.
          </div>
        )}
        {currentView === 'settings' && isAdmin && (
          <CabinetSettingsView
            prospects={prospects}
            onUpdateProspect={handleUpdateProspect}
            missions={missionsEspace}
            onUpdateMissions={(newMissions) => {
              setMissions(newMissions);
              try {
                localStorage.setItem('q3_missions_crm_v8', JSON.stringify(newMissions));
              } catch (e) {}
            }}
          />
        )}
      </main>

      {/* Detail Drawer (optionnel pour modification d'une sous-section) */}
      {drawerOpen && selectedProspect && (
        <ClientDetailDrawer
          client={selectedProspect}
          missions={missionsEspace}
          onSave={handleUpdateProspect}
          onClose={() => setDrawerOpen(false)}
          onAdvanceStage={(nextStage) => handleAdvanceStage(selectedProspect.id, nextStage)}
          onViewMandats={() => {
            setDrawerOpen(false);
            setCurrentView('mandats');
          }}
          documents={documentsByClient[selectedProspect.id] || []}
          onUpdateDocuments={(docs) => saveClientDocs(selectedProspect.id, docs)}
          initialTab={drawerInitialTab}
        />
      )}
    </div>
  );
}
