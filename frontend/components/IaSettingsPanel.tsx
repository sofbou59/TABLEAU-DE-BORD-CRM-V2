import React, { useEffect, useState } from 'react';
import { Bot, Loader2, RotateCcw, Save } from 'lucide-react';
import { api } from '../serverSync';
import { AiProfilsPanel, AiProfilView } from './AiProfilsPanel';

type Provider = 'anthropic' | 'openai';
type PromptId = 'synthese_appel' | 'compte_rendu_rdv' | 'proposition_honoraires' | 'reformulation_mail' | 'synthese_echange' | 'synthese_dossier';

interface AiSettings {
  provider: Provider;
  model: string;
  defaultModels: Record<Provider, string>;
  keyLast4: string;
  keySource: 'parametres' | 'env' | null;
  lecturePieces: boolean;
  prompts: Record<PromptId, string>;
  defaultPrompts: Record<PromptId, string>;
  profils: AiProfilView[];
  usage: Record<string, string>;
}

const PROMPTS: { id: PromptId; label: string }[] = [
  { id: 'synthese_appel', label: 'Synthèse d’appel (mail à l’expert)' },
  { id: 'compte_rendu_rdv', label: 'Compte rendu de rendez-vous' },
  { id: 'proposition_honoraires', label: 'Proposition d’honoraires' },
  { id: 'reformulation_mail', label: 'Reformulation d’e-mails' },
  { id: 'synthese_echange', label: 'Synthèse d’un échange client (registre)' },
  { id: 'synthese_dossier', label: 'Synthèse globale du dossier (compta / social)' },
];

/**
 * Paramètres › Intelligence artificielle : fournisseur (Claude ou ChatGPT), clé API, modèle, test de connexion et consignes.
 * La clé est envoyée une seule fois au serveur, qui la chiffre ; seuls ses 4 derniers caractères sont réaffichés.
 */
