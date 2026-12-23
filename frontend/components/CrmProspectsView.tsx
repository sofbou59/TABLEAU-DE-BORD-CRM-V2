import { MissionsStep } from './MissionsStep';
import { useFillHeight } from '../hooks/useFillHeight';
import { CopyButton } from './CopyButton';
import { RdvStep } from './RdvStep';
import { logAudit } from '../serverSync';
import React, { useState, useEffect, useRef } from 'react';
import { buildCallSynthesis, expertFirstNameFrom, generateAiSynthesis } from '../utils/callSynthesis';
import { ProspectClient, MissionItem, FormeJuridique } from '../types';
import { detectBesoins, getPoleName, POLE_ORDER } from '../utils/poles';
import { calculateTtcMensuel, calculateHonoAnnuelFromTtc } from '../utils/calculations';
import { exportToExcel } from '../utils/excelExport';
import { UserProfile, USERS_LIST, getStoredTeamList } from '../utils/userSession';
import { getStoredAdvancedSettings } from '../utils/cabinetSettingsStorage';
import { fetchEntrepriseBySiren, fetchCityByPostalCode, searchAdressesBan, BanAdresseResult } from '../utils/inseeService';
import { buildIcsContent, generateIcsCalendarFile } from '../utils/calendarService';
import { formatHour, parseHour, toIcsTime } from '../utils/rdv';
import { createTeamsMeeting, createTeamsMeetingInvitation, inviteToTeamsMeeting, isOutlookSendConfigured, moveTeamsMeeting, sendCabinetEmail } from '../utils/outlookMail';
import { copyEmailWithLogoToClipboard, downloadEmlEmail, stripLegacySignature } from '../utils/emailLogoService';
import { MissingDocsEmailModal } from './MissingDocsEmailModal';
import { DemandeSitePanel } from './DemandeSitePanel';
import { clientParTelephone } from './AppelClientView';
import { OnboardingPanel } from './OnboardingPanel';
import { PiecesTrackingPanel } from './PiecesTrackingPanel';
import { AcceptationPanel, isAccepted } from './AcceptationPanel';
import { EmailComposerModal } from './EmailComposerModal';
import { DossierNotesWorkspace, NotesTab } from './DossierNotesWorkspace';
import { ContactLinks } from './ContactLinks';
import { fetchLegalDocuments } from '../utils/filesApi';
import { Search, FileText, Send, Calendar, Sparkles, ChevronLeft, Plus, FileSpreadsheet, Download, User, ArrowRight, Check, Copy, Mic, PhoneCall, PhoneOff, Video, Mail, Loader2, Trash2 } from 'lucide-react';

interface CrmProspectsViewProps {
  prospects: ProspectClient[];
  selectedProspect: ProspectClient;
  currentUser?: UserProfile;
  onSelectProspect: (prospect: ProspectClient) => void;
  onUpdateProspect: (updated: ProspectClient) => void;
  onAdvanceStage: (prospectId: number, nextStage: number) => void;
  onDeleteProspect?: (id: number) => void;
  onLegalDocsFetched?: (clientId: number) => void;
  onOpenMandats: () => void;
  missions: MissionItem[];
  /** Le numéro saisi est celui d'un client : ouvrir l'appel client */
  onAppelClient?: (c: ProspectClient) => void;
  /** Appel entrant d'un numéro inconnu : ouvre une nouvelle fiche avec ce numéro (jeton incrémenté à chaque appel) */
  newDraft?:boolean;onDraftOpened?:()=>void;
  appelEntrant?: { numero: string; n: number };
}

import { createTicket, expertParDefaut, fetchPersonnes, fetchTickets, relanceTicket } from '../utils/ticketsApi';
import { nomDe } from '../utils/me';
export const WORKFLOW_STAGES = [
  { num: 1, label: '1. Appel & Fiche', sub: 'Prise de contact & synthèse' },
  { num: 2, label: '2. RDV Expert', sub: 'Rendez-vous & notes de l’expert' },
  { num: 3, label: '3. Acceptation', sub: 'Fiche d’acceptation du client' },
  { num: 4, label: '4. Missions & honoraires', sub: 'Proposition chiffrée' },
  { num: 5, label: '5. Pièces demandées', sub: 'Demande & contrôle des pièces' },
  { num: 6, label: '6. BDD, LM & signature', sub: 'Base → LM → création du dossier' },
];

/** Étape terminée, d'après les données réellement enregistrées dans la fiche. */
export const stepDone = (p: ProspectClient, n: number): boolean => {
  switch (n) {
    case 1:
      return Boolean(p.synthesisSentAt || (p.stage || 0) >= 2);
    case 2:
      return Boolean(p.rdvSyntheseValideeAt || p.rdvInvitationSentAt || (p.stage || 0) >= 3);
    case 3:
      return isAccepted(p);
    case 4:
      return (p.missionsSelectionnees || []).length > 0 && (p.honoHT || 0) > 0;
    case 5:
      return Boolean(p.onboarding?.piecesRecuesAt);
    case 6:
      return Boolean(p.onboarding?.lmSigneeAt);
    default:
      return false;
  }
};


/** Prospect dont la synthèse a été transmise à l'expert, qui ne l'a pas encore contacté (ni RDV fixé). */
const isAwaitingExpert = (p: ProspectClient) =>
  !p.expertContactedAt && (p.stage || 0) < 3 && (Boolean(p.synthesisSentAt) || p.stage === 2);

const daysSince = (iso?: string) => (iso ? Math.max(0, Math.floor((Date.now() - new Date(iso).getTime()) / 86_400_000)) : 0);

const getExpertEmail = (p: ProspectClient) =>
  p.expertComptable?.toLowerCase().includes('hadid')
    ? 'k.hadid@q3expertise.fr'
    : getStoredAdvancedSettings().emailExpertDefault || 'f.morouche@q3expertise.fr';

