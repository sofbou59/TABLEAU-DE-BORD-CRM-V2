import React, { useEffect, useState } from 'react';
import { Cpu, Loader2 } from 'lucide-react';
import { api } from '../serverSync';

interface View {
  baseUrl: string;
  testPath: string;
  createPath: string;
  bodyTemplate: string;
  tokenLast4: string;
  configured: boolean;
  variables: string[];
  webhook: boolean;
}

/**
 * Paramètres › 3 : API Pennylane « Groupe » (Firm Group API). Elle crée les dossiers clients (« companies ») ;
 * les « prospects » du CRM Pennylane ne sont pas accessibles par API. Les adresses et le format exact de la requête
 * viennent de la documentation remise par Pennylane à l'activation : ils se règlent ici, sans toucher au code.
 */
export const PennylaneStatusPanel: React.FC<{ entite?: 'compta' | 'social' }> = ({ entite = 'compta' }) => {
  const q = entite === 'social' ? '?entite=social' : '';
  const [v, setV] = useState<View | null>(null);
  const [form, setForm] = useState({ baseUrl: '', testPath: '', createPath: '', bodyTemplate: '' });
  const [token, setToken] = useState('');
  const [msg, setMsg] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);

  const load = (d: View) => {
    setV(d);
    setForm({ baseUrl: d.baseUrl, testPath: d.testPath, createPath: d.createPath, bodyTemplate: d.bodyTemplate });
  };
  useEffect(() => {
    api(`/api/pennylane/settings${q}`)
      .then((r) => r.json())
      .then(load)
      .catch(() => setMsg('✗ Réglages illisibles.'));
  }, []);

  const save = async (patch: Record<string, unknown>, ok: string) => {
    setMsg(null);
    const r = await api(`/api/pennylane/settings${q}`, { method: 'PUT', body: JSON.stringify(patch) });
    const d = await r.json().catch(() => ({}));
    if (!r.ok) return setMsg(`✗ ${d.error || r.status}`);
    load(d);
    setMsg(ok);
  };
  const test = async () => {
    setBusy(true);
    setMsg(null);
    try {
      const r = await api(`/api/pennylane/test${q}`, { method: 'POST' });
      const d = await r.json().catch(() => ({}));
      setMsg(r.ok ? `${d.ok ? '✓' : '✗'} ${d.detail}` : `✗ ${d.error || r.status}`);
    } finally {
      setBusy(false);
    }
  };

  const input = 'w-full p-2 border border-slate-300 rounded-lg font-mono';
  return (
    <div className="bg-white border border-slate-200 rounded-2xl p-6 shadow-2xs space-y-4 text-xs">
      <h3 className="text-base font-bold text-slate-900 flex items-center gap-2">
        <Cpu className="w-5 h-5 text-cyan-600" /> API Pennylane « Groupe » — création des dossiers clients
      </h3>
      <p className="text-slate-600">
        À demander à Pennylane : l’<strong>API Groupe (Firm Group API)</strong>, pour le groupe de cabinets où les dossiers doivent être créés. Elle crée
        les dossiers clients (« companies ») ; les fiches « prospect » de Pennylane restent gérées dans Pennylane. Une fois l’API activée, recopiez
        ici les informations de leur documentation (adresse, chemins, format de la requête).
      </p>
      {v && (
        <p className={`p-2.5 rounded-lg font-semibold ${v.configured ? 'bg-emerald-50 text-emerald-900' : 'bg-amber-50 text-amber-900'}`}>
          {v.configured
            ? '✓ API configurée : à la signature de la lettre de mission, le dossier est créé dans Pennylane (résultat réel affiché dans l’entrée en relation).'
            : v.webhook
              ? 'API non configurée : la création passe par le flux PENNYLANE_WEBHOOK_URL du serveur.'
              : 'Non configuré : la création du dossier Pennylane reste manuelle.'}
        </p>
      )}
      {msg && <p className={`p-2.5 rounded-lg font-semibold ${msg.startsWith('✓') ? 'bg-emerald-50 text-emerald-900' : 'bg-rose-50 text-rose-800'}`}>{msg}</p>}

      <div className="grid grid-cols-1 md:grid-cols-3 gap-3">
        <label className="space-y-1 md:col-span-3">
          <span className="font-semibold block">Adresse de l’API (https://…)</span>
          <input value={form.baseUrl} onChange={(e) => setForm({ ...form, baseUrl: e.target.value })} placeholder="https://… (documentation Pennylane)" className={input} />
        </label>
        <label className="space-y-1">
          <span className="font-semibold block">Chemin de test (lecture)</span>
          <input value={form.testPath} onChange={(e) => setForm({ ...form, testPath: e.target.value })} className={input} />
        </label>
        <label className="space-y-1 md:col-span-2">
          <span className="font-semibold block">Chemin de création d’un dossier client</span>
          <input value={form.createPath} onChange={(e) => setForm({ ...form, createPath: e.target.value })} className={input} />
        </label>
        <label className="space-y-1 md:col-span-3">
          <span className="font-semibold block">Contenu de la requête de création (JSON, variables entre guillemets)</span>
          <textarea rows={8} value={form.bodyTemplate} onChange={(e) => setForm({ ...form, bodyTemplate: e.target.value })} placeholder='{ "name": "{RAISON_SOCIALE}", … } — champs exacts selon la documentation Pennylane' className={input} />
          {v && <span className="text-slate-500 block">Variables : {v.variables.map((x) => `{${x}}`).join(' ')}</span>}
        </label>
      </div>
      <button onClick={() => save(form, '✓ Réglages Pennylane enregistrés.')} className="px-3 py-2 bg-[#152a4a] text-white font-bold rounded-lg">
        Enregistrer les réglages
      </button>

      <div className="p-3 rounded-xl border border-slate-200 bg-slate-50 space-y-2">
        <div className="font-semibold">Jeton d’accès : {v?.tokenLast4 ? `enregistré (•••• ${v.tokenLast4}), chiffré sur le serveur` : 'aucun'}</div>
        <div className="flex flex-wrap gap-2">
          <input type="password" autoComplete="new-password" value={token} onChange={(e) => setToken(e.target.value)} placeholder="Jeton fourni par Pennylane" className="flex-1 min-w-[240px] p-2 border border-slate-300 rounded-lg font-mono" />
          <button disabled={!token.trim()} onClick={() => save({ token: token.trim() }, '✓ Jeton enregistré (chiffré).').then(() => setToken(''))} className="px-3 py-2 bg-[#152a4a] text-white font-bold rounded-lg disabled:opacity-50">
            Enregistrer le jeton
          </button>
          {v?.tokenLast4 && (
            <button onClick={() => window.confirm('Supprimer le jeton Pennylane ?') && save({ token: '' }, '✓ Jeton supprimé.')} className="px-3 py-2 border border-rose-300 text-rose-700 font-semibold rounded-lg">
              Supprimer
            </button>
          )}
          <button onClick={test} disabled={busy} className="px-3 py-2 bg-cyan-700 text-white font-bold rounded-lg flex items-center gap-1.5 disabled:opacity-50">
            {busy && <Loader2 className="w-4 h-4 animate-spin" />} Tester la connexion
          </button>
        </div>
        <p className="text-[10px] text-slate-500">Le jeton n’est jamais réaffiché ni enregistré dans le navigateur. Le client test n’est jamais envoyé à Pennylane.</p>
      </div>
    </div>
  );
};