export const IaSettingsPanel: React.FC = () => {
  const [s, setS] = useState<AiSettings | null>(null);
  const [key, setKey] = useState('');
  const [prompt, setPrompt] = useState<PromptId>('synthese_appel');
  const [drafts, setDrafts] = useState<Partial<Record<PromptId, string>>>({});
  const [msg, setMsg] = useState<string | null>(null);
  const [testing, setTesting] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const load = async () => {
    const r = await api('/api/ai/settings');
    const d = await r.json().catch(() => ({}));
    if (!r.ok) return setError(d.error || `Erreur ${r.status}`);
    setS(d);
    setDrafts({});
  };
  useEffect(() => {
    load();
  }, []);

  const save = async (patch: Record<string, unknown>, ok: string) => {
    setMsg(null);
    const r = await api('/api/ai/settings', { method: 'PUT', body: JSON.stringify(patch) });
    const d = await r.json().catch(() => ({}));
    if (!r.ok) return setMsg(`✗ ${d.error || r.status}`);
    setS(d);
    setDrafts({});
    setMsg(ok);
  };

  const test = async () => {
    setTesting(true);
    setMsg(null);
    try {
      const r = await api('/api/ai/test', { method: 'POST' });
      const d = await r.json().catch(() => ({}));
      setMsg(r.ok ? `✓ Connexion réussie (${d.provider === 'openai' ? 'ChatGPT' : 'Claude'}, modèle ${d.model}) : réponse « ${d.reponse} ».` : `✗ ${d.error || r.status}`);
    } finally {
      setTesting(false);
    }
  };

  if (error) return <div className="p-4 bg-rose-50 border border-rose-200 rounded-xl text-rose-800 text-xs">{error}</div>;
  if (!s)
    return (
      <div className="text-xs text-slate-500 flex items-center gap-2">
        <Loader2 className="w-4 h-4 animate-spin" /> Chargement…
      </div>
    );

  const current = drafts[prompt] ?? s.prompts[prompt];
  const isDefault = current.trim() === s.defaultPrompts[prompt].trim();
  return (
    <div className="bg-white border border-slate-200 rounded-2xl p-6 shadow-2xs space-y-5 text-xs">
      <div>
        <h3 className="text-base font-bold text-slate-900 flex items-center gap-2">
          <Bot className="w-5 h-5 text-violet-600" /> Intelligence artificielle
        </h3>
        <p className="text-slate-500 text-[11px] mt-0.5">
          Utilisée pour la synthèse d’appel, le compte rendu de RDV, la proposition d’honoraires et la reformulation des e-mails. Seules les données
          utiles sont transmises : jamais de RIB, d’identifiant ni de mot de passe.
        </p>
      </div>

      {msg && <div className={`p-2.5 rounded-lg ${msg.startsWith('✓') ? 'bg-emerald-50 text-emerald-900' : 'bg-rose-50 text-rose-800'}`}>{msg}</div>}

      <div className="grid grid-cols-1 md:grid-cols-3 gap-3 items-end">
        <label className="space-y-1">
          <span className="font-semibold block">Fournisseur</span>
          <select value={s.provider} onChange={(e) => save({ provider: e.target.value }, '✓ Fournisseur enregistré.')} className="w-full p-2 border border-slate-300 rounded-lg bg-white">
            <option value="anthropic">Claude (Anthropic)</option>
            <option value="openai">ChatGPT (OpenAI)</option>
          </select>
        </label>
        <label className="space-y-1">
          <span className="font-semibold block">Modèle</span>
          <input
            defaultValue={s.model}
            key={`${s.provider}-${s.model}`}
            placeholder={`Par défaut : ${s.defaultModels[s.provider]}`}
            onBlur={(e) => e.target.value.trim() !== s.model && save({ model: e.target.value }, '✓ Modèle enregistré.')}
            className="w-full p-2 border border-slate-300 rounded-lg font-mono"
          />
        </label>
        <button onClick={test} disabled={testing || !s.keySource} className="px-3 py-2 bg-violet-600 text-white font-bold rounded-lg flex items-center justify-center gap-1.5 disabled:opacity-50">
          {testing && <Loader2 className="w-4 h-4 animate-spin" />} Tester la connexion
        </button>
      </div>

      <div className="p-3 rounded-xl border border-slate-200 bg-slate-50 space-y-2">
        <div className="font-semibold">
          Clé API :{' '}
          {s.keySource === 'parametres'
            ? `enregistrée (•••• ${s.keyLast4}), chiffrée sur le serveur`
            : s.keySource === 'env'
              ? `fournie par le serveur (.env, •••• ${s.keyLast4})`
              : 'aucune — l’IA est désactivée'}
        </div>
        <div className="flex flex-wrap gap-2">
          <input
            type="password"
            value={key}
            onChange={(e) => setKey(e.target.value)}
            autoComplete="new-password"
            placeholder={s.provider === 'openai' ? 'sk-…' : 'sk-ant-…'}
            className="flex-1 min-w-[240px] p-2 border border-slate-300 rounded-lg font-mono"
          />
          <button
            disabled={!key.trim()}
            onClick={() => save({ apiKey: key.trim() }, '✓ Clé enregistrée (chiffrée). Cliquez sur « Tester la connexion ».').then(() => setKey(''))}
            className="px-3 py-2 bg-[#152a4a] text-white font-bold rounded-lg disabled:opacity-50"
          >
            Enregistrer la clé
          </button>
          {s.keySource === 'parametres' && (
            <button
              onClick={() => window.confirm('Supprimer la clé API enregistrée ?') && save({ apiKey: '' }, '✓ Clé supprimée.')}
              className="px-3 py-2 border border-rose-300 text-rose-700 font-semibold rounded-lg"
            >
              Supprimer la clé
            </button>
          )}
        </div>
        <p className="text-[10px] text-slate-500">La clé n’est jamais réaffichée ni enregistrée dans le navigateur.</p>
      </div>

      <div className="p-3 rounded-xl border border-slate-200 space-y-1.5">
        <label className="flex items-center gap-2 font-semibold">
          <input
            type="checkbox"
            checked={s.lecturePieces}
            onChange={(e) => save({ lecturePieces: e.target.checked }, e.target.checked ? '✓ Lecture des pièces d’identité activée.' : '✓ Lecture des pièces d’identité désactivée.')}
          />
          Lire automatiquement la date d’expiration des pièces d’identité (bouton « Lire sur le document »)
        </label>
        <p className="text-[11px] text-slate-500">
          La photo ou le PDF de la pièce est envoyé au fournisseur IA choisi ci-dessus, uniquement au clic. Seuls le type de pièce et la date
          d’expiration sont demandés ; le fichier n’est pas conservé par le site. À mentionner dans le registre RGPD du cabinet (sous-traitant IA).
        </p>
      </div>

      <div className="space-y-2">
        <div className="font-bold text-slate-900">Consignes données à l’IA (prompts)</div>
        <div className="flex flex-wrap gap-1.5">
          {PROMPTS.map((p) => (
            <button
              key={p.id}
              onClick={() => setPrompt(p.id)}
              className={`px-3 py-1.5 rounded-lg border font-semibold ${prompt === p.id ? 'bg-[#0b192c] text-white border-[#0b192c]' : 'bg-white border-slate-300'}`}
            >
              {p.label}
            </button>
          ))}
        </div>
        <textarea rows={16} value={current} onChange={(e) => setDrafts({ ...drafts, [prompt]: e.target.value })} className="w-full p-2 border border-slate-300 rounded-lg font-mono text-[11px]" />
        <div className="flex gap-2">
          <button
            disabled={drafts[prompt] === undefined}
            onClick={() => save({ prompts: { [prompt]: current } }, '✓ Consigne enregistrée.')}
            className="px-3 py-2 bg-blue-600 text-white font-bold rounded-lg flex items-center gap-1.5 disabled:opacity-50"
          >
            <Save className="w-4 h-4" /> Enregistrer la consigne
          </button>
          {!isDefault && (
            <button onClick={() => save({ prompts: { [prompt]: '' } }, '✓ Consigne d’origine rétablie.')} className="px-3 py-2 border border-slate-300 rounded-lg font-semibold flex items-center gap-1.5">
              <RotateCcw className="w-4 h-4" /> Rétablir la consigne d’origine
            </button>
          )}
        </div>
      </div>
      <AiProfilsPanel profils={s.profils || []} usage={s.usage || {}} onChange={(d) => setS(d)} />
    </div>
  );
};
