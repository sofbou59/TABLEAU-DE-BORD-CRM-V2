import React, { useRef, useState } from 'react';
import { FileText, Loader2, Mic, MicOff, Plus, Search, Sparkles, Video } from 'lucide-react';
import { Echange, ProspectClient } from '../types';
import { useSpeechDictation } from '../hooks/useSpeechDictation';
import { api, getServerIdentity } from '../serverSync';
import { nomDe } from '../utils/me';
import { fetchTeamsTranscript, vttEnTexte } from '../utils/outlookMail';

const THEMES: Record<Echange['theme'], string> = { comptable: 'Comptable', fiscal: 'Fiscal', juridique: 'Juridique', social: 'Social / paie', gestion: 'Gestion', bilan: 'Discussion bilan (expert)', autre: 'Autre' };
const CANAUX: Record<Echange['canal'], string> = { appel: 'Appel', rdv: 'Rendez-vous', email: 'E-mail', teams: 'Teams', autre: 'Autre' };
const today = () => new Date().toISOString().slice(0, 10);
const fr = (d: string) => d.split('-').reverse().join('/');

async function ia(path: string, body: unknown): Promise<string> {
  const r = await api(path, { method: 'POST', body: JSON.stringify(body) });
  const d = await r.json().catch(() => ({}));
  if (!r.ok) throw new Error(d.error || `Erreur ${r.status}`);
  return d.text;
}

/**
 * Registre continu des échanges avec le client : chaque appel / rendez-vous / e-mail est daté, classé
 * (pôle comptable ou social, thème), dicté au micro et résumé par l'IA. L'expert lance une synthèse globale
 * (comptable, sociale, puis combinée) pour reprendre le dossier ou préparer le bilan.
 */
