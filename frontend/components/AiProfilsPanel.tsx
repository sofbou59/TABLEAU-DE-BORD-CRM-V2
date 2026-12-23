import React, { useState } from 'react';
import { Loader2, Plus, Trash2 } from 'lucide-react';
import { api } from '../serverSync';

export interface AiProfilView {
  id: string;
  nom: string;
  provider: 'anthropic' | 'openai' | 'compatible';
  model: string;
  baseUrl?: string;
  apiKeyLast4: string;
}
const TASKS: Record<string, string> = {
  synthese_appel: 'Synthèse d’appel',
  compte_rendu_rdv: 'Compte rendu de RDV',
  proposition_honoraires: 'Proposition d’honoraires',
  reformulation_mail: 'Reformulation d’e-mails',
  synthese_echange: 'Synthèse d’un échange client',
  synthese_dossier: 'Synthèse globale du dossier',
  lecture_pieces: 'Lecture des pièces d’identité',
};
const PROVIDERS = { anthropic: 'Claude (Anthropic)', openai: 'ChatGPT (OpenAI)', compatible: 'Autre, compatible OpenAI (Mistral, Gemini…)' };

/**
 * Plusieurs IA, chacune avec sa clé (chiffrée sur le serveur), puis le choix de l'IA tâche par tâche.
 * Sans choix, une tâche utilise l'IA principale réglée plus haut.
 */
export const AiProfilsPanel: React.FC<{ profils: AiProfilView[]; usage: Record<string, string>; onChange: (d: any) => void }> = ({ profils, usage, onChange }) => {
  const vide = { id: '', nom: '', provider: 'compatible' as AiProfilView['provider'], model: '', baseUrl: 'https://', apiKey: '' };
  const [form, setForm] = useState<typeof vide | null>(null);
  const [msg, setMsg] = useState<string | null>(null);
  const [busy, setBusy] = useState<string | null>(null);
  const call = async (path: string, init: RequestInit, ok: string) => {
    setMsg(null);
    const r = await api(path, init);
    const d = await r.json().catch(() => ({}));
    if (!r.ok) return setMsg(`✗ ${d.error || r.status}`);
    onChange(d);
    setMsg(ok);
    return d;
  };
  const test = async (id: string) => {
    setBusy(id);
    setMsg(null);
    try {
      const r = await api('/api/ai/test', { method: 'POST', body: JSON.stringify({ profil: id }) });
      const d = await r.json().catch(() => ({}));
      setMsg(r.ok ? `✓ ${d.nom} répond (modèle ${d.model}) : « ${d.reponse} ».` : `✗ ${d.error || r.status}`);
    } finally {
      setBusy(null);
    }
  };
  const input = 'p-1.5 border border-slate-300 rounded';
  return (
    <div className="bg-white border border-slate-200 rounded-2xl p-5 space-y-3 text-xs">
      <div className="flex items-center justify-between">
        <div className="font-bold text-sm">Autres IA (autres fournisseurs, autres clés)</div>
        <button onClick={() => setForm(vide)} className="px-3 py-1.5 bg-blue-600 text-white rounded font-bold flex items-center gap-1">
          <Plus className="w-3.5 h-3.5" /> Ajouter une IA
        </button>
      </div>
      {profils.map((p) => (
        <div key={p.id} className="flex flex-wrap items-center gap-2 p-2 rounded border border-slate-200">
          <span className="font-bold">{p.nom}</span>
          <span className="text-slate-500">
            {PROVIDERS[p.provider]} · {p.model || 'modèle ?'} {p.baseUrl ? `· ${p.baseUrl}` : ''} · clé {p.apiKeyLast4 ? `•••• ${p.apiKeyLast4}` : 'absente'}
          </span>
          <button onClick={() => setForm({ ...vide, ...p, baseUrl: p.baseUrl || 'https://', apiKey: '' })} className="ml-auto px-2 py-1 border border-slate-300 rounded">
            Modifier
          </button>
          <button onClick={() => test(p.id)} disabled={busy !== null} className="px-2 py-1 bg-cyan-700 text-white rounded font-bold flex items-center gap-1">
            {busy === p.id && <Loader2 className="w-3 h-3 animate-spin" />} Tester
          </button>
          <button onClick={() => window.confirm(`Supprimer ${p.nom} ?`) && call(`/api/ai/profils/${p.id}`, { method: 'DELETE' }, '✓ IA supprimée.')} aria-label="Supprimer">
            <Trash2 className="w-3.5 h-3.5 text-rose-600" />
          </button>
        </div>
      ))}
      {form && (
        <div className="p-3 rounded border border-blue-200 bg-blue-50 grid grid-cols-1 md:grid-cols-2 gap-2">
          <input value={form.nom} onChange={(e) => setForm({ ...form, nom: e.target.value })} placeholder="Nom (ex. Mistral)" className={input} />
          <select value={form.provider} onChange={(e) => setForm({ ...form, provider: e.target.value as any })} className={input}>
            {Object.entries(PROVIDERS).map(([k, l]) => (
              <option key={k} value={k}>
                {l}
              </option>
            ))}
          </select>
          <input value={form.model} onChange={(e) => setForm({ ...form, model: e.target.value })} placeholder="Modèle (selon la documentation du fournisseur)" className={input} />
          {form.provider === 'compatible' && <input value={form.baseUrl} onChange={(e) => setForm({ ...form, baseUrl: e.target.value })} placeholder="Adresse de l’API (https://…/v1)" className={input} />}
          <input type="password" autoComplete="new-password" value={form.apiKey} onChange={(e) => setForm({ ...form, apiKey: e.target.value })} placeholder={form.id ? 'Nouvelle clé (vide = inchangée)' : 'Clé API'} className={input} />
          <div className="flex gap-2">
            <button onClick={() => call('/api/ai/profils', { method: 'PUT', body: JSON.stringify(form) }, '✓ IA enregistrée (clé chiffrée).').then((d) => d && setForm(null))} className="px-3 py-1.5 bg-[#152a4a] text-white rounded font-bold">
              Enregistrer
            </button>
            <button onClick={() => setForm(null)} className="px-3 py-1.5 border border-slate-300 rounded">
              Annuler
            </button>
          </div>
        </div>
      )}
      <div className="font-bold pt-2">IA utilisée pour chaque tâche</div>
      <div className="grid grid-cols-1 md:grid-cols-2 gap-2">
        {Object.entries(TASKS).map(([t, l]) => (
          <label key={t} className="flex items-center justify-between gap-2">
            {l}
            <select value={usage[t] || ''} onChange={(e) => call('/api/ai/settings', { method: 'PUT', body: JSON.stringify({ usage: { ...usage, [t]: e.target.value } }) }, '✓ Enregistré.')} className={input}>
              <option value="">IA principale</option>
              {profils.map((p) => (
                <option key={p.id} value={p.id}>
                  {p.nom}
                </option>
              ))}
            </select>
          </label>
        ))}
      </div>
      {msg && <p className={`p-2 rounded ${msg.startsWith('✓') ? 'bg-emerald-50 text-emerald-900' : 'bg-rose-50 text-rose-800'}`}>{msg}</p>}
    </div>
  );
};