export const CrmProspectsView: React.FC<CrmProspectsViewProps> = ({
  prospects,
  selectedProspect,
  currentUser = USERS_LIST[0],
  onSelectProspect,
  onUpdateProspect,
  onAdvanceStage,
  onDeleteProspect,
  onLegalDocsFetched,
  onAppelClient,
  appelEntrant,newDraft,onDraftOpened,
  onOpenMandats,
  missions,
}) => {
  // Étape affichée : conservée pour la fiche (retour depuis « Lettre de mission & mandats » sur la même étape)
  const [activeStep, setActiveStepState] = useState<number>(() => {
    try {
      return Number(sessionStorage.getItem(`q3_etape_${selectedProspect.id}`)) || 1;
    } catch {
      return 1;
    }
  });
  const setActiveStep = (n: number) => {
    setActiveStepState(n);
    try {
      sessionStorage.setItem(`q3_etape_${selectedProspectRef.current?.id ?? selectedProspect.id}`, String(n));
    } catch {
      /* stockage indisponible */
    }
  };

  // Équipe dynamique
  const [team] = useState<UserProfile[]>(() => getStoredTeamList());
  // Notes et synthèse de l'appel : aussi hautes que possible sans faire défiler la page
  const notesRef = useFillHeight<HTMLTextAreaElement>(52);
  const syntheseRef = useFillHeight<HTMLTextAreaElement>(104);

  // Appel téléphonique en direct & Reconnaissance vocale & Audio VU-mètre
  const [isCalling, setIsCalling] = useState(false);
  const [callDuration, setCallDuration] = useState(0);
  const [micVolume, setMicVolume] = useState<number>(0);
  const [liveInterimTranscript, setLiveInterimTranscript] = useState<string>('');
  const recognitionRef = useRef<any>(null);
  const transcribingRef = useRef(false);
  const [transcribing, setTranscribing] = useState(false);
  const transcriptionAllowed = getStoredAdvancedSettings().transcriptionEnabled !== false;
  const toggleTranscription = () => {
    const rec = recognitionRef.current;
    if (!rec) return;
    if (transcribingRef.current) {
      transcribingRef.current = false;
      setTranscribing(false);
      setLiveInterimTranscript('');
      try {
        rec.stop();
      } catch {
        /* déjà arrêtée */
      }
    } else {
      transcribingRef.current = true;
      setTranscribing(true);
      try {
        rec.start();
      } catch {
        /* déjà démarrée */
      }
    }
  };
  const mediaStreamRef = useRef<MediaStream | null>(null);
  const audioContextRef = useRef<any>(null);
  const isCallingRef = useRef<boolean>(false);
  const hasSpokenRef = useRef<boolean>(false);

  // Recherche SIREN & BAN adresse
  const [sirenLoading, setSirenLoading] = useState(false);
  const [sirenError, setSirenError] = useState<string | null>(null);
  const [legalDocsReport, setLegalDocsReport] = useState<string | null>(null);
  const [adresseSuggestions, setAdresseSuggestions] = useState<BanAdresseResult[]>([]);

  // Modals & Notifs & Emails
  const [leaveGuard, setLeaveGuard] = useState<{ next: () => void } | null>(null);
  const [notesWorkspace, setNotesWorkspace] = useState<NotesTab | null>(null);
  const [urgentOnly, setUrgentOnly] = useState(false);
  const [showLost, setShowLost] = useState<'' | 'perdus' | 'supprimes'>('');
  const [composerOpen, setComposerOpen] = useState(false);
  const [emailMissingDocsModalOpen, setEmailMissingDocsModalOpen] = useState(false);
  const [notificationMsg, setNotificationMsg] = useState<string | null>(null);
  
  // E-mail Client (RDV Teams & Visio)
  const [clientEmailPreviewOpen, setClientEmailPreviewOpen] = useState(false);
  const [clientEmailEditableSubject, setClientEmailEditableSubject] = useState<string>('');
  const [clientEmailEditableBody, setClientEmailEditableBody] = useState<string>('');
  const [clientEmailRecipient, setClientEmailRecipient] = useState<string>('');

  // E-mail Expert (Synthèse d'Appel)
  const [expertEmailPreviewOpen, setExpertEmailPreviewOpen] = useState(false);
  const [expertEmailEditableSubject, setExpertEmailEditableSubject] = useState<string>('');
  const [expertEmailEditableBody, setExpertEmailEditableBody] = useState<string>('');
  const [expertEmailRecipient, setExpertEmailRecipient] = useState<string>('');

  // Nouveau Prospect Form State

  // Réf toujours à jour du prospect sélectionné pour les timers et reconnaissance vocale
  const selectedProspectRef = useRef(selectedProspect);
  useEffect(() => {
    selectedProspectRef.current = selectedProspect;
  }, [selectedProspect]);
  const onUpdateProspectRef = useRef(onUpdateProspect);
  onUpdateProspectRef.current = onUpdateProspect;

  // Mise à jour à partir de la version la plus récente de la fiche. Indispensable pour les
  // callbacks asynchrones (reconnaissance vocale, minuteurs) qui sinon réécrivaient une copie
  // périmée de la fiche et effaçaient par exemple la synthèse.
  const updateLatestField = (field: keyof ProspectClient, value: any) => {
    const updated = { ...selectedProspectRef.current, [field]: value };
    selectedProspectRef.current = updated;
    onUpdateProspectRef.current(updated);
  };
  const [synthesisPending, setSynthesisPending] = useState(false);
  const [mailSending, setMailSending] = useState(false);
  const [speechIssue, setSpeechIssue] = useState<string | null>(null);
  const outlookDirect = isOutlookSendConfigured();

  // LIAISON STRICTE & AUTOMATIQUE : Compte connecté (currentUser) = Nom ayant pris l'appel
  const activeCollabTag = `${currentUser.prenom.charAt(0)}. ${currentUser.nom}`;
  // Tous les e-mails sont signés automatiquement par le collaborateur connecté
  const currentSender = {
    senderName: `${currentUser.prenom} ${currentUser.nom}`.trim(),
    senderTitle: currentUser.titre || currentUser.roleLabel,
    senderEmail: currentUser.email,
    senderPhone: currentUser.tel,
  };
  useEffect(() => {
    if (selectedProspect && selectedProspect.collaborateur !== activeCollabTag) {
      // Uniquement quand l'appel est réellement pris : la simple consultation d'une fiche
      // ne doit pas réattribuer le prospect au collaborateur qui la regarde.
      if (isCalling) {
        updateLatestField('collaborateur', activeCollabTag);
      }
    }
  }, [currentUser.id, activeStep, isCalling]);

  // Synchronisation ref isCalling
  useEffect(() => {
    isCallingRef.current = isCalling;
  }, [isCalling]);


  // Helper date française (DD/MM/YYYY)
  const formatDateFrench = (dateStr?: string) => {
    if (!dateStr) return '';
    if (dateStr.includes('/')) return dateStr;
    const parts = dateStr.split('-');
    if (parts.length === 3) {
      return `${parts[2]}/${parts[1]}/${parts[0]}`;
    }
    return dateStr;
  };

  // Chronomètre de l'appel, Flux Audio, Détection Vocale & Retranscription en direct
  useEffect(() => {
    let timer: any = null;
    let elapsedSeconds = 0;

    if (isCalling) {
      isCallingRef.current = true;
      hasSpokenRef.current = false;

      // 1. Capture microphone & VU-mètre via Web Audio API
      if (navigator.mediaDevices && navigator.mediaDevices.getUserMedia) {
        navigator.mediaDevices.getUserMedia({ audio: true })
          .then((stream) => {
            if (!isCallingRef.current) {
              stream.getTracks().forEach((t) => t.stop());
              return;
            }
            mediaStreamRef.current = stream;
            try {
              const AudioContextClass = window.AudioContext || (window as any).webkitAudioContext;
              if (AudioContextClass) {
                const ctx = new AudioContextClass();
                audioContextRef.current = ctx;
                const analyser = ctx.createAnalyser();
                analyser.fftSize = 256;
                const source = ctx.createMediaStreamSource(stream);
                source.connect(analyser);
                const dataArray = new Uint8Array(analyser.frequencyBinCount);

                const checkVolume = () => {
                  if (!isCallingRef.current || !mediaStreamRef.current) return;
                  analyser.getByteFrequencyData(dataArray);
                  let sum = 0;
                  for (let i = 0; i < dataArray.length; i++) sum += dataArray[i];
                  const avg = sum / dataArray.length;
                  const vol = Math.min(100, Math.round((avg / 128) * 100));
                  setMicVolume(vol);
                  if (vol > 15) {
                    hasSpokenRef.current = true;
                  }
                  requestAnimationFrame(checkVolume);
                };
                checkVolume();
              }
            } catch (err) {
              console.warn("AudioContext non initialisé", err);
            }
          })
          .catch((err) => {
            console.warn("Accès microphone direct non autorisé ou sandbox iframe", err);
          });
      }

      // 2. Reconnaissance vocale Web Speech API avec gestion d'erreurs et reprise
      const SpeechRecognition = (window as any).SpeechRecognition || (window as any).webkitSpeechRecognition;
      if (!SpeechRecognition) {
        setSpeechIssue('Dictée vocale non disponible dans ce navigateur : utilisez Google Chrome ou Microsoft Edge. Vous pouvez saisir les notes au clavier.');
      }
      if (SpeechRecognition) {
        try {
          const rec = new SpeechRecognition();
          rec.lang = 'fr-FR';
          rec.continuous = true;
          rec.interimResults = true;
          rec.maxAlternatives = 1;

          rec.onstart = () => {
            setSpeechIssue(null);
          };

          rec.onresult = (event: any) => {
            hasSpokenRef.current = true;
            let interim = '';
            let finalTranscript = '';

            for (let i = event.resultIndex; i < event.results.length; i++) {
              const res = event.results[i];
              if (res.isFinal) {
                finalTranscript += res[0].transcript + ' ';
              } else {
                interim += res[0].transcript;
              }
            }

            if (interim) {
              setLiveInterimTranscript(interim);
            }

            if (finalTranscript.trim()) {
              setLiveInterimTranscript('');
              const prevNotes = selectedProspectRef.current.callNotes || '';
              const cleanSpeech = finalTranscript.trim();
              if (!prevNotes.endsWith(cleanSpeech)) {
                const updated = prevNotes ? `${prevNotes}\n• ${cleanSpeech}` : `• ${cleanSpeech}`;
                updateLatestField('callNotes', updated);
              }
            }
          };

          rec.onerror = (e: any) => {
            if (e.error === 'no-speech' || e.error === 'aborted') return;
            console.warn('SpeechRecognition notice:', e.error);
            const messages: Record<string, string> = {
              'not-allowed': 'Micro refusé : cliquez sur le cadenas à gauche de l\u2019adresse du site et autorisez le micro.',
              'service-not-allowed': 'Dictée bloquée par le navigateur : utilisez Google Chrome ou Microsoft Edge.',
              'audio-capture': 'Aucun micro détecté : vérifiez qu\u2019un micro est branché et sélectionné.',
              network: 'Dictée interrompue : la reconnaissance vocale nécessite une connexion Internet.',
            };
            setSpeechIssue(messages[e.error] || `Dictée indisponible (${e.error}).`);
          };

          rec.onend = () => {
            if (isCallingRef.current && transcribingRef.current) {
              setTimeout(() => {
                if (isCallingRef.current && transcribingRef.current) {
                  try { rec.start(); } catch (e) {}
                }
              }, 250);
            }
          };

          recognitionRef.current = rec;
          // RGPD : transcription désactivable par l'administrateur, et à démarrer/arrêter par le collaborateur
          transcribingRef.current = getStoredAdvancedSettings().transcriptionEnabled !== false;
          setTranscribing(transcribingRef.current);
          if (transcribingRef.current) {
            rec.start();
          }
        } catch (e) {
          console.warn("SpeechRecognition init warning:", e);
        }
      }

      // 3. Chronomètre de l'appel
      timer = setInterval(() => {
        elapsedSeconds += 1;
        setCallDuration(elapsedSeconds);
      }, 1000);
    } else {
      isCallingRef.current = false;
      setCallDuration(0);
      setMicVolume(0);
      setLiveInterimTranscript('');

      if (mediaStreamRef.current) {
        mediaStreamRef.current.getTracks().forEach((t) => t.stop());
        mediaStreamRef.current = null;
      }
      if (audioContextRef.current) {
        try { audioContextRef.current.close(); } catch (e) {}
        audioContextRef.current = null;
      }
      if (recognitionRef.current) {
        try { recognitionRef.current.stop(); } catch (e) {}
        recognitionRef.current = null;
      }
    }

    return () => {
      isCallingRef.current = false;
      if (timer) clearInterval(timer);
      if (mediaStreamRef.current) {
        mediaStreamRef.current.getTracks().forEach((t) => t.stop());
        mediaStreamRef.current = null;
      }
      if (audioContextRef.current) {
        try { audioContextRef.current.close(); } catch (e) {}
        audioContextRef.current = null;
      }
      if (recognitionRef.current) {
        try { recognitionRef.current.stop(); } catch (e) {}
      }
    };
  }, [isCalling]);

  const formatTimer = (sec: number) => {
    const m = Math.floor(sec / 60);
    const s = sec % 60;
    return `${m.toString().padStart(2, '0')}:${s.toString().padStart(2, '0')}`;
  };

  const showNotif = (msg: string) => {
    setNotificationMsg(msg);
    setTimeout(() => setNotificationMsg(null), 3000);
  };

  // ─── Nouvel appel : formulaire vierge, sans écraser la fiche affichée ──────
  const draftHasContent = (p: ProspectClient) =>
    [p.raisonSociale, p.repNom, p.repPrenom, p.repTel, p.repMail, p.siren, p.callNotes, p.callSynthese].some((v) => String(v || '').trim());

  /** Avant de quitter la fiche affichée : un brouillon rempli demande confirmation, un brouillon vide est supprimé. */
  const guardLeave = (next: () => void) => {
    if (isCalling) {
      alert('Un appel est en cours : raccrochez avant de changer de fiche.');
      return;
    }
    const cur = selectedProspectRef.current;
    if (cur?.brouillon) {
      if (draftHasContent(cur)) {
        setLeaveGuard({ next });
        return;
      }
      onDeleteProspect?.(cur.id);
    }
    next();
  };

  const createBlankProspect = (): ProspectClient => ({
    id: Date.now(),
    stage: 0 as any,
    statut: 'PROSPECT',
    brouillon: true,
    forme: '',
    raisonSociale: '',
    isSocieteACreer: false,
    siren: '',
    siret: '',
    rcs: '',
    codeApe: '',
    activite: '',
    siegeSociale: '',
    cpSiege: '',
    villeSiege: '',
    capital: 0,
    dateLM: '',
    dateCrea: new Date().toLocaleDateString('fr-FR'),
    debutFacturation: '',
    datePrlv: '',
    paysBq: 'FR',
    iban: '',
    codeBic: '',
    banqueNom: '',
    repCiv: 'M.',
    repNom: '',
    repPrenom: '',
    repTel: '',
    repMail: '',
    collaborateur: activeCollabTag,
    expertComptable: '',
    source: 'Appel entrant',
    caEstime: 0,
    effectif: 0,
    nbrEcritures: 0,
    honoHT: 0,
    ttcMois: 0,
    periodicite: 'Mensuelle',
    exercice: '',
    tva: '',
    callNotes: '',
    callSynthese: '',
    rdvDate: '',
    rdvHour: '',
    rdvTeamsLink: '',
    missionsSelectionnees: [],
    historique: [{ at: new Date().toLocaleString('fr-FR'), msg: `Nouvel appel pris par ${currentUser.prenom} ${currentUser.nom}` }],
  } as unknown as ProspectClient);

  const startNewCall = (numero?: string,record=true) =>
    guardLeave(() => {
      const blank = { ...createBlankProspect(), ...(numero ? { repTel: numero } : {}) };
      selectedProspectRef.current = blank;
      onUpdateProspect(blank);
      onSelectProspect(blank);
      setActiveStep(1);
      setLegalDocsReport(null);
      setSirenError(null);
      setIsCalling(record);
      showNotif(!record?'Nouvelle fiche, micro désactivé':'Nouvel appel : fiche vierge ouverte, transcription en cours.');
    });

  // Appel entrant d'un numéro inconnu (ou saisi à la main) : nouvelle fiche avec le numéro
  const lastAppel = useRef(0);
  const started=useRef(false);
  const [focusNotes,setFocusNotes]=useState(false);
  const [lookup,setLookup]=useState('');
  useEffect(()=>{if(newDraft&&!started.current){started.current=true;startNewCall(undefined,false);onDraftOpened?.()}},[newDraft]);
  useEffect(() => {
    if (!appelEntrant || appelEntrant.n === lastAppel.current) return;
    lastAppel.current = appelEntrant.n;
    startNewCall(appelEntrant.numero);
  }, [appelEntrant?.n]);

  const saveDraft = () => {
    const cur = selectedProspectRef.current;
    if (!String(cur.raisonSociale || cur.repNom || cur.repTel || cur.repMail || '').trim()) {
      alert('Renseignez au moins le nom de la société ou du contact, son téléphone ou son e-mail.');
      return false;
    }
    const updated = { ...cur, brouillon: false, historique: [...(cur.historique || []), { at: new Date().toLocaleString('fr-FR'), msg: 'Fiche enregistrée' }] };
    selectedProspectRef.current = updated;
    onUpdateProspectRef.current(updated);
    showNotif('✓ Fiche prospect enregistrée');
    return true;
  };

  /** Appel d'un prospect existant : les notes du nouvel appel s'ajoutent à la suite, rien n'est écrasé. */
  const startCallOnCurrent = () => {
    const cur = selectedProspectRef.current;
    if (!cur.brouillon && (cur.callNotes || '').trim()) {
      if (!window.confirm(`Nouvel appel avec ${cur.raisonSociale || cur.repNom || 'ce prospect'} ?\nLes notes de cet appel s'ajouteront à la suite des précédentes.\n\nPour un autre interlocuteur, utilisez plutôt « Nouvel appel » en haut de l'écran.`)) return;
      updateLatestField('callNotes', `${cur.callNotes!.replace(/\s+$/, '')}\n\n--- Appel du ${new Date().toLocaleString('fr-FR', { dateStyle: 'short', timeStyle: 'short' })} ---\n`);
    }
    setIsCalling(true);
    updateLatestField('collaborateur', activeCollabTag);
  };

  const toggleUrgent = () => {
    const cur = selectedProspectRef.current;
    const urgent = !cur.urgent;
    const updated = {
      ...cur,
      urgent,
      urgentAt: urgent ? new Date().toISOString() : undefined,
      historique: [...(cur.historique || []), { at: new Date().toLocaleString('fr-FR'), msg: urgent ? `Signalé URGENT par ${currentUser.prenom} ${currentUser.nom}` : `Statut urgent retiré par ${currentUser.prenom} ${currentUser.nom}` }],
    };
    selectedProspectRef.current = updated;
    onUpdateProspectRef.current(updated);
  };

  // 1. Recherche automatique SIREN INSEE
  const handleSearchSiren = async (sirenValue: string) => {
    const cleaned = sirenValue.replace(/\s/g, '');
    if (cleaned.length < 9) return;

    setSirenLoading(true);
    setSirenError(null);

    const result = await fetchEntrepriseBySiren(cleaned);
    setSirenLoading(false);

    if (result) {
      const updated: ProspectClient = {
        ...selectedProspect,
        siren: result.siren,
        siret: result.siege.siret || '',
        raisonSociale: result.nom_complet || result.nom_raison_sociale,
        forme: (result.forme_juridique as any) || selectedProspect.forme,
        siegeSociale: result.siege.adresse,
        cpSiege: result.siege.code_postal,
        villeSiege: result.siege.commune,
        codeApe: result.activite_principale || selectedProspect.codeApe,
        activite: result.activite_principale_libelle || selectedProspect.activite,
        isSocieteACreer: false,
      };

      if (result.dirigeants && result.dirigeants.length > 0) {
        const d = result.dirigeants[0];
        updated.repNom = d.nom.toUpperCase();
        updated.repPrenom = d.prenoms ? d.prenoms.split(' ')[0] : updated.repPrenom;
      }

      onUpdateProspect(updated);
      showNotif(`✓ Données INSEE récupérées : ${result.nom_complet} (${result.forme_juridique}) — téléchargement des documents officiels…`);

      // Téléchargement automatique de l'avis de situation INSEE et de l'extrait RNE (INPI),
      // rangés dans « G - Juridique » du dossier client
      fetchLegalDocuments(updated.id, result.siren, updated.siret || '')
        .then((results) => {
          const ok = results.filter((r) => r.ok);
          const ko = results.filter((r) => !r.ok);
          if (ok.length) onLegalDocsFetched?.(updated.id);
          setLegalDocsReport(
            [
              ...ok.map((r) => `✓ ${r.label} rangé dans G - Juridique`),
              ...ko.map((r) => `✗ ${r.label} indisponible (${r.error})`),
            ].join('\n'),
          );
        })
        .catch((err) => setLegalDocsReport(`✗ Documents officiels non téléchargés : ${err.message}`));
    } else {
      setSirenError("Aucune entreprise trouvée pour ce SIREN. Vérifiez le numéro ou cochez « Société en cours de création ».");
    }
  };

  // 2. Recherche automatique de la ville par Code Postal
  const handlePostalCodeChange = async (cp: string) => {
    handleUpdateField('cpSiege', cp);
    if (cp.replace(/\s/g, '').length === 5) {
      const city = await fetchCityByPostalCode(cp);
      if (city) {
        handleUpdateField('villeSiege', city);
      }
    }
  };

  // 3. Autocomplétion d'adresses Base Adresse Nationale (BAN)
  const handleAdresseChange = async (addr: string) => {
    handleUpdateField('siegeSociale', addr);
    if (addr.length >= 4) {
      const list = await searchAdressesBan(addr);
      setAdresseSuggestions(list);
    } else {
      setAdresseSuggestions([]);
    }
  };

  const handleSelectAdresseSuggestion = (s: BanAdresseResult) => {
    handleUpdateField('siegeSociale', s.name || s.label);
    handleUpdateField('cpSiege', s.postcode);
    handleUpdateField('villeSiege', s.city);
    setAdresseSuggestions([]);
  };

  // Mise à jour d'un dossier précis (l'utilisateur a pu changer de fiche pendant un appel à Microsoft)
  const prospectsRef = useRef(prospects);
  prospectsRef.current = prospects;
  const updateProspectById = (id: number, patch: Partial<ProspectClient>) => {
    const base = selectedProspectRef.current.id === id ? selectedProspectRef.current : prospectsRef.current.find((x) => x.id === id);
    if (!base) return;
    const updated = { ...base, ...patch };
    if (selectedProspectRef.current.id === id) selectedProspectRef.current = updated;
    onUpdateProspectRef.current(updated);
  };

  /**
   * Réunion Teams automatique : dès que la date ET le créneau sont choisis, la réunion est créée dans le calendrier
   * Outlook (lien unique fourni par Microsoft) ; si on change la date ou l'heure, la même réunion est déplacée.
   */
  const [teamsSync, setTeamsSync] = useState<{ busy: boolean; error: string | null }>({ busy: false, error: null });
  const syncTeamsMeeting = async (date?: string, hour?: string) => {
    const ph = parseHour(hour);
    if (!date || !ph || !isOutlookSendConfigured()) return;
    const cur = selectedProspectRef.current;
    const startLocal = `${date}T${String(ph.h).padStart(2, '0')}:${String(ph.m).padStart(2, '0')}:00`;
    if (cur.rdvEventId && cur.rdvEventSlot === startLocal) return;
    if (cur.rdvTeamsLink && !cur.rdvEventId) return; // lien collé à la main : on n'en crée pas un second
    const id = cur.id;
    setTeamsSync({ busy: true, error: null });
    try {
      if (cur.rdvEventId) {
        const url = await moveTeamsMeeting(cur.rdvEventId, { startLocal, durationMinutes: 60, organizerEmail: currentUser.email });
        updateProspectById(id, { rdvEventSlot: startLocal, ...(url ? { rdvTeamsLink: url } : {}) });
        showNotif('✓ Réunion Teams déplacée (même lien)');
      } else {
        const { joinUrl, eventId } = await createTeamsMeeting({
          subject: `Rendez-vous Q3 Expertise — ${[cur.forme, cur.raisonSociale].filter(Boolean).join(' ') || [cur.repPrenom, cur.repNom].filter(Boolean).join(' ')}`,
          startLocal,
          durationMinutes: 60,
          organizerEmail: currentUser.email,
        });
        updateProspectById(id, { rdvTeamsLink: joinUrl, rdvEventId: eventId, rdvEventSlot: startLocal });
        showNotif('✓ Réunion Teams créée dans votre calendrier');
      }
      setTeamsSync({ busy: false, error: null });
    } catch (e: any) {
      setTeamsSync({ busy: false, error: e.message });
    }
  };

  const handleUpdateField = (field: keyof ProspectClient, value: any) => {
    const updated = { ...selectedProspect, [field]: value };
    if (field === 'honoHT') {
      const num = parseFloat(value) || 0;
      updated.ttcMois = calculateTtcMensuel(num);
    }
    if (field === 'ttcMois') {
      const num = parseFloat(value) || 0;
      updated.honoHT = calculateHonoAnnuelFromTtc(num);
    }
    onUpdateProspect(updated);
  };

  // Gestion spécifique de la case "Société en cours de création" : TOUT REMETTRE EN VIERGE EN DESSOUS
  const handleToggleSocieteACreer = (checked: boolean) => {
    if (checked) {
      // Si la case est cochée, tout en dessous devient VIERGE
      const resetProspect: ProspectClient = {
        ...selectedProspect,
        isSocieteACreer: true,
        siren: '',
        siret: '',
        raisonSociale: '',
        forme: '' as any,
        codeApe: '',
        activite: '',
        siegeSociale: '',
        cpSiege: '',
        villeSiege: '',
      };
      onUpdateProspect(resetProspect);
      setSirenError(null);
      showNotif("Société en cours de création : champs réinitialisés à blanc.");
    } else {
      // Décoché
      const restored = {
        ...selectedProspect,
        isSocieteACreer: false,
        forme: 'SASU' as FormeJuridique,
      };
      onUpdateProspect(restored);
    }
  };

  // ─── Relances du prospect en attente du contact de l'expert ────────────────
  const [relanceFormOpen, setRelanceFormOpen] = useState(false);
  const [relanceNote, setRelanceNote] = useState('');
  const [relanceNotifyExpert, setRelanceNotifyExpert] = useState(true);
  const [relanceSending, setRelanceSending] = useState(false);

  const nowFr = () =>
    `${new Date().toLocaleDateString('fr-FR')} ${new Date().toLocaleTimeString('fr-FR', { hour: '2-digit', minute: '2-digit' })}`;

  const handleRecordRelance = async () => {
    const latest = selectedProspectRef.current;
    const relances = [...(latest.relances || []), { at: new Date().toISOString(), by: activeCollabTag, note: relanceNote.trim() || undefined }];
    const n = relances.length;
    const updated: ProspectClient = {
      ...latest,
      relances,
      historique: [
        ...(latest.historique || []),
        { at: nowFr(), msg: `Relance n°${n} du prospect (expert pas encore en contact) — notée par ${currentUser.prenom} ${currentUser.nom}${relanceNote.trim() ? ` : ${relanceNote.trim()}` : ''}` },
      ],
    };
    selectedProspectRef.current = updated;
    onUpdateProspectRef.current(updated);

    if (relanceNotifyExpert) {
      // L'expert est prévenu par son ticket : il revient « en attente », passe en urgent, relance tracée
      setRelanceSending(true);
      try {
        const open = (await fetchTickets()).find((t) => t.dossierId === updated.id && t.type === 'prospect' && (t.statut === 'a_faire' || t.statut === 'en_cours'));
        if (open) {
          await relanceTicket(open.id, relanceNote.trim() ? `Message du prospect : ${relanceNote.trim()}` : `Le prospect attend toujours votre appel (relance n°${n}).`, true);
          showNotif(`✓ Relance enregistrée — ticket #${open.numero} relancé et passé en urgent`);
        } else {
          const expert = expertParDefaut(await fetchPersonnes());
          if (!expert) throw new Error('Aucun compte expert-comptable actif.');
          const t = await createTicket({
            type: 'prospect',
            priorite: 'urgente',
            titre: `RELANCE prospect${n > 1 ? ` (n°${n})` : ''} : ${[updated.forme, updated.raisonSociale].filter(Boolean).join(' ') || updated.repNom || ''}`,
            description: `${relanceNote.trim() ? `Message du prospect : ${relanceNote.trim()}\n\n` : ''}${descriptionProspect(updated)}`,
            assigneA: expert,
            dossierId: updated.id,
          });
          showNotif(`✓ Relance enregistrée — ticket urgent #${t.numero} créé pour l’expert`);
        }
      } catch (err: any) {
        alert(`Relance enregistrée, mais le ticket de l'expert n'a pas été mis à jour : ${err.message}`);
      } finally {
        setRelanceSending(false);
      }
    } else {
      showNotif(`✓ Relance n°${n} enregistrée`);
    }
    setRelanceNote('');
    setRelanceFormOpen(false);
  };

  const handleMarkLost = () => {
    const motif = window.prompt('Prospect perdu — motif (facultatif) :', '');
    if (motif === null) return;
    const latest = selectedProspectRef.current;
    const updated: ProspectClient = {
      ...latest,
      statut: 'PERDU',
      urgent: false,
      perdu: { at: new Date().toISOString(), par: `${currentUser.prenom} ${currentUser.nom}`, motif: motif.trim() || undefined },
      historique: [...(latest.historique || []), { at: nowFr(), msg: `Prospect classé perdu par ${currentUser.prenom} ${currentUser.nom}${motif.trim() ? ` : ${motif.trim()}` : ''}` }],
    };
    selectedProspectRef.current = updated;
    onUpdateProspectRef.current(updated);
    showNotif('✓ Prospect rangé dans « Perdus »');
  };
  const handleReactivate = () => {
    const latest = selectedProspectRef.current;
    const updated: ProspectClient = { ...latest, statut: 'PROSPECT', perdu: undefined, historique: [...(latest.historique || []), { at: nowFr(), msg: `Prospect réactivé par ${currentUser.prenom} ${currentUser.nom}` }] };
    selectedProspectRef.current = updated;
    onUpdateProspectRef.current(updated);
    showNotif('✓ Prospect réactivé');
  };

  const handleExpertContacted = () => {
    const latest = selectedProspectRef.current;
    const updated: ProspectClient = {
      ...latest,
      expertContactedAt: new Date().toISOString(),
      historique: [
        ...(latest.historique || []),
        { at: nowFr(), msg: `L'expert a pris contact avec le prospect (indiqué par ${currentUser.prenom} ${currentUser.nom})` },
      ],
    };
    selectedProspectRef.current = updated;
    onUpdateProspectRef.current(updated);
    showNotif('✓ Contact de l’expert enregistré');
  };

  // 4. Synthèse d'appel : rédigée au raccrochage (IA si configurée, sinon version locale), ou à la demande
  const generateSynthesis = async (): Promise<'ia' | 'local'> => {
    const ctx = {
      expertFirstName: expertFirstNameFrom(selectedProspectRef.current.expertComptable, team),
      collaboratorFirstName: currentUser.prenom,
    };
    let text = '';
    let source: 'ia' | 'local' = 'local';
    if ((selectedProspectRef.current.callNotes || '').trim()) {
      const ai = await generateAiSynthesis(selectedProspectRef.current, ctx);
      if (ai && 'text' in ai) {
        text = ai.text;
        source = 'ia';
      } else if (ai && 'error' in ai) {
        showNotif(`Rédaction IA indisponible (${ai.error}) : version standard utilisée.`);
      }
    }
    const latest = selectedProspectRef.current;
    if (!text) text = buildCallSynthesis(latest, ctx);
    // Besoins repérés dans les notes et la synthèse : cochés automatiquement (sans retirer ceux déjà choisis)
    const besoins = Array.from(new Set([...(latest.besoinsIdentifies || []), ...detectBesoins(`${latest.callNotes || ''}\n${text}`)]));
    const updated = {
      ...latest,
      callSynthese: text,
      besoinsIdentifies: besoins,
      stage: Math.max(latest.stage || 0, 1) as any,
    };
    selectedProspectRef.current = updated;
    onUpdateProspectRef.current(updated);
    return source;
  };

  const handleHangupAndSynthesize = () => {
    setIsCalling(false);
    setSynthesisPending(true);
    // On laisse ~1,5 s à la reconnaissance vocale pour livrer les dernières phrases prononcées
    setTimeout(async () => {
      try {
        const source = await generateSynthesis();
        showNotif(source === 'ia' ? '✓ Appel terminé : synthèse rédigée (modifiable).' : '✓ Appel terminé : synthèse générée (modifiable).');
      } finally {
        setSynthesisPending(false);
      }
    }, 1500);
  };

  const handleManualSynthesis = async () => {
    if ((selectedProspect.callSynthese || '').trim() && !window.confirm('Remplacer la synthèse actuelle par une nouvelle synthèse générée à partir des notes ?')) {
      return;
    }
    setSynthesisPending(true);
    try {
      await generateSynthesis();
      showNotif('✓ Synthèse générée à partir des notes (modifiable).');
    } finally {
      setSynthesisPending(false);
    }
  };

  // 5 bis. Synthèse transmise à l'expert par ticket interne (plutôt que par e-mail)
  const [ticketSending, setTicketSending] = useState(false);
  const descriptionProspect = (p: ProspectClient) =>
    [
      p.callSynthese || p.callNotes || '',
      '',
      'Coordonnées du dirigeant :',
      `${p.repCiv || ''} ${p.repPrenom || ''} ${p.repNom || ''}`.replace(/\s+/g, ' ').trim(),
      p.repTel ? `Tél : ${p.repTel}` : '',
      p.repMail ? `E-mail : ${p.repMail}` : '',
    ]
      .filter((l, i, a) => l !== '' || a[i - 1] !== '')
      .join('\n');
  const handleSendExpertTicket = async () => {
    setTicketSending(true);
    try {
      const latest = selectedProspectRef.current;
      const personnes = await fetchPersonnes();
      const expert = expertParDefaut(personnes);
      if (!expert) throw new Error('Aucun compte expert-comptable actif.');
      const t = await createTicket({
        type: 'prospect',
        titre: `Prospect à rappeler : ${[latest.forme, latest.raisonSociale].filter(Boolean).join(' ') || latest.repNom || 'nouveau prospect'}`,
        description: descriptionProspect(latest),
        assigneA: expert,
        dossierId: latest.id,
        priorite: latest.urgent ? 'urgente' : 'normale',
      });
      updateLatestField('synthesisSentAt', new Date().toISOString());
      if (selectedProspectRef.current.brouillon) updateLatestField('brouillon', false);
      onAdvanceStage(selectedProspect.id, 2);
      setActiveStep(2);
      showNotif(`✓ Ticket #${t.numero} créé pour ${nomDe(expert)}`);
    } catch (err: any) {
      alert(`Ticket non créé : ${err.message}`);
    } finally {
      setTicketSending(false);
    }
  };

  // 5. Prévisualiser et modifier le mail pour l'expert-comptable avant envoi
  const handleOpenExpertEmailPreview = () => {
    const adv = getStoredAdvancedSettings();
    const expertEmail = getExpertEmail(selectedProspect);

    const socName = selectedProspect.raisonSociale || 'Nouveau Prospect';
    const formName = selectedProspect.forme || '';
    const rawSub = adv.emailSyntheseExpertSubject || 'Synthèse d\'appel prospect : {FORME} {RAISON_SOCIALE}';
    const finalSub = rawSub
      .replace(/\[Fiche Prospect\]\s*/g, '')
      .replace(/\{FORME\}/g, formName)
      .replace(/\{RAISON_SOCIALE\}/g, socName);

    const rawBody = adv.emailSyntheseExpertBodyTemplate || `Bonjour,\n\nVoici la synthèse de l'appel prospect reçu par {COLLABORATEUR} :\n\n{SYNTHESE}\n\nCoordonnées du dirigeant :\nNom : {REPRESENTANT}\nTéléphone : {TELEPHONE}\nEmail : {EMAIL}\n\nMerci de bien vouloir fixer le rendez-vous de découverte.\n\nCordialement,`;
    
    const repName = `${selectedProspect.repCiv || ''} ${selectedProspect.repNom || ''} ${selectedProspect.repPrenom || ''}`.trim() || 'Non renseigné';
    // La synthèse est déjà rédigée comme un mail à l'expert : elle devient le corps du message
    const synthese = (selectedProspect.callSynthese || '').trim();
    const finalBody = /^bonjour/i.test(synthese)
      ? synthese
      : stripLegacySignature(rawBody)
      .replace(/\{COLLABORATEUR\}/g, `${currentUser.prenom} ${currentUser.nom}`)
      .replace(/\{FORME\}/g, formName)
      .replace(/\{RAISON_SOCIALE\}/g, socName)
      .replace(/\{SYNTHESE\}/g, selectedProspect.callSynthese || selectedProspect.callNotes || 'Synthèse de l\'appel en cours')
      .replace(/\{REPRESENTANT\}/g, repName)
      .replace(/\{TELEPHONE\}/g, selectedProspect.repTel || '')
      .replace(/\{EMAIL\}/g, selectedProspect.repMail || '');

    setExpertEmailEditableSubject(finalSub);
    setExpertEmailEditableBody(finalBody);
    setExpertEmailRecipient(expertEmail);
    setExpertEmailPreviewOpen(true);
  };

  const handleConfirmSendExpertEmail = async () => {
    setMailSending(true);
    try {
      const result = await sendCabinetEmail({
        recipient: expertEmailRecipient,
        subject: expertEmailEditableSubject,
        body: expertEmailEditableBody,
        ...currentSender,
      });
      // Début de l'attente du contact de l'expert
      updateLatestField('synthesisSentAt', new Date().toISOString());
      if (selectedProspectRef.current.brouillon) updateLatestField('brouillon', false);
      onAdvanceStage(selectedProspect.id, 2);
      setActiveStep(2);
      setExpertEmailPreviewOpen(false);
      showNotif(result === 'sent' ? `✓ Synthèse envoyée à ${expertEmailRecipient}` : '✓ Messagerie ouverte avec la synthèse');
    } catch (err: any) {
      alert(`L'e-mail n'a pas été envoyé : ${err.message}`);
    } finally {
      setMailSending(false);
    }
  };

  // 6. Prévisualiser et modifier le RDV Teams & Invitation Client avant envoi
  const handleOpenClientEmailPreview = () => {
    if (!selectedProspect.rdvDate || !parseHour(selectedProspect.rdvHour)) {
      alert('Choisissez d’abord la date et le créneau du rendez-vous.');
      return;
    }
    const adv = getStoredAdvancedSettings();
    // Lien Teams : réel uniquement (réunion créée par Outlook à l'envoi, ou lien collé depuis Teams)
    const teamsLink = (selectedProspect.rdvTeamsLink || '').trim();
    if (!teamsLink && !isOutlookSendConfigured()) {
      alert('Collez d’abord le lien de la réunion Teams (créée dans Teams ou dans votre calendrier Outlook).\n\nAstuce : une fois Outlook relié (Paramètres › Connexions › Outlook), la réunion Teams est créée automatiquement à l’envoi.');
      return;
    }
    const rdvDateRaw = selectedProspect.rdvDate || '';
    const dateFr = formatDateFrench(rdvDateRaw);
    const rdvHour = selectedProspect.rdvHour || '';
    const repName = `${selectedProspect.repCiv || 'M.'} ${selectedProspect.repNom || ''}`.trim();

    const rawSub = adv.emailRdvTeamsSubject || 'Confirmation de votre rendez-vous avec SAS Q3 EXPERTISE ({DATE_RDV} à {HEURE_RDV})';
    const finalSub = rawSub
      .replace(/\{DATE_RDV\}/g, dateFr)
      .replace(/\{HEURE_RDV\}/g, formatHour(rdvHour))
      .replace(/\{RAISON_SOCIALE\}/g, selectedProspect.raisonSociale || '')
      .replace(/\{FORME\}/g, selectedProspect.forme || '');

    const rawBody = adv.emailRdvTeamsBodyTemplate || `Bonjour {REPRESENTANT},\n\nNous vous confirmons notre rendez-vous d'échange en visioconférence Microsoft Teams prévu le {DATE_RDV} à {HEURE_RDV}.\n\nLien de connexion direct Teams :\n{TEAMS_LINK}\n\nOrdre du jour de l'échange :\n- Présentation de votre activité ({ACTIVITE})\n- Échange sur vos attentes et calendrier de vos déclarations fiscales\n- Présentation des 4 pôles de services de Q3 Expertise et proposition tarifaire adaptée.\n\nDans l'attente de cet échange.\n\nBien cordialement,`;

    const finalBody = stripLegacySignature(rawBody)
      .replace(/\{REPRESENTANT\}/g, repName)
      .replace(/\{DATE_RDV\}/g, dateFr)
      .replace(/\{HEURE_RDV\}/g, formatHour(rdvHour))
      .replace(/\{TEAMS_LINK\}/g, teamsLink || '(le lien de connexion Teams figure en bas de cette invitation)')
      .replace(/\{ACTIVITE\}/g, selectedProspect.activite || selectedProspect.raisonSociale || 'projet')
      .replace(/\{EXPERT_COMPTABLE\}/g, selectedProspect.expertComptable || 'Farid Morouche');

    setClientEmailEditableSubject(finalSub);
    setClientEmailEditableBody(finalBody);
    setClientEmailRecipient(selectedProspect.repMail || '');
    setClientEmailPreviewOpen(true);
  };

  const handleConfirmSendClientEmail = async () => {
    const teamsLink = (selectedProspect.rdvTeamsLink || '');
    const rdvDateRaw = selectedProspect.rdvDate || '';
    const rdvHour = selectedProspect.rdvHour || '';

    // A. Invitation calendrier (.ics) : jointe au mail en envoi direct, téléchargée sinon
    const icsEvent = {
      title: `Rendez-vous Découverte Q3 Expertise — ${selectedProspect.forme || ''} ${selectedProspect.raisonSociale || ''}`,
      description: `Rendez-vous de présentation du cabinet Q3 Expertise avec ${selectedProspect.expertComptable}.`,
      startDate: rdvDateRaw,
      startTime: toIcsTime(rdvHour),
      durationMinutes: 60,
      attendeeEmail: clientEmailRecipient || selectedProspect.repMail,
      organizerEmail: currentUser.email || 'contact@q3expertise.fr',
      teamsLink: teamsLink,
    };

    // B. Envoi : réunion Teams créée par Outlook (invitation envoyée par Microsoft), sinon mail + .ics
    setMailSending(true);
    try {
      const direct = isOutlookSendConfigured();
      let sentMsg = '';
      const eventId = selectedProspectRef.current.rdvEventId;
      if (direct && eventId) {
        // Réunion déjà créée automatiquement : on y ajoute les invités, Outlook leur envoie l'invitation avec le lien Teams
        const expertMail = getExpertEmail(selectedProspect);
        await inviteToTeamsMeeting(eventId, {
          recipient: clientEmailRecipient,
          subject: clientEmailEditableSubject,
          body: clientEmailEditableBody,
          ...currentSender,
          attendees: [clientEmailRecipient, expertMail].filter((m, i, a) => m && a.indexOf(m) === i),
        });
        sentMsg = `✓ Invitation Teams envoyée à ${clientEmailRecipient}`;
      } else if (direct && !teamsLink) {
        const p = parseHour(rdvHour)!;
        const expertMail = getExpertEmail(selectedProspect);
        const { joinUrl, eventId } = await createTeamsMeetingInvitation({
          recipient: clientEmailRecipient,
          subject: clientEmailEditableSubject,
          body: clientEmailEditableBody,
          ...currentSender,
          attendees: [clientEmailRecipient, expertMail].filter((m, i, a) => m && a.indexOf(m) === i),
          startLocal: `${rdvDateRaw}T${String(p.h).padStart(2, '0')}:${String(p.m).padStart(2, '0')}:00`,
          durationMinutes: 60,
        });
        updateLatestField('rdvTeamsLink', joinUrl);
        updateLatestField('rdvEventId', eventId);
        sentMsg = `✓ Réunion Teams créée dans votre calendrier, invitation envoyée à ${clientEmailRecipient}`;
      } else {
        if (!direct) generateIcsCalendarFile(icsEvent);
        await sendCabinetEmail({
          recipient: clientEmailRecipient,
          subject: clientEmailEditableSubject,
          body: clientEmailEditableBody,
          ...currentSender,
          attachments: [
            { name: `Rendez-vous Q3 Expertise ${rdvDateRaw}.ics`, contentType: 'text/calendar', text: buildIcsContent(icsEvent) },
          ],
        });
        sentMsg = direct ? `✓ Invitation envoyée à ${clientEmailRecipient}` : '✓ Messagerie ouverte (envoi à faire depuis Outlook), invitation .ics téléchargée';
      }
      if (direct) updateLatestField('rdvInvitationSentAt', new Date().toISOString());
      // RDV fixé avec le prospect : l'expert est considéré comme ayant pris contact
      if (!selectedProspectRef.current.expertContactedAt) updateLatestField('expertContactedAt', new Date().toISOString());
      onAdvanceStage(selectedProspect.id, 3);
      // On reste sur l'étape du rendez-vous : les notes de l'expert restent sous les yeux
      setClientEmailPreviewOpen(false);
      showNotif(sentMsg);
    } catch (err: any) {
      alert(`L'invitation n'a pas été envoyée : ${err.message}`);
    } finally {
      setMailSending(false);
    }
  };

  // 7. Toggle mission & modification tarifaire
  const handleToggleMission = (missionId: string) => {
    const current = selectedProspect.missionsSelectionnees || [];
    const isSelected = current.includes(missionId);
    const updatedList = isSelected
      ? current.filter((id) => id !== missionId)
      : [...current, missionId];

    const selectedMissions = missions.filter((m) => updatedList.includes(m.id));
    const totalAnnuel = selectedMissions.reduce((acc, m) => acc + m.priceAnnualHT, 0);

    const updated = {
      ...selectedProspect,
      missionsSelectionnees: updatedList,
      honoHT: totalAnnuel,
      ttcMois: calculateTtcMensuel(totalAnnuel),
    };
    onUpdateProspect(updated);
  };


  // Liste des prospects
  // Liste des prospects : ni les clients (lettre signée, dossier créé), ni les prospects perdus (rangés à part)
  const lostProspects = prospects.filter((p) => p.statut === 'PERDU' && !p.supprime);
  const deletedProspects = prospects.filter((p) => p.supprime && p.statut !== 'ACTIF');
  const activeProspects =
    showLost === 'perdus' ? lostProspects : showLost === 'supprimes' ? deletedProspects : prospects.filter((p) => !p.supprime && (p.statut === 'PROSPECT' || (p.isTestClient && p.statut !== 'PERDU')));
  const urgentCount = activeProspects.filter((p) => p.urgent).length;
  // Urgences en tête de liste, filtre « urgents uniquement »
  const listedProspects = [...activeProspects]
    .filter((p) => !urgentOnly || p.urgent)
    .sort((a, b) => Number(Boolean(b.urgent)) - Number(Boolean(a.urgent)));
  const relancedCount = activeProspects.filter((p) => isAwaitingExpert(p) && (p.relances?.length || 0) > 0).length;

  return (
    <div className={'space-y-3 text-slate-800 intake '+(focusNotes&&activeStep===1?'notesOnly':'')}>
      {/* 1. Header Bar with Actions (Pennylane Navy Style) */}
      <div className="q3-context bg-[#0b192c] text-white px-4 py-2.5 rounded-2xl shadow-sm border border-slate-800 flex flex-col sm:flex-row sm:items-center justify-between gap-3">
        <details className="pickQ"><summary><small>FICHE PROSPECT　⌄</small><strong>{selectedProspect.raisonSociale||selectedProspect.repNom||'Nouveau prospect'}</strong></summary><div>
          <input type="search" placeholder="Filtrer par nom, SIREN, téléphone" value={lookup} onChange={e=>setLookup(e.target.value)}/>
          <div className="flex flex-wrap items-center gap-2">
            <h1 className="text-base font-bold text-white tracking-tight mr-2">Prospects</h1>
            <label htmlFor="prospect-select" className="text-xs text-slate-300 font-medium">
              Prospect :
            </label>
            <select
              id="prospect-select" onInput={e=>e.currentTarget.closest("details")?.removeAttribute("open")}
              value={selectedProspect.id}
              onChange={(e) => {
                const p = prospects.find((x) => x.id === Number(e.target.value));
                if (p && p.id !== selectedProspect.id) {
                  guardLeave(() => {
                    onSelectProspect(p);
                    setActiveStep(1);
                    setLegalDocsReport(null);
                  });
                }
              }}
              className="max-w-xs min-w-0 bg-slate-800 text-white text-xs font-semibold border border-slate-600 rounded-lg px-2 py-1.5 focus:outline-none focus:ring-1 focus:ring-cyan-400"
            >
              {(listedProspects.some((p) => p.id === selectedProspect.id)
                ? listedProspects
                : [selectedProspect, ...listedProspects]
              ).filter(p=>p.id===selectedProspect.id||[p.raisonSociale,p.repNom,p.siren,p.repTel].join(' ').toLowerCase().includes(lookup.toLowerCase())).map((p) => (
                <option key={p.id} value={p.id}>
                  {p.urgent ? '🔴 URGENT — ' : ''}
                  {(p.relances?.length || 0) > 0 ? `⚠ Relance n°${p.relances!.length} — ` : ''}
                  {p.raisonSociale || p.repNom || (p.brouillon ? 'Nouvel appel (non enregistré)' : 'Sans nom')}
                  {p.raisonSociale && p.repNom ? ` — ${p.repNom}` : ''}
                </option>
              ))}
            </select>
            <span className="text-xs text-slate-400" title="Prospects en cours">{activeProspects.length}</span>
            <button
              type="button"
              onClick={() => setUrgentOnly((v) => !v)}
              aria-pressed={urgentOnly}
              className={`text-xs font-bold rounded-full px-2.5 py-0.5 border ${urgentOnly ? 'bg-red-600 border-red-600 text-white' : 'border-red-400/60 text-red-300 hover:bg-red-500/10'}`}
              title="Afficher uniquement les dossiers urgents"
            >
              {urgentCount} urgent{urgentCount > 1 ? 's' : ''}{urgentOnly ? ' (filtre actif)' : ''}
            </button>
            <div className="flex rounded-full border border-slate-500 overflow-hidden text-xs font-bold" title="Filtrer la liste des prospects">
              {(
                [
                  ['', 'En cours'],
                  ['perdus', `Perdus (${lostProspects.length})`],
                  ['supprimes', `Supprimés (${deletedProspects.length})`],
                ] as const
              ).map(([k, l]) => (
                <button key={k} type="button" onClick={() => setShowLost(k)} className={`px-2.5 py-0.5 ${showLost === k ? 'bg-slate-200 text-slate-900' : 'text-slate-300 hover:bg-white/10'}`}>
                  {l}
                </button>
              ))}
            </div>
            {relancedCount > 0 && (
              <span className="text-xs font-bold text-amber-300 bg-amber-500/15 border border-amber-500/30 rounded-full px-2.5 py-0.5">
                ⚠ {relancedCount} prospect{relancedCount > 1 ? 's' : ''} relance{relancedCount > 1 ? 'nt' : ''} sans contact de l’expert
              </span>
            )}
          </div>
        </div></details>

        <div className="flex flex-wrap xl:flex-nowrap items-center gap-2 text-xs shrink-0">
            <button
              type="button"
              onClick={toggleUrgent}
              aria-pressed={Boolean(selectedProspect.urgent)}
              className={`px-3 py-1.5 rounded-xl font-black tracking-wide border-2 transition-colors ${
                selectedProspect.urgent ? 'bg-red-600 border-red-600 text-white shadow-md' : 'bg-white border-red-300 text-red-600 hover:bg-red-50'
              }`}
              title={selectedProspect.urgent ? 'Cliquer pour retirer le statut urgent' : 'Signaler ce dossier comme urgent'}
            >
              {selectedProspect.urgent ? '● URGENT' : 'URGENT'}
            </button>
            <button
              type="button"
              onClick={() => {
                setRelanceNotifyExpert(true);
                setRelanceFormOpen(true);
              }}
              className="px-3 py-1.5 rounded-xl font-bold border-2 border-amber-400 bg-amber-500 text-white hover:bg-amber-600"
              title="Le prospect nous relance"
            >
              Relance
            </button>
            {(selectedProspect.relances?.length || 0) > 0 && (
              <span
                className={`px-2.5 py-1 rounded-xl font-black text-white ${selectedProspect.relances!.length >= 3 ? 'bg-red-600' : selectedProspect.relances!.length === 2 ? 'bg-orange-500' : 'bg-amber-500'}`}
                title={selectedProspect.relances!.map((r, i) => `n°${i + 1} le ${new Date(r.at).toLocaleString('fr-FR', { dateStyle: 'short', timeStyle: 'short' })}${r.note ? ` : ${r.note}` : ''}`).join('\n')}
              >
                Relance n°{selectedProspect.relances!.length} · {new Date(selectedProspect.relances![selectedProspect.relances!.length - 1].at).toLocaleDateString('fr-FR')}
              </span>
            )}
            {selectedProspect.statut === 'PERDU' ? (
              <button type="button" onClick={handleReactivate} className="px-3 py-1.5 rounded-xl font-bold border-2 border-emerald-400 bg-white text-emerald-700">
                Réactiver
              </button>
            ) : (
              !selectedProspect.brouillon &&
              selectedProspect.statut === 'PROSPECT' && (
                <button type="button" onClick={handleMarkLost} className="px-3 py-1.5 rounded-xl font-bold border-2 border-slate-300 bg-white text-slate-600 hover:bg-slate-100" title="Ranger dans « Perdus »">
                  Perdu
                </button>
              )
            )}
            {!selectedProspect.brouillon && !selectedProspect.isTestClient && selectedProspect.statut !== 'ACTIF' && !selectedProspect.supprime && (
              <button
                type="button"
                onClick={() => {
                  const latest = selectedProspectRef.current;
                  const qui = `${currentUser.prenom} ${currentUser.nom}`;
                  onUpdateProspectRef.current({ ...latest, urgent: false, supprime: { at: new Date().toISOString(), par: qui }, historique: [...(latest.historique || []), { at: nowFr(), msg: `Prospect mis à la corbeille par ${qui}` }] });
                  showNotif('✓ Prospect mis à la corbeille (filtre « Supprimés » pour le restaurer)');
                }}
                className="px-3 py-1.5 rounded-xl font-bold border-2 border-rose-300 bg-white text-rose-700 hover:bg-rose-50 flex items-center gap-1"
                title="Mettre ce prospect à la corbeille (restaurable)"
              >
                <Trash2 className="w-4 h-4" /> Supprimer
              </button>
            )}
            {selectedProspect.supprime && (
              <>
                <button
                  type="button"
                  onClick={() => {
                    const latest = selectedProspectRef.current;
                    onUpdateProspectRef.current({ ...latest, supprime: undefined, historique: [...(latest.historique || []), { at: nowFr(), msg: `Prospect restauré par ${currentUser.prenom} ${currentUser.nom}` }] });
                    showNotif('✓ Prospect restauré');
                  }}
                  className="px-3 py-1.5 rounded-xl font-bold border-2 border-emerald-400 bg-white text-emerald-700"
                >
                  Restaurer
                </button>
                {!selectedProspect.numClient && !selectedProspect.numClientSocial && (
                  <button
                    type="button"
                    onClick={() =>
                      window.confirm(`Supprimer définitivement le prospect « ${selectedProspect.raisonSociale || selectedProspect.repNom || 'sans nom'} » et ses notes ?`) &&
                      onDeleteProspect?.(selectedProspect.id)
                    }
                    className="px-3 py-1.5 rounded-xl font-bold border-2 border-rose-500 bg-rose-600 text-white"
                  >
                    Supprimer définitivement
                  </button>
                )}
              </>
            )}
            <button
              type="button"
              onClick={() => setNotesWorkspace(activeStep >= 2 ? 'rdv' : 'appel')}
              className="px-3 py-2 rounded-xl font-bold bg-white border border-slate-300 text-slate-800 hover:bg-slate-50 flex items-center gap-1.5"
            >
              <FileText className="w-4 h-4 text-blue-600" /> Notes du dossier

            </button>
            <button
              type="button"
              onClick={() => setComposerOpen(true)}
              className="px-3 py-2 rounded-xl font-bold bg-white border border-slate-300 text-slate-800 hover:bg-slate-50 flex items-center gap-1.5"
            >
              <Mail className="w-4 h-4 text-indigo-600" /> E-mail
            </button>
            {selectedProspect.brouillon && (
              <>
                <span className="px-2.5 py-1 rounded-full bg-amber-100 text-amber-900 font-bold">Fiche non enregistrée</span>
                <button type="button" onClick={saveDraft} className="px-4 py-2 rounded-xl font-bold bg-emerald-600 hover:bg-emerald-700 text-white flex items-center gap-1.5">
                  <Check className="w-4 h-4" /> Enregistrer la fiche
                </button>
              </>
            )}
          
          {/* GROS BOUTON NOUVEAU PROSPECT */}
          <button
            onClick={() => startNewCall()}
            className="flex items-center gap-2 px-5 py-2.5 bg-blue-600 hover:bg-blue-700 text-white text-xs font-bold rounded-xl shadow-md transition-all hover:scale-[1.02]"
          >
            <Plus className="w-4 h-4" />
            <span>Nouvel appel</span>
          </button>

          {/* Export discret */}
          <button
            onClick={() => {
              exportToExcel(activeProspects, `Prospects_Q3_${new Date().toISOString().slice(0, 10)}.xlsx`);
              logAudit('export.excel', undefined, 'Liste des prospects');
            }}
            className="flex items-center gap-1.5 px-3 py-2 bg-slate-800 hover:bg-slate-700 text-slate-200 border border-slate-700 text-xs font-semibold rounded-xl transition-colors"
            title="Exporter la liste des prospects"
          >
            <FileSpreadsheet className="w-3.5 h-3.5 text-emerald-400" />
          </button>

        </div>
      </div>

      {notificationMsg && (
        <div className="fixed bottom-6 right-6 bg-slate-900 text-white px-4 py-2.5 rounded-xl text-xs font-bold shadow-2xl z-50 flex items-center gap-2 animate-in fade-in">
          <Check className="w-4 h-4 text-emerald-400" />
          <span>{notificationMsg}</span>
        </div>
      )}

      {/* 2. Pipeline Workflow View */}
      {(
        <div className="space-y-3">
          <nav className="routeQ">{WORKFLOW_STAGES.map(s=><button key={s.num} aria-current={activeStep===s.num?'step':undefined} onClick={()=>setActiveStep(s.num)}><b>{stepDone(selectedProspect,s.num)?'✓':s.num}</b>{s.label.replace(/^\d+\. /,'')}</button>)}</nav>
          {activeStep===1&&<button className="notesToggle" aria-pressed={focusNotes} onClick={()=>setFocusNotes(!focusNotes)}>{focusNotes?'Afficher les informations société':'Masquer la recherche société pour prendre des notes'}</button>}
          {/* Suivi : le prospect attend le contact de l'expert-comptable */}
          {isAwaitingExpert(selectedProspect) && (
            <div className={`rounded-2xl p-4 border text-xs space-y-3 ${(selectedProspect.relances?.length || 0) > 0 ? 'bg-amber-50 border-amber-300' : 'bg-blue-50/60 border-blue-200'}`}>
              <div className="flex flex-wrap items-center justify-between gap-3">
                <div className="space-y-0.5">
                  <div className="font-bold text-slate-900 text-sm">
                    {(selectedProspect.relances?.length || 0) > 0 ? '⚠ ' : ''}En attente du contact de l’expert ({selectedProspect.expertComptable || 'expert-comptable'})
                  </div>
                  <div className="text-slate-600">
                    {selectedProspect.synthesisSentAt
                      ? `Synthèse transmise le ${new Date(selectedProspect.synthesisSentAt).toLocaleDateString('fr-FR')} — il y a ${daysSince(selectedProspect.synthesisSentAt)} jour(s).`
                      : 'Synthèse transmise à l’expert.'}{' '}
                    {(selectedProspect.relances?.length || 0) > 0
                      ? `Le prospect a relancé ${selectedProspect.relances!.length} fois (dernière : ${new Date(selectedProspect.relances![selectedProspect.relances!.length - 1].at).toLocaleString('fr-FR', { dateStyle: 'short', timeStyle: 'short' })}).`
                      : 'Aucune relance du prospect pour l’instant.'}
                  </div>
                </div>
                <div className="flex flex-wrap gap-2">
                  <button
                    type="button"
                    onClick={() => {
                      setRelanceNotifyExpert(true);
                      setRelanceFormOpen((v) => !v);
                    }}
                    className="px-3 py-2 bg-amber-500 hover:bg-amber-600 text-white font-bold rounded-xl flex items-center gap-1.5"
                  >
                    <PhoneCall className="w-3.5 h-3.5" /> Le prospect nous relance
                  </button>
                  <button
                    type="button"
                    onClick={handleExpertContacted}
                    className="px-3 py-2 bg-white border border-slate-300 hover:bg-slate-50 text-slate-700 font-bold rounded-xl flex items-center gap-1.5"
                  >
                    <Check className="w-3.5 h-3.5 text-emerald-600" /> L’expert l’a contacté
                  </button>
                </div>
              </div>

            </div>
          )}

              {relanceFormOpen && (
                <div className="fixed inset-0 z-50 bg-black/40 flex items-center justify-center p-4"><div className="bg-white border border-amber-200 rounded-xl p-4 space-y-2 w-full max-w-lg text-xs"><div className="font-bold text-sm">Le prospect nous relance</div>
                  <textarea
                    value={relanceNote}
                    onChange={(e) => setRelanceNote(e.target.value)}
                    rows={3}
                    placeholder="Ce que dit le prospect (facultatif) : ex. « souhaite un rappel avant vendredi, urgent pour sa TVA »"
                    className="w-full p-2 border border-slate-200 rounded-lg text-xs"
                  />
                  <label className="flex items-center gap-2 text-slate-700">
                    <input type="checkbox" checked={relanceNotifyExpert} onChange={(e) => setRelanceNotifyExpert(e.target.checked)} />
                    Relancer le ticket de l’expert (passe en urgent)
                  </label>
                  <div className="flex justify-end gap-2">
                    <button type="button" onClick={() => setRelanceFormOpen(false)} className="px-3 py-1.5 text-slate-600 font-semibold">
                      Annuler
                    </button>
                    <button
                      type="button"
                      onClick={handleRecordRelance}
                      disabled={relanceSending}
                      className="px-4 py-1.5 bg-amber-500 hover:bg-amber-600 text-white font-bold rounded-lg flex items-center gap-1.5 disabled:opacity-60"
                    >
                      {relanceSending && <Loader2 className="w-3.5 h-3.5 animate-spin" />}
                      Enregistrer la relance{relanceNotifyExpert ? ' et relancer le ticket de l’expert' : ''}
                    </button>
                  </div>
                </div></div>
              )}

          {/* Séquence d'étape active */}
          <div className="bg-white border border-slate-200 rounded-2xl p-3 shadow-2xs space-y-3">

            {/* ===================================================== */}
            {/* ÉTAPE 1 : APPEL EN DIRECT & SIREN INSEE               */}
            {/* ===================================================== */}
            {(() => {
              const c = selectedProspect.statut !== 'ACTIF' ? clientParTelephone(prospects, selectedProspect.repTel) : undefined;
              return c && onAppelClient ? (
                <div className="p-3 rounded-xl border-2 border-emerald-300 bg-emerald-50 text-xs flex flex-wrap items-center gap-2">
                  <span className="font-bold">Ce numéro est celui du client {[c.forme, c.raisonSociale].filter(Boolean).join(' ') || c.repNom}{c.numClient ? ` (N° ${c.numClient})` : ''}.</span>
                  <button type="button" onClick={() => onAppelClient(c)} className="px-3 py-1.5 bg-emerald-600 text-white rounded-lg font-bold">
                    Prendre l’appel client (notes au registre)
                  </button>
                </div>
              ) : null;
            })()}
            {(selectedProspect as any).demandeSite && (
              <DemandeSitePanel
                prospect={selectedProspect}
                missions={missions}
                auteur={`${currentUser.prenom} ${currentUser.nom}`}
                onAccept={(u) => {
                  selectedProspectRef.current = u;
                  onUpdateProspect(u);
                  setActiveStep(5);
                  setEmailMissingDocsModalOpen(true);
                }}
              />
            )}
            {activeStep === 1 && (
              <div className="space-y-2 text-xs">
                {/* 1.2 Barre de Contrôle de l'Appel Téléphonique */}
                <div className="bg-white border-2 border-blue-200 rounded-2xl px-4 py-1 shadow-2xs space-y-1">
                  <div className="flex flex-wrap items-center justify-between gap-3">
                    <div className="flex items-center gap-2.5">
                      <span className={`w-3.5 h-3.5 rounded-full ${isCalling ? 'bg-rose-500 animate-ping' : 'bg-slate-300'}`}></span>
                      <div>
                        <span className="font-bold text-sm text-[#0b192c] block">
                          {isCalling ? "Appel téléphonique en direct avec le prospect" : "Prêt pour l'appel téléphonique entrant"}
                        </span>
                        {isCalling && (
                          <div className="flex flex-wrap items-center gap-2 mt-1">
                            <span className="font-mono font-bold text-rose-600 bg-rose-50 px-2 py-0.5 rounded text-xs border border-rose-200">
                              ⏱ En communication : {formatTimer(callDuration)}
                            </span>
                            {transcriptionAllowed && (
                              <button
                                type="button"
                                onClick={toggleTranscription}
                                className={`font-bold px-2.5 py-0.5 rounded text-[11px] border ${transcribing ? 'bg-white text-rose-700 border-rose-300 hover:bg-rose-50' : 'bg-emerald-600 text-white border-emerald-600'}`}
                              >
                                {transcribing ? 'Arrêter la transcription' : 'Démarrer la transcription'}
                              </button>
                            )}
                            <span className={`font-bold px-2.5 py-0.5 rounded text-[11px] inline-flex items-center gap-1.5 border ${transcribing ? 'text-emerald-700 bg-emerald-50 border-emerald-200' : 'text-slate-600 bg-slate-50 border-slate-200'}`}>
                              <Mic className={`w-3.5 h-3.5 ${transcribing ? 'text-emerald-600 animate-pulse' : 'text-slate-400'}`} />
                              <span>{!transcriptionAllowed ? 'Transcription désactivée (paramètres RGPD) : notes au clavier' : transcribing ? 'Transcription en cours (votre micro)' : 'Transcription arrêtée'}</span>
                              <div className="flex items-end gap-0.5 h-3 ml-1">
                                <span className="w-1 bg-emerald-500 rounded-full transition-all duration-75" style={{ height: `${Math.max(3, (micVolume || 18) * 0.12)}px` }}></span>
                                <span className="w-1 bg-emerald-600 rounded-full transition-all duration-75" style={{ height: `${Math.max(4, (micVolume || 35) * 0.16)}px` }}></span>
                                <span className="w-1 bg-emerald-500 rounded-full transition-all duration-75" style={{ height: `${Math.max(3, (micVolume || 22) * 0.14)}px` }}></span>
                              </div>
                            </span>
                          </div>
                        )}
                      </div>
                    </div>

                    {/* Boutons d'appel vert & rouge en haut */}
                    <div className="flex items-center gap-2">
                      {synthesisPending ? (
                        <span className="flex items-center gap-2 px-4 py-2 bg-slate-100 text-slate-600 rounded-xl font-bold text-xs">
                          <Loader2 className="w-4 h-4 animate-spin" />
                          <span>Génération de la synthèse…</span>
                        </span>
                      ) : !isCalling ? (
                        <button
                          type="button"
                          onClick={startCallOnCurrent}
                          className="flex items-center gap-2 px-4 py-2 bg-emerald-600 hover:bg-emerald-700 text-white rounded-xl font-bold text-xs shadow-xs transition-colors cursor-pointer"
                        >
                          <PhoneCall className="w-4 h-4" />
                          <span>Démarrer l'appel</span>
                        </button>
                      ) : (
                        <button
                          type="button"
                          onClick={handleHangupAndSynthesize}
                          className="flex items-center gap-2 px-4 py-2 bg-rose-600 hover:bg-rose-700 text-white rounded-xl font-bold text-xs shadow-xs transition-colors animate-pulse cursor-pointer"
                        >
                          <PhoneOff className="w-4 h-4" />
                          <span>Raccrocher & Générer la Synthèse</span>
                        </button>
                      )}
                    </div>
                  </div>

                </div>

                {isCalling && transcribing && (
                  <p className="text-[11px] text-slate-600">
                    Informez votre interlocuteur que l’appel est transcrit pour la prise de notes (RGPD). La transcription capte votre micro : pour transcrire aussi le client, mettez l’appel sur haut-parleur.
                  </p>
                )}
                                {speechIssue && (
                  <div role="alert" className="p-2.5 bg-amber-50 border border-amber-200 text-amber-900 rounded-xl text-[11px] font-semibold flex items-center justify-between gap-2">
                    <span>{speechIssue}</span>
                    <button type="button" onClick={() => setSpeechIssue(null)} className="text-amber-700" aria-label="Fermer">✕</button>
                  </div>
                )}

                {/* 1.1 Recherche SIREN INSEE avec coche Société en cours de création */}
                <div className="q-company bg-slate-50 p-3 rounded-2xl border border-slate-200 space-y-2">
                  <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
                    <div className="flex-1 flex items-center gap-2">
                      <label className="text-slate-800 font-bold whitespace-nowrap">SIREN :</label>
                      <div className="flex gap-2 flex-1">
                        <input
                          type="text"
                          disabled={Boolean(selectedProspect.isSocieteACreer)}
                          value={selectedProspect.siren || ''}
                          onChange={(e) => {
                            const val = e.target.value.replace(/[^\d\s]/g, '');
                            handleUpdateField('siren', val);
                            if (val.replace(/\s/g, '').length === 9) {
                              handleSearchSiren(val);
                            }
                          }}
                          placeholder={selectedProspect.isSocieteACreer ? "Société en cours de création (sans SIREN)" : "Ex: 808 267 413 (9 chiffres)"}
                          className="w-full px-3 py-1.5 bg-white border border-slate-300 rounded-lg font-mono font-bold text-slate-900 focus:ring-1 focus:ring-blue-600 disabled:opacity-50"
                        />
                        <CopyButton value={selectedProspect.siren} label="Copier le SIREN" />
                        <button
                          type="button"
                          disabled={Boolean(selectedProspect.isSocieteACreer) || sirenLoading}
                          onClick={() => handleSearchSiren(selectedProspect.siren)}
                          className="px-3 py-1.5 bg-blue-600 hover:bg-blue-700 text-white font-bold rounded-lg whitespace-nowrap flex items-center gap-1.5 transition-colors disabled:opacity-50"
                        >
                          {sirenLoading ? <Loader2 className="w-3.5 h-3.5 animate-spin" /> : <Search className="w-3.5 h-3.5" />}
                          <span>Rechercher INSEE</span>
                        </button>
                      </div>
                    </div>

                    {/* COCHE SOCIÉTÉ EN COURS DE CRÉATION QUI REMET TOUT EN VIERGE */}
                    <label className="flex items-center gap-2 px-3 py-1.5 bg-white rounded-xl border border-blue-200 cursor-pointer text-slate-800 font-bold select-none hover:bg-blue-50/50 transition-colors">
                      <input
                        type="checkbox"
                        checked={Boolean(selectedProspect.isSocieteACreer)}
                        onChange={(e) => handleToggleSocieteACreer(e.target.checked)}
                        className="rounded text-blue-600 focus:ring-blue-500 w-4 h-4"
                      />
                      <span className="text-blue-900">Société en création</span>
                    </label>
                  </div>

                  {legalDocsReport && (
                    <div className="text-[11px] text-slate-700 bg-white p-2.5 rounded-lg border border-slate-200 flex items-start justify-between gap-2">
                      <span className="whitespace-pre-line">{legalDocsReport}</span>
                      <button type="button" onClick={() => setLegalDocsReport(null)} className="text-slate-400 hover:text-slate-600" aria-label="Fermer">✕</button>
                    </div>
                  )}

                  {sirenError && !selectedProspect.isSocieteACreer && (
                    <div className="text-[11px] text-rose-600 bg-rose-50 p-2.5 rounded-lg border border-rose-200">
                      {sirenError}
                    </div>
                  )}

                  {/* Champs sociétaires (vierges si case cochée !) */}
                  <div className="grid grid-cols-1 sm:grid-cols-2 md:grid-cols-4 gap-2 pt-2 border-t border-slate-200">
                    <div>
                      <span className="text-[11px] text-slate-600 font-semibold block mb-0.5">Raison Sociale</span>
                      <input
                        type="text"
                        value={selectedProspect.raisonSociale || ''}
                        onChange={(e) => handleUpdateField('raisonSociale', e.target.value)}
                        placeholder={selectedProspect.isSocieteACreer ? "Nom du projet ou raison sociale envisagée..." : "Raison sociale..."}
                        className="w-full px-2 py-1.5 bg-white border border-slate-200 rounded-lg font-bold text-slate-900"
                      />
                    </div>

                    <div>
                      <span className="text-[11px] text-slate-600 font-semibold block mb-0.5">Forme juridique</span>
                      <select
                        value={selectedProspect.forme || ''}
                        onChange={(e) => handleUpdateField('forme', e.target.value)}
                        className="w-full px-2 py-1.5 bg-white border border-slate-200 rounded-lg font-semibold"
                      >
                        <option value="">-- Sélectionner une forme --</option>
                        <option value="SASU">SASU</option>
                        <option value="SAS">SAS</option>
                        <option value="SARL">SARL</option>
                        <option value="EURL">EURL</option>
                        <option value="SCI">SCI</option>
                        <option value="EI">EI</option>
                        <option value="BNC">BNC</option>
                      </select>
                    </div>

                    <div>
                      <span className="text-[11px] text-slate-600 font-semibold block mb-0.5">Code NAF / APE</span>
                      <input
                        type="text"
                        value={selectedProspect.codeApe || ''}
                        onChange={(e) => handleUpdateField('codeApe', e.target.value)}
                        placeholder={selectedProspect.isSocieteACreer ? "Ex: 6201Z" : ""}
                        className="w-full px-2 py-1.5 bg-white border border-slate-200 rounded-lg font-mono"
                      />
                    </div>

                    <div>
                      <span className="text-[11px] text-slate-600 font-semibold block mb-0.5">Activité exercée</span>
                      <input
                        type="text"
                        value={selectedProspect.activite || ''}
                        onChange={(e) => handleUpdateField('activite', e.target.value)}
                        placeholder="Description activité..."
                        className="w-full px-2 py-1.5 bg-white border border-slate-200 rounded-lg text-slate-900"
                      />
                    </div>

                    {/* Adresse avec BAN autocomplétion & Code postal */}
                    <div className="sm:col-span-2 relative">
                      <span className="text-[11px] text-slate-600 font-semibold block mb-0.5">Adresse du siège</span>
                      <input
                        type="text"
                        value={selectedProspect.siegeSociale || ''}
                        onChange={(e) => handleAdresseChange(e.target.value)}
                        placeholder="Tapez le numéro et le nom de rue..."
                        className="w-full px-2 py-1.5 bg-white border border-slate-200 rounded-lg"
                      />
                      {adresseSuggestions.length > 0 && (
                        <div className="absolute top-full left-0 right-0 bg-white border border-slate-200 rounded-lg shadow-xl z-30 mt-1 max-h-48 overflow-y-auto">
                          {adresseSuggestions.map((s, idx) => (
                            <div
                              key={idx}
                              onClick={() => handleSelectAdresseSuggestion(s)}
                              className="p-2 hover:bg-blue-50 cursor-pointer border-b border-slate-100 flex items-center justify-between"
                            >
                              <span className="font-medium text-slate-800">{s.label}</span>
                              <span className="text-[10px] text-slate-400">{s.context}</span>
                            </div>
                          ))}
                        </div>
                      )}
                    </div>

                    <div>
                      <span className="text-[11px] text-slate-600 font-semibold block mb-0.5">Code Postal</span>
                      <input
                        type="text"
                        value={selectedProspect.cpSiege || ''}
                        onChange={(e) => handlePostalCodeChange(e.target.value)}
                        placeholder="59000"
                        className="w-full px-2 py-1.5 bg-white border border-slate-200 rounded-lg font-mono font-bold"
                      />
                    </div>

                    <div>
                      <span className="text-[11px] text-slate-600 font-semibold block mb-0.5">Ville</span>
                      <input
                        type="text"
                        value={selectedProspect.villeSiege || ''}
                        onChange={(e) => handleUpdateField('villeSiege', e.target.value)}
                        placeholder="LILLE"
                        className="w-full px-2 py-1.5 bg-white border border-slate-200 rounded-lg"
                      />
                    </div>
                  </div>
                    {/* Encadré Coordonnées Dirigeant (compact) */}
                    <div className="pt-2 border-t border-slate-200 space-y-1">
                      <h4 className="font-bold text-slate-900 text-[11px] uppercase tracking-wide flex items-center justify-between gap-1.5">
                        <span className="flex items-center gap-1.5">
                          <User className="w-3.5 h-3.5 text-blue-600" />
                          Coordonnées du dirigeant
                        </span>
                        <span className="text-[10px] font-medium normal-case text-slate-500">
                          Appel pris par {currentUser.prenom.charAt(0)}. {currentUser.nom}
                        </span>
                      </h4>

                      <div className="grid grid-cols-2 lg:grid-cols-6 gap-2">
                        <div className="flex gap-1.5">
                          <select
                            value={selectedProspect.repCiv}
                            onChange={(e) => handleUpdateField('repCiv', e.target.value)}
                            className="w-14 p-1.5 bg-white border border-slate-200 rounded-lg font-bold text-xs"
                            aria-label="Civilité"
                          >
                            <option value="M.">M.</option>
                            <option value="Mme">Mme</option>
                          </select>
                          <input
                            type="text"
                            value={selectedProspect.repNom}
                            onChange={(e) => handleUpdateField('repNom', e.target.value)}
                            placeholder="NOM"
                            className="flex-1 min-w-0 p-1.5 bg-white border border-slate-200 rounded-lg font-bold text-slate-900 text-xs"
                          />
                        </div>
                        <input
                          type="text"
                          value={selectedProspect.repPrenom}
                          onChange={(e) => handleUpdateField('repPrenom', e.target.value)}
                          placeholder="Prénom"
                          className="w-full p-1.5 bg-white border border-slate-200 rounded-lg text-xs"
                        />

                        <div className="flex items-center gap-1.5">
                          <input
                            type="tel"
                            value={selectedProspect.repTel}
                            onChange={(e) => handleUpdateField('repTel', e.target.value)}
                            placeholder="Téléphone"
                            className="w-full min-w-0 p-1.5 bg-white border border-slate-200 rounded-lg font-mono font-bold text-xs"
                          />
                          <ContactLinks phone={selectedProspect.repTel} />
                        </div>
                        <div className="flex items-center gap-1.5">
                          <input
                            type="email"
                            value={selectedProspect.repMail}
                            onChange={(e) => handleUpdateField('repMail', e.target.value)}
                            placeholder="E-mail"
                            className="w-full min-w-0 p-1.5 bg-white border border-slate-200 rounded-lg text-blue-700 text-xs"
                          />
                          <ContactLinks email={selectedProspect.repMail} />
                        </div>

                        <label className="flex items-center gap-1.5 text-[10px] text-slate-500">
                          CA estimé (€)
                          <input
                            type="number"
                            value={selectedProspect.caEstime || 0}
                            onChange={(e) => handleUpdateField('caEstime', parseFloat(e.target.value) || 0)}
                            className="flex-1 min-w-0 p-1.5 bg-white border border-slate-200 rounded-lg font-mono font-bold text-xs text-slate-900"
                          />
                        </label>
                        <label className="flex items-center gap-1.5 text-[10px] text-slate-500">
                          Salariés
                          <input
                            type="number"
                            value={selectedProspect.effectif || 0}
                            onChange={(e) => handleUpdateField('effectif', parseInt(e.target.value, 10) || 0)}
                            className="flex-1 min-w-0 p-1.5 bg-white border border-slate-200 rounded-lg font-mono text-xs text-slate-900"
                          />
                        </label>
                      </div>
                    </div>
                </div>

                {/* 1.3 Format PC Spacieux : Notes & Coordonnées (Gauche) vs Grande Synthèse Modifiable (Droite) */}
                <div className="grid grid-cols-1 lg:grid-cols-12 gap-3">
                  {/* COLONNE GAUCHE (6/12) : Grande prise de notes + Coordonnées dirigeant compactes */}
                  <div className="lg:col-span-6 space-y-4">
                    {/* Prise de notes au fil de l'eau (taille réduite et pratique) */}
                    <div className="bg-white border border-slate-200 rounded-2xl p-3 shadow-2xs space-y-2">
                      <div className="flex items-center justify-between border-b border-slate-100 pb-2">
                        <span className="font-bold text-xs text-slate-900 flex items-center gap-1.5 uppercase">
                          <FileText className="w-3.5 h-3.5 text-blue-600" />
                          Prise de Notes au fil de l'eau
                        </span>
                        <span className="text-[10px] text-slate-400 font-medium">
                          Pendant l'appel
                        </span>
                      </div>

                      {/* Indicateur voix en direct si le micro détecte des mots */}
                      {liveInterimTranscript && (
                        <div className="p-2 bg-blue-50 border border-blue-200 rounded-xl text-[11px] text-blue-900 flex items-center gap-2 animate-pulse">
                          <span className="w-2 h-2 rounded-full bg-blue-600 animate-ping"></span>
                          <span className="font-bold">Parole détectée en direct :</span>
                          <span className="italic">« {liveInterimTranscript} »</span>
                        </div>
                      )}

                      <textarea
                        value={selectedProspect.callNotes || ''}
                        onChange={(e) => handleUpdateField('callNotes', e.target.value)}
                        rows={6}
                        ref={notesRef}
                        placeholder="Notes prises pendant l'échange téléphonique :
- Origine de la demande, activité
- Questions fiscales, organisation comptable
- Échéances souhaitées..."
                        className="w-full p-3 bg-slate-50 border border-slate-200 rounded-xl leading-relaxed text-slate-800 text-[13px] focus:outline-none focus:ring-1 focus:ring-blue-600 resize-y"
                      />
                    </div>

                  </div>

                  {/* COLONNE DROITE (6/12) : SYNTHÈSE STRUCTURÉE MODIFIABLE POUR L'EXPERT */}
                  <div className="lg:col-span-6 bg-white border-2 border-blue-100 rounded-2xl p-3 shadow-2xs space-y-2 flex flex-col justify-between">
                    <div className="space-y-2">
                      <div className="flex flex-wrap items-center justify-between gap-2 border-b border-slate-100 pb-2">
                        <div>
                          <span className="font-bold text-xs uppercase text-[#0b192c] flex items-center gap-1.5">
                            <Sparkles className="w-4 h-4 text-blue-600" />
                            Synthèse pour l'expert-comptable
                          </span>
                        </div>
                        <button
                          type="button"
                          onClick={handleManualSynthesis}
                          disabled={isCalling || synthesisPending}
                          className="text-[11px] font-bold text-white bg-blue-600 hover:bg-blue-700 px-3 py-1.5 rounded-lg flex items-center gap-1.5 disabled:opacity-50 transition-colors"
                          title={isCalling ? 'La synthèse sera générée automatiquement au raccrochage' : 'Générer la synthèse à partir des notes'}
                        >
                          <Sparkles className="w-3.5 h-3.5" /> Générer la synthèse
                        </button>
                      </div>

                      {/* Besoins identifiés : cochés automatiquement à la synthèse, modifiables d'un clic */}
                      <div className="flex flex-wrap items-center gap-1.5 text-[11px]">
                        <span className="font-bold text-slate-700">Besoins identifiés :</span>
                        {POLE_ORDER.map((pole) => {
                          const on = (selectedProspect.besoinsIdentifies || []).includes(pole);
                          return (
                            <button
                              key={pole}
                              type="button"
                              onClick={() => {
                                const cur = selectedProspectRef.current.besoinsIdentifies || [];
                                updateLatestField('besoinsIdentifies', on ? cur.filter((x) => x !== pole) : [...cur, pole]);
                              }}
                              className={`px-2 py-0.5 rounded-full border font-semibold ${on ? 'bg-blue-600 text-white border-blue-600' : 'bg-white text-slate-600 border-slate-300'}`}
                            >
                              {on ? '✓ ' : ''}
                              {getPoleName(pole)}
                            </button>
                          );
                        })}
                      </div>

                      {/* Grand champ de texte éditable pour la synthèse */}
                      <textarea
                        value={selectedProspect.callSynthese || ''}
                        onChange={(e) => handleUpdateField('callSynthese', e.target.value)}
                        rows={8}
                        ref={syntheseRef}
                        placeholder="La synthèse structurée apparaîtra ici dès le raccrochage de l'appel.

Vous pouvez également rédiger ou ajuster directement la synthèse ici :
- Situation & Contexte (création / reprise)
- Dirigeant & Coordonnées
- Activité & Données économiques
- Points d'attention pour l'Expert-Comptable lors de la visio Teams."
                        className="w-full p-4 bg-blue-50/30 border border-blue-200 rounded-xl font-sans text-[13px] text-slate-800 leading-relaxed focus:outline-none focus:ring-2 focus:ring-blue-600 resize-y"
                      />
                    </div>

                    {/* Action principale : Transmettre la synthèse par mail à l'expert-comptable */}
                    <div className="flex flex-wrap items-center justify-end gap-2">
                      <button
                        type="button"
                        onClick={handleOpenExpertEmailPreview}
                        className="px-3 py-2 border border-slate-300 text-slate-700 font-semibold rounded-xl"
                      >
                        par e-mail
                      </button>
                      <button
                        type="button"
                        onClick={handleSendExpertTicket}
                        disabled={ticketSending}
                        className="w-full sm:w-auto flex items-center justify-center gap-2 px-4 py-2 bg-blue-600 hover:bg-blue-700 text-white font-bold rounded-xl shadow-md disabled:opacity-60"
                      >
                        <Send className="w-4 h-4" />
                        <span>Transmettre à l'expert-comptable (ticket)</span>
                        <ArrowRight className="w-4 h-4" />
                      </button>
                    </div>
                  </div>
                </div>
              </div>
            )}

            {/* ===================================================== */}
            {/* ÉTAPE 2 : FIXATION RDV TEAMS AVEC TRANCHES DE 1H     */}
            {/* ===================================================== */}
            {activeStep === 2 && <RdvStep selectedProspect={selectedProspect} selectedProspectRef={selectedProspectRef} setActiveStep={setActiveStep} setNotesWorkspace={setNotesWorkspace} updateLatestField={updateLatestField} formatDateFrench={formatDateFrench} handleOpenClientEmailPreview={handleOpenClientEmailPreview} teamsSync={teamsSync} syncTeamsMeeting={syncTeamsMeeting} />}

            {/* ===================================================== */}
            {/* ÉTAPE 3 : FICHE D'ACCEPTATION DU CLIENT (après le RDV) */}
            {/* ===================================================== */}
            {activeStep === 3 && (
              <div className="space-y-6 text-xs">
                <AcceptationPanel
                  client={selectedProspect}
                  userName={`${currentUser.prenom} ${currentUser.nom}`}
                  onUpdate={(p) => {
                    selectedProspectRef.current = p;
                    onUpdateProspectRef.current(p);
                  }}
                  onAccepted={() => showNotif('✓ Mission acceptée : vous pouvez finaliser les honoraires puis demander les pièces.')}
                />
                <div className="flex justify-between items-center pt-2 border-t border-slate-100">
                  <button onClick={() => setActiveStep(2)} className="flex items-center gap-1.5 px-4 py-2 text-slate-600 hover:bg-slate-100 rounded-xl font-semibold">
                    <ChevronLeft className="w-4 h-4" />
                    <span>Retour RDV Expert</span>
                  </button>
                  <button
                    onClick={() => setActiveStep(4)}
                    disabled={!isAccepted(selectedProspect)}
                    title={isAccepted(selectedProspect) ? '' : 'Acceptez d’abord la mission'}
                    className="flex items-center gap-2 px-5 py-2.5 bg-blue-600 hover:bg-blue-700 text-white font-bold rounded-xl shadow-sm disabled:opacity-50"
                  >
                    <span>Passer aux missions & honoraires</span>
                    <ArrowRight className="w-4 h-4" />
                  </button>
                </div>
              </div>
            )}

            {/* ===================================================== */}
            {/* ÉTAPE 4 : DÉCOUVERTE & CHIFFRAGE DES 4 PÔLES          */}
            {/* ===================================================== */}
            {activeStep === 4 && <MissionsStep selectedProspect={selectedProspect} selectedProspectRef={selectedProspectRef} missions={missions} onUpdateProspect={onUpdateProspect} showNotif={showNotif} setActiveStep={setActiveStep} handleToggleMission={handleToggleMission} updateLatestField={updateLatestField} handleUpdateField={handleUpdateField} team={team} />}

            {/* ===================================================== */}
            {/* ÉTAPE 4 : PIÈCES DEMANDÉES & E-MAIL SUR-MESURE        */}
            {/* ===================================================== */}
            {activeStep === 5 && (
              <div className="space-y-6 text-xs">
                {!isAccepted(selectedProspect) && (
                  <div className="p-4 rounded-xl border border-amber-300 bg-amber-50 text-amber-900 flex flex-wrap items-center justify-between gap-3">
                    <span>
                      <strong>Mission pas encore acceptée.</strong> On ne demande les documents au client qu’une fois la fiche d’acceptation validée par l’expert.
                    </span>
                    <button onClick={() => setActiveStep(3)} className="px-3 py-2 bg-amber-600 text-white font-bold rounded-lg">
                      Remplir la fiche d’acceptation
                    </button>
                  </div>
                )}
                {isAccepted(selectedProspect) && <PiecesTrackingPanel
                  client={selectedProspect}
                  userName={`${currentUser.prenom} ${currentUser.nom}`}
                  onUpdate={(p) => {
                    selectedProspectRef.current = p;
                    onUpdateProspectRef.current(p);
                  }}
                  onOpenRequestEmail={() => setEmailMissingDocsModalOpen(true)}
                />}

                <div className="flex justify-between items-center pt-2 border-t border-slate-100">
                  <button
                    onClick={() => setActiveStep(4)}
                    className="flex items-center gap-1.5 px-4 py-2 text-slate-600 hover:bg-slate-100 rounded-xl font-semibold"
                  >
                    <ChevronLeft className="w-4 h-4" />
                    <span>Retour Missions & honoraires</span>
                  </button>

                  <button
                    onClick={() => setActiveStep(6)}
                    className="flex items-center gap-2 px-5 py-2.5 bg-blue-600 hover:bg-blue-700 text-white font-bold rounded-xl shadow-sm"
                  >
                    <span>Passer à l'entrée en relation</span>
                    <ArrowRight className="w-4 h-4" />
                  </button>
                </div>
              </div>
            )}

            {/* ===================================================== */}
            {/* ÉTAPE 5 : ENTRÉE EN BDD CLIENTS & LETTRE DE MISSION   */}
            {/* ===================================================== */}
            {activeStep === 6 && (
              <div className="space-y-6 text-xs">
                {!isAccepted(selectedProspect) && (
                  <div className="p-4 rounded-xl border border-amber-300 bg-amber-50 text-amber-900 flex flex-wrap items-center justify-between gap-3">
                    <span>
                      <strong>Mission pas encore acceptée.</strong> L’entrée en base et la lettre de mission suivent l’acceptation de la mission.
                    </span>
                    <button onClick={() => setActiveStep(3)} className="px-3 py-2 bg-amber-600 text-white font-bold rounded-lg">
                      Remplir la fiche d’acceptation
                    </button>
                  </div>
                )}
                {isAccepted(selectedProspect) && <OnboardingPanel client={selectedProspect} prospects={prospects} onUpdate={onUpdateProspect} onOpenMandats={onOpenMandats} />}

                <div className="flex justify-between items-center pt-2 border-t border-slate-100">
                  <button
                    onClick={() => setActiveStep(5)}
                    className="flex items-center gap-1.5 px-4 py-2 text-slate-600 hover:bg-slate-100 rounded-xl font-semibold"
                  >
                    <ChevronLeft className="w-4 h-4" />
                    <span>Retour Pièces demandées</span>
                  </button>
                </div>
              </div>
            )}
          </div>
        </div>

      )}

      {/* Modal Missing Docs Email */}
      {emailMissingDocsModalOpen && (
        <MissingDocsEmailModal
          client={selectedProspect}
          currentUser={currentUser}
          onRequested={(ids) => {
            // Seules les pièces effectivement demandées passent au statut « demandée » (les pièces déjà reçues gardent leur statut)
            const cur = selectedProspectRef.current;
            const now = new Date().toISOString();
            const pieces = { ...(cur.pieces || {}) };
            ids.forEach((id) => {
              const prev = pieces[id];
              if (!prev || prev.statut === 'a_demander' || prev.statut === 'demandee' || prev.statut === 'refusee') {
                pieces[id] = { ...(prev || {}), statut: 'demandee', demandeeAt: now };
              }
            });
            const updated = { ...cur, pieces, historique: [...(cur.historique || []), { at: new Date().toLocaleString('fr-FR'), msg: `${ids.length} pièce(s) demandée(s) au client par e-mail` }] };
            selectedProspectRef.current = updated;
            onUpdateProspectRef.current(updated);
          }}
          onClose={() => setEmailMissingDocsModalOpen(false)}
        />
      )}

      {/* MODAL 1 : PRÉVISUALISATION & MODIFICATION EMAIL EXPERT-COMPTABLE */}
      {expertEmailPreviewOpen && (
        <div className="fixed inset-0 z-50 bg-black/60 backdrop-blur-xs flex items-center justify-center p-4">
          <div className="bg-white rounded-2xl max-w-2xl w-full p-6 shadow-2xl space-y-4 animate-in zoom-in-95 text-xs">
            <div className="flex items-center justify-between border-b border-slate-200 pb-3">
              <div className="flex items-center gap-2">
                <Mail className="w-5 h-5 text-emerald-600" />
                <h3 className="font-bold text-slate-900 text-sm">
                  Modifier & Transmettre l'E-mail à l'Expert-Comptable (avec Logo)
                </h3>
              </div>
              <button
                onClick={() => setExpertEmailPreviewOpen(false)}
                className="p-1 text-slate-400 hover:text-slate-600 rounded-lg cursor-pointer"
              >
                ✕
              </button>
            </div>

            {/* APERÇU OFFICIEL DU LOGO ET EN-TÊTE DU CABINET DANS LE MAIL */}
            <div className="bg-gradient-to-r from-[#091527] to-[#1a385f] text-white p-3.5 rounded-xl border-b-2 border-[#00989a] flex items-center justify-between shadow-2xs">
              <div className="flex items-center gap-3">
                <div className="w-10 h-10 rounded-lg bg-white/10 border border-[#00989a] flex flex-col items-center justify-center font-serif text-white shadow-xs">
                  <span className="text-sm font-light leading-none">Q3</span>
                  <span className="text-[6px] text-cyan-400 font-sans tracking-widest font-bold">EXPERTISE</span>
                </div>
                <div>
                  <div className="font-bold text-xs tracking-wide">SAS Q3 EXPERTISE</div>
                  <div className="text-[10px] text-slate-300">Cabinet d'Expertise Comptable & Conseil Stratégique • Ordre des Experts-Comptables</div>
                </div>
              </div>
              <div className="text-right text-[10px] text-slate-300 hidden sm:block">
                <div className="text-white font-medium">2 bis Parvis Marcellin Berthelot, 59510 HEM</div>
                <div className="text-cyan-300">Tél : 03 20 89 63 50 • www.q3expertise.fr</div>
              </div>
            </div>

            <div className="space-y-3">
              <div>
                <label className="text-slate-700 font-bold block mb-1">Destinataire (Expert-Comptable) :</label>
                <input
                  type="email"
                  value={expertEmailRecipient}
                  onChange={(e) => setExpertEmailRecipient(e.target.value)}
                  className="w-full p-2 bg-white border border-slate-300 rounded-xl font-medium text-slate-900"
                />
              </div>

              <div>
                <label className="text-slate-700 font-bold block mb-1">Objet du message :</label>
                <input
                  type="text"
                  value={expertEmailEditableSubject}
                  onChange={(e) => setExpertEmailEditableSubject(e.target.value)}
                  className="w-full p-2 bg-white border border-slate-300 rounded-xl font-bold text-slate-900"
                />
              </div>

              <div>
                <label className="text-slate-700 font-bold block mb-1">Corps de l'e-mail (Modifiable en direct) :</label>
                <textarea
                  rows={8}
                  value={expertEmailEditableBody}
                  onChange={(e) => setExpertEmailEditableBody(e.target.value)}
                  className="w-full p-3 bg-slate-50 border border-slate-300 rounded-xl font-sans text-xs text-slate-800 leading-relaxed focus:bg-white focus:ring-2 focus:ring-emerald-600"
                />
              </div>
            </div>

            <div className="flex flex-wrap items-center justify-between gap-2 pt-3 border-t border-slate-200">
              <div className="flex flex-wrap items-center gap-2">
                {/* 1. Télécharger message Outlook .eml avec logo officiel intégré */}
                <button
                  type="button"
                  onClick={() => {
                    downloadEmlEmail({
                      recipient: expertEmailRecipient,
                      subject: expertEmailEditableSubject,
                      body: expertEmailEditableBody,
                      ...currentSender,
                    }, `Q3_Synthese_${(selectedProspect.raisonSociale || 'prospect').replace(/\s+/g, '_')}.eml`);
                    onAdvanceStage(selectedProspect.id, 2);
                    setActiveStep(2);
                    setExpertEmailPreviewOpen(false);
                    showNotif("✓ Message Outlook (.eml) avec logo complet généré ! Ouvrez-le d'un clic.");
                  }}
                  className="px-3 py-2 bg-emerald-50 hover:bg-emerald-100 text-emerald-800 font-bold rounded-xl flex items-center gap-1.5 border border-emerald-300 transition-colors"
                  title="Télécharger le fichier message prêt pour Outlook avec logo graphique et mise en page officielle"
                >
                  <Download className="w-3.5 h-3.5 text-emerald-600" />
                  <span>Télécharger .eml (avec logo)</span>
                </button>

                {/* 2. Copier le message HTML enrichi avec Logo */}
                <button
                  type="button"
                  onClick={async () => {
                    await copyEmailWithLogoToClipboard({
                      recipient: expertEmailRecipient,
                      subject: expertEmailEditableSubject,
                      body: expertEmailEditableBody,
                      ...currentSender,
                    });
                    showNotif("✓ Format HTML avec Logo copié ! Collez dans Outlook / Gmail (Ctrl+V).");
                  }}
                  className="px-3 py-2 bg-slate-100 hover:bg-slate-200 text-slate-700 font-bold rounded-xl flex items-center gap-1.5 transition-colors"
                  title="Copier le texte et la signature avec logo à coller dans votre messagerie"
                >
                  <Copy className="w-3.5 h-3.5" />
                  <span>Copier avec Logo</span>
                </button>
              </div>

              <div className="flex gap-2">
                <button
                  type="button"
                  onClick={() => setExpertEmailPreviewOpen(false)}
                  className="px-4 py-2 bg-slate-100 hover:bg-slate-200 text-slate-700 font-bold rounded-xl"
                >
                  Annuler
                </button>
                <button
                  type="button"
                  onClick={handleConfirmSendExpertEmail}
                  disabled={mailSending}
                  className="px-5 py-2 bg-emerald-600 hover:bg-emerald-700 text-white font-bold rounded-xl flex items-center gap-2 shadow-md cursor-pointer disabled:opacity-60"
                >
                  {mailSending ? <Loader2 className="w-4 h-4 animate-spin" /> : <Send className="w-4 h-4" />}
                  <span>{outlookDirect ? 'Envoyer & étape suivante' : 'Ouvrir dans Outlook & étape suivante'}</span>
                </button>
              </div>
            </div>
          </div>
        </div>
      )}

      {/* MODAL 2 : PRÉVISUALISATION & MODIFICATION EMAIL RDV TEAMS AU CLIENT */}
      {clientEmailPreviewOpen && (
        <div className="fixed inset-0 z-50 bg-black/60 backdrop-blur-xs flex items-center justify-center p-4">
          <div className="bg-white rounded-2xl max-w-2xl w-full p-6 shadow-2xl space-y-4 animate-in zoom-in-95 text-xs">
            <div className="flex items-center justify-between border-b border-slate-200 pb-3">
              <div className="flex items-center gap-2">
                <Video className="w-5 h-5 text-blue-600" />
                <h3 className="font-bold text-slate-900 text-sm">
                  Modifier & Envoyer l'E-mail de RDV Teams au Client (avec Logo)
                </h3>
              </div>
              <button
                onClick={() => setClientEmailPreviewOpen(false)}
                className="p-1 text-slate-400 hover:text-slate-600 rounded-lg cursor-pointer"
              >
                ✕
              </button>
            </div>

            {/* APERÇU OFFICIEL DU LOGO ET EN-TÊTE DU CABINET DANS LE MAIL */}
            <div className="bg-gradient-to-r from-[#091527] to-[#1a385f] text-white p-3.5 rounded-xl border-b-2 border-[#00989a] flex items-center justify-between shadow-2xs">
              <div className="flex items-center gap-3">
                <div className="w-10 h-10 rounded-lg bg-white/10 border border-[#00989a] flex flex-col items-center justify-center font-serif text-white shadow-xs">
                  <span className="text-sm font-light leading-none">Q3</span>
                  <span className="text-[6px] text-cyan-400 font-sans tracking-widest font-bold">EXPERTISE</span>
                </div>
                <div>
                  <div className="font-bold text-xs tracking-wide">SAS Q3 EXPERTISE</div>
                  <div className="text-[10px] text-slate-300">Cabinet d'Expertise Comptable & Conseil Stratégique • Ordre des Experts-Comptables</div>
                </div>
              </div>
              <div className="text-right text-[10px] text-slate-300 hidden sm:block">
                <div className="text-white font-medium">2 bis Parvis Marcellin Berthelot, 59510 HEM</div>
                <div className="text-cyan-300">Tél : 03 20 89 63 50 • www.q3expertise.fr</div>
              </div>
            </div>

            <div className="space-y-3">
              <div>
                <label className="text-slate-700 font-bold block mb-1">Destinataire (E-mail du prospect) :</label>
                <input
                  type="email"
                  value={clientEmailRecipient}
                  onChange={(e) => setClientEmailRecipient(e.target.value)}
                  className="w-full p-2 bg-white border border-slate-300 rounded-xl font-medium text-slate-900"
                />
              </div>

              <div>
                <label className="text-slate-700 font-bold block mb-1">Objet de l'e-mail :</label>
                <input
                  type="text"
                  value={clientEmailEditableSubject}
                  onChange={(e) => setClientEmailEditableSubject(e.target.value)}
                  className="w-full p-2 bg-white border border-slate-300 rounded-xl font-bold text-slate-900"
                />
              </div>

              <div>
                <label className="text-slate-700 font-bold block mb-1">Corps de l'e-mail (Modifiable en direct) :</label>
                <textarea
                  rows={8}
                  value={clientEmailEditableBody}
                  onChange={(e) => setClientEmailEditableBody(e.target.value)}
                  className="w-full p-3 bg-slate-50 border border-slate-300 rounded-xl font-sans text-xs text-slate-800 leading-relaxed focus:bg-white focus:ring-2 focus:ring-blue-600"
                />
              </div>
            </div>

            <div className="flex flex-wrap items-center justify-between gap-2 pt-3 border-t border-slate-200">
              <div className="flex flex-wrap items-center gap-2">
                {/* 1. Télécharger message Outlook .eml avec logo officiel intégré */}
                <button
                  type="button"
                  onClick={() => {
                    const teamsLink = (selectedProspect.rdvTeamsLink || '');
                    const rdvDateRaw = selectedProspect.rdvDate || '';
                    const rdvHour = selectedProspect.rdvHour || '';
                    generateIcsCalendarFile({
                      title: `Rendez-vous Découverte Q3 Expertise — ${selectedProspect.forme || ''} ${selectedProspect.raisonSociale || ''}`,
                      description: `Rendez-vous de présentation avec ${selectedProspect.expertComptable}.`,
                      startDate: rdvDateRaw,
                      startTime: toIcsTime(rdvHour),
                      durationMinutes: 60,
                      attendeeEmail: clientEmailRecipient || selectedProspect.repMail,
                      organizerEmail: 'contact@q3expertise.fr',
                      teamsLink: teamsLink,
                    });
                    downloadEmlEmail({
                      recipient: clientEmailRecipient,
                      subject: clientEmailEditableSubject,
                      body: clientEmailEditableBody,
                      ...currentSender,
                    }, `Q3_RDV_Teams_${(selectedProspect.raisonSociale || 'client').replace(/\s+/g, '_')}.eml`);
                    showNotif("✓ Fichiers .eml et .ics téléchargés : ouvrez le .eml dans Outlook pour l'envoyer.");
                  }}
                  className="px-3 py-2 bg-blue-50 hover:bg-blue-100 text-blue-800 font-bold rounded-xl flex items-center gap-1.5 border border-blue-300 transition-colors"
                  title="Télécharger le fichier message complet pour Outlook avec logo graphique et invitation"
                >
                  <Download className="w-3.5 h-3.5 text-blue-600" />
                  <span>Télécharger .eml (avec logo)</span>
                </button>

                {/* 2. Copier avec Logo HTML */}
                <button
                  type="button"
                  onClick={async () => {
                    await copyEmailWithLogoToClipboard({
                      recipient: clientEmailRecipient,
                      subject: clientEmailEditableSubject,
                      body: clientEmailEditableBody,
                      ...currentSender,
                    });
                    showNotif("✓ Format HTML avec Logo copié ! Collez dans Outlook / Gmail (Ctrl+V).");
                  }}
                  className="px-3 py-2 bg-slate-100 hover:bg-slate-200 text-slate-700 font-bold rounded-xl flex items-center gap-1.5 transition-colors"
                  title="Copier le message au format riche avec logo"
                >
                  <Copy className="w-3.5 h-3.5" />
                  <span>Copier avec Logo</span>
                </button>

                {/* 3. Télécharger .ics */}
                <button
                  type="button"
                  onClick={() => {
                    const teamsLink = (selectedProspect.rdvTeamsLink || '');
                    const rdvDateRaw = selectedProspect.rdvDate || '';
                    const rdvHour = selectedProspect.rdvHour || '';
                    generateIcsCalendarFile({
                      title: `Rendez-vous Découverte Q3 Expertise — ${selectedProspect.forme || ''} ${selectedProspect.raisonSociale || ''}`,
                      description: `Rendez-vous de présentation avec ${selectedProspect.expertComptable}.`,
                      startDate: rdvDateRaw,
                      startTime: toIcsTime(rdvHour),
                      durationMinutes: 60,
                      attendeeEmail: clientEmailRecipient || selectedProspect.repMail,
                      organizerEmail: 'contact@q3expertise.fr',
                      teamsLink: teamsLink,
                    });
                    showNotif("✓ Fichier calendrier Outlook (.ics) téléchargé !");
                  }}
                  className="px-3 py-2 bg-slate-100 hover:bg-slate-200 text-slate-700 font-bold rounded-xl flex items-center gap-1.5 transition-colors"
                >
                  <Calendar className="w-3.5 h-3.5" />
                  <span>.ics</span>
                </button>
              </div>

              <div className="flex gap-2">
                <button
                  type="button"
                  onClick={() => setClientEmailPreviewOpen(false)}
                  className="px-4 py-2 bg-slate-100 hover:bg-slate-200 text-slate-700 font-bold rounded-xl"
                >
                  Annuler
                </button>
                <button
                  type="button"
                  onClick={handleConfirmSendClientEmail}
                  disabled={mailSending}
                  className="px-5 py-2 bg-blue-600 hover:bg-blue-700 text-white font-bold rounded-xl flex items-center gap-2 shadow-md cursor-pointer disabled:opacity-60"
                >
                  {mailSending ? <Loader2 className="w-4 h-4 animate-spin" /> : <Send className="w-4 h-4" />}
                  <span>{outlookDirect ? "Envoyer l'invitation & passer au chiffrage" : 'Ouvrir dans Outlook & passer au chiffrage'}</span>
                </button>
              </div>
            </div>
          </div>
        </div>
      )}

      {/* MODAL 3 : CRÉER UN NOUVEAU PROSPECT & DÉMARRER L'APPEL */}
      {notesWorkspace && (
        <DossierNotesWorkspace
          prospect={selectedProspect}
          missions={missions}
          initialTab={notesWorkspace}
          userName={`${currentUser.prenom} ${currentUser.nom}`}
          callActive={isCalling && transcribing}
          onUpdate={(p) => {
            selectedProspectRef.current = p;
            onUpdateProspectRef.current(p);
          }}
          onClose={() => setNotesWorkspace(null)}
        />
      )}

      {leaveGuard && (
        <div className="fixed inset-0 z-50 bg-black/50 flex items-center justify-center p-4" role="dialog" aria-label="Fiche non enregistrée">
          <div className="bg-white rounded-2xl max-w-md w-full p-5 space-y-3 text-xs shadow-2xl">
            <h3 className="font-bold text-sm text-slate-900">La fiche en cours n’est pas enregistrée</h3>
            <p className="text-slate-600">
              « {selectedProspect.raisonSociale || selectedProspect.repNom || 'Nouvel appel'} » contient des informations. Voulez-vous l’enregistrer avant de continuer ?
            </p>
            <div className="flex flex-wrap justify-end gap-2 pt-1">
              <button onClick={() => setLeaveGuard(null)} className="px-3 py-2 font-semibold text-slate-600">
                Rester sur la fiche
              </button>
              <button
                onClick={() => {
                  const next = leaveGuard.next;
                  if (!window.confirm('Abandonner définitivement cette fiche et ses notes ?')) return;
                  onDeleteProspect?.(selectedProspectRef.current.id);
                  setLeaveGuard(null);
                  next();
                }}
                className="px-3 py-2 rounded-lg border border-rose-300 text-rose-700 font-bold"
              >
                Abandonner la fiche
              </button>
              <button
                onClick={() => {
                  const next = leaveGuard.next;
                  if (!saveDraft()) return;
                  setLeaveGuard(null);
                  next();
                }}
                className="px-3 py-2 rounded-lg bg-emerald-600 text-white font-bold"
              >
                Enregistrer et continuer
              </button>
            </div>
          </div>
        </div>
      )}
      {composerOpen && (
        <EmailComposerModal
          client={selectedProspect}
          currentUser={currentUser}
          onClose={() => setComposerOpen(false)}
          onSent={(msg) => {
            const cur = selectedProspectRef.current;
            const updated = { ...cur, historique: [...(cur.historique || []), { at: new Date().toLocaleString('fr-FR'), msg }] };
            selectedProspectRef.current = updated;
            onUpdateProspectRef.current(updated);
            showNotif(`✓ ${msg}`);
          }}
        />
      )}
    </div>
  );
};
