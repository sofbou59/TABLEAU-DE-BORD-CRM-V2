import React, { useEffect, useRef, useState } from 'react';
import { ArrowLeft, CheckCircle2, Loader2, Mic, MicOff, Phone, Sparkles, Briefcase, UserCheck } from 'lucide-react';
import { MissionItem, ProspectClient } from '../types';
import { useSpeechDictation } from '../hooks/useSpeechDictation';
import { generateAiRdvSynthesis, isAiAvailable } from '../utils/callSynthesis';
import { formatEuro } from '../utils/calculations';
import { getStoredAdvancedSettings } from '../utils/cabinetSettingsStorage';

export type NotesTab = 'appel' | 'rdv' | 'proposition';

interface Props {
  prospect: ProspectClient;
  missions: MissionItem[];
  initialTab: NotesTab;
  userName: string;
  /** Un appel est en cours : sa transcription utilise déjà le micro */
  callActive?: boolean;
  onUpdate: (p: ProspectClient) => void;
  onClose: () => void;
}

const fmt = (iso?: string) => (iso ? new Date(iso).toLocaleString('fr-FR', { dateStyle: 'short', timeStyle: 'short' }) : '');

/**
 * Espace de travail plein écran regroupant, sans les mélanger :
 * la synthèse de l'appel initial, les notes et la synthèse du rendez-vous expert, la proposition commerciale.
 * Accessible à toutes les étapes : rien n'est perdu en changeant d'étape.
 */