export const EchangesPanel: React.FC<{ client: ProspectClient; onSave: (c: ProspectClient) => void; nouvelAppel?: boolean; notesInitiales?: string }> = ({ client, onSave, nouvelAppel, notesInitiales }) => {
  const me = getServerIdentity()?.profileId || '';
  const vide = (): Partial<Echange> => ({ date: today(), pole: 'compta', theme: 'comptable', canal: 'appel', notes: '', resume: '' });
  const [form, setForm] = useState<Partial<Echange> | null>(() => (nouvelAppel ? { ...vide(), notes: notesInitiales || '' } : null));
  const formRef = useRef(form);
  formRef.current = form;
  const [busy, setBusy] = useState<string | null>(null);
  const [err, setErr] = useState<string | null>(null);
  const [filtrePole, setFiltrePole] = useState<'' | 'compta' | 'social'>('');
  const [search, setSearch] = useState('');
  const [fDu, setFDu] = useState('');
  const [fAu, setFAu] = useState('');
  const [fPar, setFPar] = useState('');
  const [fTheme, setFTheme] = useState('');
  const dictation = useSpeechDictation((text) => {
    const f = formRef.current;
    if (f) setForm({ ...f, notes: f.notes ? `${f.notes.replace(/\s+$/, '')}\n${text}` : text });
  });

  const list = [...(client.echanges || [])]
    .filter((e) => !filtrePole || e.pole === filtrePole)
    .filter((e) => (!fDu || e.date >= fDu) && (!fAu || e.date <= fAu) && (!fPar || e.par === fPar) && (!fTheme || e.theme === fTheme))
    .filter((e) => !search.trim() || `${e.resume} ${e.notes || ''} ${e.interlocuteur || ''}`.toLowerCase().includes(search.trim().toLowerCase()))
    .sort((a, b) => b.date.localeCompare(a.date) || b.creeLe.localeCompare(a.creeLe));

  const run = async (key: string, fn: () => Promise<void>) => {
    setBusy(key);
    setErr(null);
    try {
      await fn();
    } catch (e: any) {
      setErr(e.message);
    } finally {
      setBusy(null);
    }
  };

  const syntheseEchange = () =>
    run('ia', async () => {
      if (!form?.notes?.trim()) throw new Error('Dictez ou saisissez d’abord les notes de l’échange.');
      const text = await ia('/api/ai/echange', { notes: form.notes, pole: form.pole, theme: THEMES[form.theme!], canal: CANAUX[form.canal!] });
      setForm({ ...formRef.current!, resume: text });
    });

  // Discussion bilan sur Teams : transcription récupérée chez Microsoft (organisateur, compte professionnel) ou fichier .vtt
  const transcriptionTeams = () =>
    run('teams', async () => {
      if (!form?.teamsLien?.trim()) throw new Error('Collez le lien de la réunion Teams.');
      const texte = await fetchTeamsTranscript(form.teamsLien);
      setForm({ ...formRef.current!, notes: texte });
    });
  const fichierTranscription = async (f?: File) => {
    if (!f) return;
    const t = await f.text();
    setForm({ ...formRef.current!, notes: /WEBVTT|-->/.test(t) ? vttEnTexte(t) : t });
  };

  const enregistrer = () => {
    if (!form) return;
    const resume = (form.resume || form.notes || '').trim();
    if (!resume) return setErr('Synthèse vide.');
    if (dictation.active) dictation.stop();
    const e: Echange = {
      id: `ech_${Date.now().toString(36)}`,
      date: form.date || today(),
      creeLe: new Date().toISOString(),
      par: me,
      pole: form.pole === 'social' ? 'social' : 'compta',
      theme: (form.theme as Echange['theme']) || 'autre',
      canal: (form.canal as Echange['canal']) || 'appel',
      interlocuteur: form.interlocuteur?.trim() || undefined,
      teamsLien: form.teamsLien?.trim() || undefined,
      resume,
      notes: form.notes?.trim() || undefined,
    };
    onSave({ ...client, echanges: [...(client.echanges || []), e] });
    // Appel client : la prise de notes reste ouverte, vierge, pour l'appel suivant
    setForm(nouvelAppel ? vide() : null);
  };

  const syntheseDossier = () =>
    run('dossier', async () => {
      const echanges = (client.echanges || []).map((e) => ({ date: fr(e.date), pole: e.pole, theme: THEMES[e.theme], resume: e.resume }));
      const texte = await ia('/api/ai/synthese-dossier', { echanges, activite: client.activite });
      onSave({ ...client, syntheseDossier: { at: new Date().toISOString(), par: me, texte } });
    });

  const input = 'p-1.5 border border-slate-300 rounded';
  return (
    <div className="space-y-3 text-xs">
      <div className="flex flex-wrap items-center gap-2">
        <button onClick={() => setForm(vide())} className="px-3 py-1.5 bg-blue-600 text-white rounded-lg font-bold flex items-center gap-1">
          <Plus className="w-3.5 h-3.5" /> Nouvel échange
        </button>
        <button onClick={syntheseDossier} disabled={busy !== null || !(client.echanges || []).length} className="px-3 py-1.5 bg-violet-600 text-white rounded-lg font-bold flex items-center gap-1 disabled:opacity-50">
          {busy === 'dossier' ? <Loader2 className="w-3.5 h-3.5 animate-spin" /> : <Sparkles className="w-3.5 h-3.5" />} Synthèse du dossier (compta + social)
        </button>
        <select value={filtrePole} onChange={(e) => setFiltrePole(e.target.value as any)} className={input}>
          <option value="">Tous les pôles</option>
          <option value="compta">Comptable / fiscal / juridique</option>
          <option value="social">Social</option>
        </select>
        <select value={fTheme} onChange={(e) => setFTheme(e.target.value)} className={input}>
          <option value="">Tous les thèmes</option>
          {Object.entries(THEMES).map(([k, l]) => (
            <option key={k} value={k}>
              {l}
            </option>
          ))}
        </select>
        <select value={fPar} onChange={(e) => setFPar(e.target.value)} className={input}>
          <option value="">Tous les collaborateurs</option>
          {[...new Set((client.echanges || []).map((e) => e.par))].map((p) => (
            <option key={p} value={p}>
              {nomDe(p)}
            </option>
          ))}
        </select>
        <label>
          du <input type="date" value={fDu} onChange={(e) => setFDu(e.target.value)} className={input} />
        </label>
        <label>
          au <input type="date" value={fAu} onChange={(e) => setFAu(e.target.value)} className={input} />
        </label>
        <div className="relative">
          <Search className="w-3.5 h-3.5 text-slate-400 absolute left-2 top-1/2 -translate-y-1/2" />
          <input value={search} onChange={(e) => setSearch(e.target.value)} placeholder="Rechercher…" className={`${input} pl-7 w-44`} />
        </div>
        {(fDu || fAu || fPar || fTheme || filtrePole || search) && (
          <button onClick={() => (setFDu(''), setFAu(''), setFPar(''), setFTheme(''), setFiltrePole(''), setSearch(''))} className="px-2 py-1 border border-slate-300 rounded">
            Effacer
          </button>
        )}
        <span className="text-slate-500">{(client.echanges || []).length} échange(s)</span>
      </div>
      {err && <p className="p-2 rounded bg-rose-50 text-rose-800">{err}</p>}

      {form && (
        <div className="p-3 rounded-xl border border-blue-200 bg-blue-50 space-y-2">
          <div className="flex flex-wrap gap-2">
            <input type="date" value={form.date} onChange={(e) => setForm({ ...form, date: e.target.value })} className={input} />
            <select value={form.canal} onChange={(e) => setForm({ ...form, canal: e.target.value as any })} className={input}>
              {Object.entries(CANAUX).map(([k, l]) => (
                <option key={k} value={k}>
                  {l}
                </option>
              ))}
            </select>
            <select value={form.pole} onChange={(e) => setForm({ ...form, pole: e.target.value as any, theme: e.target.value === 'social' ? 'social' : form.theme })} className={input}>
              <option value="compta">Pôle comptable</option>
              <option value="social">Pôle social</option>
            </select>
            <select value={form.theme} onChange={(e) => setForm({ ...form, theme: e.target.value as any })} className={input}>
              {Object.entries(THEMES).map(([k, l]) => (
                <option key={k} value={k}>
                  {l}
                </option>
              ))}
            </select>
            <input value={form.interlocuteur || ''} onChange={(e) => setForm({ ...form, interlocuteur: e.target.value })} placeholder="Interlocuteur" className={`${input} w-40`} />
          </div>
          <div className="flex items-center gap-2">
            <span className="font-semibold">Notes</span>
            {dictation.supported &&
              (dictation.active ? (
                <button onClick={dictation.stop} className="px-2 py-1 bg-rose-600 text-white rounded font-bold flex items-center gap-1">
                  <MicOff className="w-3.5 h-3.5" /> Arrêter le micro
                </button>
              ) : (
                <button onClick={dictation.start} className="px-2 py-1 bg-emerald-600 text-white rounded font-bold flex items-center gap-1">
                  <Mic className="w-3.5 h-3.5" /> Micro
                </button>
              ))}
            {dictation.interim && <span className="text-slate-400 italic">{dictation.interim}</span>}
            {dictation.error && <span className="text-rose-700">{dictation.error}</span>}
          </div>
          {(form.canal === 'teams' || form.theme === 'bilan') && (
            <div className="flex flex-wrap items-center gap-2 p-2 rounded bg-white border border-blue-200">
              <Video className="w-4 h-4 text-indigo-600" />
              <input value={form.teamsLien || ''} onChange={(e) => setForm({ ...form, teamsLien: e.target.value })} placeholder="Lien de la réunion Teams" className={`${input} flex-1 min-w-[220px]`} />
              <button onClick={transcriptionTeams} disabled={busy !== null} className="px-2 py-1 bg-indigo-600 text-white rounded font-bold flex items-center gap-1 disabled:opacity-50">
                {busy === 'teams' ? <Loader2 className="w-3.5 h-3.5 animate-spin" /> : <Video className="w-3.5 h-3.5" />} Récupérer la transcription Teams
              </button>
              <label className="px-2 py-1 border border-slate-300 rounded font-semibold flex items-center gap-1 cursor-pointer">
                <FileText className="w-3.5 h-3.5" /> Fichier de transcription (.vtt, .txt)
                <input type="file" accept=".vtt,.txt" className="hidden" onChange={(e) => fichierTranscription(e.target.files?.[0])} />
              </label>
              <span className="text-[10px] text-slate-500 w-full">
                Pendant la réunion : « … › Enregistrer et transcrire › Démarrer la transcription ». Récupération automatique : organisateur de la réunion, compte Microsoft 365 professionnel. Sinon, téléchargez la transcription depuis Teams et déposez le fichier.
              </span>
            </div>
          )}
          <textarea rows={5} value={form.notes} onChange={(e) => setForm({ ...form, notes: e.target.value })} className={`${input} w-full`} />
          <div className="flex items-center gap-2">
            <span className="font-semibold">Synthèse</span>
            <button onClick={syntheseEchange} disabled={busy !== null} className="px-2 py-1 bg-violet-600 text-white rounded font-bold flex items-center gap-1 disabled:opacity-50">
              {busy === 'ia' ? <Loader2 className="w-3.5 h-3.5 animate-spin" /> : <Sparkles className="w-3.5 h-3.5" />} Synthèse IA
            </button>
          </div>
          <textarea rows={5} value={form.resume} onChange={(e) => setForm({ ...form, resume: e.target.value })} placeholder="Résumé classé au registre (sinon les notes)" className={`${input} w-full`} />
          <div className="flex justify-end gap-2">
            <button onClick={() => setForm(nouvelAppel ? vide() : null)} className="px-3 py-1.5 border border-slate-300 rounded-lg">
              Annuler
            </button>
            <button onClick={enregistrer} className="px-3 py-1.5 bg-[#152a4a] text-white rounded-lg font-bold">
              Enregistrer au registre
            </button>
          </div>
        </div>
      )}

      {client.syntheseDossier && (
        <details className="p-3 rounded-xl border border-violet-200 bg-violet-50" open>
          <summary className="font-bold cursor-pointer">
            Synthèse du dossier — {new Date(client.syntheseDossier.at).toLocaleDateString('fr-FR')} ({nomDe(client.syntheseDossier.par)})
          </summary>
          <pre className="whitespace-pre-wrap font-sans mt-2">{client.syntheseDossier.texte}</pre>
        </details>
      )}

      <div className="space-y-2">
        {list.map((e) => (
          <div key={e.id} className="p-2.5 rounded-lg border border-slate-200 bg-white">
            <div className="flex flex-wrap items-center gap-1.5 text-[11px]">
              <span className="font-bold">{fr(e.date)}</span>
              <span className={`px-1.5 rounded ${e.pole === 'social' ? 'bg-purple-100 text-purple-800' : 'bg-blue-100 text-blue-800'}`}>{e.pole === 'social' ? 'Social' : 'Comptable'}</span>
              <span className="px-1.5 rounded bg-slate-100">{THEMES[e.theme]}</span>
              <span className="px-1.5 rounded bg-slate-100">{CANAUX[e.canal]}</span>
              <span className="text-slate-500">
                {nomDe(e.par)}
                {e.interlocuteur ? ` ↔ ${e.interlocuteur}` : ''}
              </span>
            </div>
            <pre className="whitespace-pre-wrap font-sans mt-1">{e.resume}</pre>
          </div>
        ))}
        {!list.length && <p className="text-slate-500">Aucun échange enregistré.</p>}
      </div>
    </div>
  );
};