export const DossierNotesWorkspace: React.FC<Props> = ({ prospect, missions, initialTab, userName, callActive = false, onUpdate, onClose }) => {
  const [tab, setTab] = useState<NotesTab>(initialTab);
  const [aiBusy, setAiBusy] = useState(false);
  const [aiOn, setAiOn] = useState<boolean | null>(null);
  const [message, setMessage] = useState<string | null>(null);
  const dictationAllowed = getStoredAdvancedSettings().transcriptionEnabled !== false;

  // Toujours écrire à partir de la dernière version de la fiche (la dictée arrive de façon asynchrone)
  const latest = useRef(prospect);
  latest.current = prospect;
  const patch = (fields: Partial<ProspectClient>) => {
    const next = { ...latest.current, ...fields };
    latest.current = next;
    onUpdate(next);
  };

  // Une seule dictée à la fois, dirigée vers le champ choisi (notes ou synthèse, appel ou rendez-vous)
  type DictField = 'callNotes' | 'callSynthese' | 'rdvCompteRendu' | 'rdvSynthese';
  const [dictField, setDictField] = useState<DictField>('rdvCompteRendu');
  const dictFieldRef = useRef<DictField>('rdvCompteRendu');
  const dictation = useSpeechDictation((text) => {
    const f = dictFieldRef.current;
    const prev = String(latest.current[f] || '');
    patch({ [f]: prev ? `${prev.replace(/\s+$/, '')}\n${text}` : text } as Partial<ProspectClient>);
  });
  const startDictation = (f: DictField) => {
    if (dictation.active) dictation.stop();
    dictFieldRef.current = f;
    setDictField(f);
    setTimeout(() => dictation.start(), dictation.active ? 300 : 0);
  };

  /** Bouton micro d'un champ ; désactivé pendant un appel (la transcription de l'appel utilise déjà le micro). */
  const MicButton = ({ field, label }: { field: DictField; label: string }) =>
    !dictationAllowed ? null : callActive ? (
      <span className="text-[11px] text-emerald-700 font-semibold">Appel en cours : la transcription alimente les notes de l’appel</span>
    ) : dictation.active && dictField === field ? (
      <button onClick={dictation.stop} className="px-3 py-1.5 bg-rose-600 text-white font-bold rounded-lg flex items-center gap-1.5">
        <MicOff className="w-4 h-4" /> Arrêter la dictée
      </button>
    ) : (
      <button
        onClick={() => startDictation(field)}
        disabled={!dictation.supported}
        title={dictation.supported ? '' : 'Dictée disponible dans Google Chrome ou Microsoft Edge'}
        className="px-3 py-1.5 bg-blue-600 text-white font-bold rounded-lg flex items-center gap-1.5 disabled:opacity-50"
      >
        <Mic className="w-4 h-4" /> {label}
      </button>
    );

  const DictationStatus = ({ field }: { field: DictField }) => (
    <>
      {dictation.active && dictField === field && (
        <div className="p-2 rounded-lg bg-rose-50 border border-rose-200 text-rose-900 flex items-center gap-2">
          <span className="w-2 h-2 rounded-full bg-rose-600 animate-pulse" />
          Dictée en cours{dictation.interim ? ` : « ${dictation.interim} »` : '…'}
        </div>
      )}
      {dictation.error && dictField === field && <div className="p-2 rounded-lg bg-amber-50 border border-amber-200 text-amber-900 font-semibold">{dictation.error}</div>}
    </>
  );

  useEffect(() => {
    isAiAvailable().then(setAiOn);
  }, []);

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => e.key === 'Escape' && onClose();
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [onClose]);

  const switchTab = (t: NotesTab) => {
    if (dictation.active) dictation.stop();
    setTab(t);
  };

  const handleRdvSynthesis = async () => {
    if (dictation.active) dictation.stop();
    if (!(latest.current.rdvCompteRendu || '').trim()) {
      setMessage('Saisissez ou dictez d’abord les notes du rendez-vous.');
      return;
    }
    if ((latest.current.rdvSynthese || '').trim() && !window.confirm('Remplacer la synthèse actuelle du rendez-vous ?')) return;
    setAiBusy(true);
    setMessage(null);
    try {
      const res = await generateAiRdvSynthesis(latest.current);
      if (!res) setMessage('Rédaction IA non configurée sur le serveur (clé ANTHROPIC_API_KEY) : rédigez la synthèse directement.');
      else if ('error' in res) setMessage(`Rédaction IA indisponible : ${res.error}`);
      else {
        patch({ rdvSynthese: res.text, rdvSyntheseValideeAt: undefined });
        setMessage('✓ Synthèse rédigée par l’IA : relisez-la, corrigez-la si besoin puis validez-la.');
      }
    } finally {
      setAiBusy(false);
    }
  };

  const selected = missions.filter((m) => (prospect.missionsSelectionnees || []).includes(m.id));
  const tabs: { id: NotesTab; label: string; icon: React.ReactNode; done: boolean }[] = [
    { id: 'appel', label: 'Appel initial', icon: <Phone className="w-4 h-4" />, done: Boolean(prospect.callSyntheseValideeAt) },
    { id: 'rdv', label: 'Rendez-vous expert', icon: <UserCheck className="w-4 h-4" />, done: Boolean(prospect.rdvSyntheseValideeAt) },
    { id: 'proposition', label: 'Proposition commerciale', icon: <Briefcase className="w-4 h-4" />, done: selected.length > 0 },
  ];

  return (
    <div className="fixed inset-0 z-50 bg-slate-100 flex flex-col text-xs" role="dialog" aria-label="Notes du dossier">
      <header className="bg-[#0b192c] text-white px-4 sm:px-6 py-3 flex flex-wrap items-center gap-3 justify-between">
        <div className="flex items-center gap-3 min-w-0">
          <button onClick={onClose} className="flex items-center gap-1.5 px-3 py-2 bg-white/10 hover:bg-white/20 rounded-lg font-bold">
            <ArrowLeft className="w-4 h-4" /> Revenir au dossier
          </button>
          <div className="min-w-0">
            <div className="font-bold text-sm truncate">Notes du dossier — {[prospect.forme, prospect.raisonSociale].filter(Boolean).join(' ') || 'Prospect sans nom'}</div>
            <div className="text-slate-300 text-[11px]">Enregistrement automatique à chaque modification</div>
          </div>
        </div>
        <nav className="flex flex-wrap gap-1.5">
          {tabs.map((t) => (
            <button
              key={t.id}
              onClick={() => switchTab(t.id)}
              className={`flex items-center gap-1.5 px-3 py-2 rounded-lg font-bold ${tab === t.id ? 'bg-white text-[#0b192c]' : 'bg-white/10 hover:bg-white/20'}`}
            >
              {t.icon} {t.label}
              {t.done && <CheckCircle2 className="w-3.5 h-3.5 text-emerald-500" />}
            </button>
          ))}
        </nav>
      </header>

      <main className="flex-1 overflow-auto p-3 sm:p-6">
        {message && (
          <div className="mb-3 p-2.5 rounded-lg border border-blue-200 bg-blue-50 text-blue-900 font-semibold flex justify-between gap-2">
            <span>{message}</span>
            <button onClick={() => setMessage(null)} aria-label="Fermer">✕</button>
          </div>
        )}

        {tab === 'appel' && (
          <div className="grid grid-cols-1 lg:grid-cols-2 gap-4 h-full">
            <section className="bg-white rounded-2xl border border-slate-200 p-4 flex flex-col gap-2 min-h-[50vh]">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <h2 className="font-bold text-sm text-slate-900">Notes prises pendant l’appel</h2>
                <MicButton field="callNotes" label="Dicter" />
              </div>
              <DictationStatus field="callNotes" />
              <textarea
                value={prospect.callNotes || ''}
                onChange={(e) => patch({ callNotes: e.target.value })}
                className="flex-1 w-full p-3 border border-slate-200 rounded-xl text-[13px] leading-relaxed bg-slate-50 resize-none min-h-[40vh]"
              />
            </section>
            <section className="bg-white rounded-2xl border border-slate-200 p-4 flex flex-col gap-2 min-h-[50vh]">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <h2 className="font-bold text-sm text-slate-900">Synthèse de l’appel (transmise à l’expert)</h2>
                <MicButton field="callSynthese" label="Dicter" />
                {prospect.callSyntheseValideeAt ? (
                  <span className="text-emerald-700 font-bold flex items-center gap-1">
                    <CheckCircle2 className="w-4 h-4" /> Validée le {fmt(prospect.callSyntheseValideeAt)}
                  </span>
                ) : (
                  <button
                    disabled={!(prospect.callSynthese || '').trim()}
                    onClick={() => patch({ callSyntheseValideeAt: new Date().toISOString() })}
                    className="px-3 py-1.5 bg-emerald-600 text-white font-bold rounded-lg disabled:opacity-50"
                  >
                    Valider la synthèse
                  </button>
                )}
              </div>
              <DictationStatus field="callSynthese" />
              <textarea
                value={prospect.callSynthese || ''}
                onChange={(e) => patch({ callSynthese: e.target.value, callSyntheseValideeAt: undefined })}
                placeholder="La synthèse est générée au raccrochage depuis la fiche prospect (étape 1)."
                className="flex-1 w-full p-3 border border-blue-200 rounded-xl text-[13px] leading-relaxed bg-blue-50/30 resize-none min-h-[40vh]"
              />
            </section>
          </div>
        )}

        {tab === 'rdv' && (
          <div className="grid grid-cols-1 lg:grid-cols-2 gap-4 h-full">
            <section className="bg-white rounded-2xl border border-slate-200 p-4 flex flex-col gap-2 min-h-[50vh]">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <h2 className="font-bold text-sm text-slate-900">Notes de l’expert pendant le rendez-vous</h2>
                <MicButton field="rdvCompteRendu" label="Dicter mes notes" />
              </div>
              <DictationStatus field="rdvCompteRendu" />
              <textarea
                value={prospect.rdvCompteRendu || ''}
                onChange={(e) => patch({ rdvCompteRendu: e.target.value })}
                placeholder="Notes libres ou dictées : projet, situation, besoins, honoraires évoqués, pièces à demander…"
                className="flex-1 w-full p-3 border border-slate-200 rounded-xl text-[13px] leading-relaxed bg-slate-50 resize-none min-h-[40vh]"
              />
            </section>
            <section className="bg-white rounded-2xl border border-slate-200 p-4 flex flex-col gap-2 min-h-[50vh]">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <h2 className="font-bold text-sm text-slate-900">Synthèse structurée du rendez-vous</h2>
                <MicButton field="rdvSynthese" label="Dicter" />
                <div className="flex flex-wrap gap-2">
                  <button
                    onClick={handleRdvSynthesis}
                    disabled={aiBusy || aiOn === false}
                    title={aiOn === false ? 'IA non configurée sur le serveur' : ''}
                    className="px-3 py-1.5 bg-indigo-600 text-white font-bold rounded-lg flex items-center gap-1.5 disabled:opacity-50"
                  >
                    {aiBusy ? <Loader2 className="w-4 h-4 animate-spin" /> : <Sparkles className="w-4 h-4" />} Rédiger avec l’IA
                  </button>
                  {prospect.rdvSyntheseValideeAt ? (
                    <span className="text-emerald-700 font-bold flex items-center gap-1">
                      <CheckCircle2 className="w-4 h-4" /> Validée le {fmt(prospect.rdvSyntheseValideeAt)}
                    </span>
                  ) : (
                    <button
                      disabled={!(prospect.rdvSynthese || '').trim()}
                      onClick={() => patch({ rdvSyntheseValideeAt: new Date().toISOString(), historique: [...(latest.current.historique || []), { at: new Date().toLocaleString('fr-FR'), msg: `Synthèse du rendez-vous validée par ${userName}` }] })}
                      className="px-3 py-1.5 bg-emerald-600 text-white font-bold rounded-lg disabled:opacity-50"
                    >
                      Valider la synthèse
                    </button>
                  )}
                </div>
              </div>
              {aiOn === false && <p className="text-slate-500">IA non configurée : rédigez la synthèse ici, elle sera enregistrée de la même façon.</p>}
              <DictationStatus field="rdvSynthese" />
              <textarea
                value={prospect.rdvSynthese || ''}
                onChange={(e) => patch({ rdvSynthese: e.target.value, rdvSyntheseValideeAt: undefined })}
                placeholder="CONTEXTE ET PROJET…  BESOINS…  MISSIONS ENVISAGÉES…  PROCHAINES ÉTAPES…"
                className="flex-1 w-full p-3 border border-indigo-200 rounded-xl text-[13px] leading-relaxed bg-indigo-50/30 resize-none min-h-[40vh]"
              />
            </section>
          </div>
        )}

        {tab === 'proposition' && (
          <section className="bg-white rounded-2xl border border-slate-200 p-4 max-w-3xl mx-auto space-y-3">
            <h2 className="font-bold text-sm text-slate-900">Proposition commerciale (étape 3)</h2>
            {selected.length ? (
              <table className="w-full">
                <thead>
                  <tr className="text-left text-slate-500 border-b">
                    <th className="py-1.5">Mission</th>
                    <th className="py-1.5 text-right">Honoraires annuels HT</th>
                  </tr>
                </thead>
                <tbody>
                  {selected.map((m) => (
                    <tr key={m.id} className="border-b border-slate-100">
                      <td className="py-1.5">{m.label}</td>
                      <td className="py-1.5 text-right font-mono">{formatEuro(m.priceAnnualHT)}</td>
                    </tr>
                  ))}
                  <tr className="font-bold">
                    <td className="py-2">Total annuel HT — mensualité TTC</td>
                    <td className="py-2 text-right font-mono">
                      {formatEuro(prospect.honoHT || 0)} — {formatEuro(prospect.ttcMois || 0)} / mois
                    </td>
                  </tr>
                </tbody>
              </table>
            ) : (
              <p className="text-slate-500">Aucune mission sélectionnée pour l’instant (étape 3 « Découverte & Chiffrage »).</p>
            )}
          </section>
        )}
      </main>
    </div>
  );
};
