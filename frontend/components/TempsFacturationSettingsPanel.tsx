import React, { useEffect, useState } from 'react';
import { Loader2 } from 'lucide-react';
import { apiJson as call } from '../serverSync';

const input = 'w-full p-1.5 border border-slate-300 rounded font-mono';


/** Bloc de réglages d'une API (adresse, clé chiffrée côté serveur, chemins / modèles) avec test réel. */
const ApiBlock: React.FC<{ title: string; intro: string; path: string; fields: [string, string, boolean?][]; testPath?: string }> = ({ title, intro, path, fields, testPath }) => {
  const [v, setV] = useState<any>(null);
  const [form, setForm] = useState<Record<string, string>>({});
  const [token, setToken] = useState('');
  const [msg, setMsg] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const load = (d: any) => {
    setV(d);
    setForm(Object.fromEntries(fields.map(([k]) => [k, d[k] ?? ''])));
  };
  useEffect(() => {
    call(path).then(load).catch((e) => setMsg(`✗ ${e.message}`));
  }, [path]);
  const save = async (patch: Record<string, unknown>, ok: string) => {
    setMsg(null);
    try {
      load(await call(path, { method: 'PUT', body: JSON.stringify(patch) }));
      setMsg(ok);
    } catch (e: any) {
      setMsg(`✗ ${e.message}`);
    }
  };
  const test = async () => {
    setBusy(true);
    setMsg(null);
    try {
      const d = await call(testPath!, { method: 'POST' });
      setMsg(`${d.ok ? '✓' : '✗'} ${d.detail}`);
    } catch (e: any) {
      setMsg(`✗ ${e.message}`);
    } finally {
      setBusy(false);
    }
  };
  return (
    <div className="p-4 rounded-xl border border-slate-200 bg-white space-y-2">
      <div className="font-bold text-sm">{title}</div>
      <p className="text-slate-600">{intro}</p>
      {v && <p className={`font-semibold ${v.configured ? 'text-emerald-700' : 'text-amber-700'}`}>{v.configured ? '✓ Configuré' : 'Non configuré'}</p>}
      <div className="grid grid-cols-1 md:grid-cols-2 gap-2">
        {fields.map(([k, label, big]) => (
          <label key={k} className={big ? 'md:col-span-2' : ''}>
            <span className="font-semibold block">{label}</span>
            {big ? (
              <textarea rows={5} value={form[k] || ''} onChange={(e) => setForm({ ...form, [k]: e.target.value })} className={input} />
            ) : (
              <input value={form[k] || ''} onChange={(e) => setForm({ ...form, [k]: e.target.value })} className={input} />
            )}
          </label>
        ))}
      </div>
      {v?.variables && <p className="text-slate-500">Variables : {v.variables.map((x: string) => `{${x}}`).join(' ')}</p>}
      {v?.lineVariables && <p className="text-slate-500">Variables d’une ligne : {v.lineVariables.map((x: string) => `{${x}}`).join(' ')}</p>}
      <button onClick={() => save(form, '✓ Réglages enregistrés.')} className="px-3 py-1.5 bg-[#152a4a] text-white rounded font-bold">
        Enregistrer
      </button>
      <div className="flex flex-wrap items-center gap-2 pt-1">
        <span>Clé / jeton : {v?.tokenLast4 ? `•••• ${v.tokenLast4} (chiffré sur le serveur)` : 'aucun'}</span>
        <input type="password" autoComplete="new-password" value={token} onChange={(e) => setToken(e.target.value)} placeholder="Nouvelle clé" className="p-1.5 border border-slate-300 rounded w-56" />
        <button disabled={!token.trim()} onClick={() => save({ token: token.trim() }, '✓ Clé enregistrée (chiffrée).').then(() => setToken(''))} className="px-3 py-1.5 bg-[#152a4a] text-white rounded font-bold disabled:opacity-50">
          Enregistrer la clé
        </button>
        {testPath && (
          <button onClick={test} disabled={busy} className="px-3 py-1.5 bg-cyan-700 text-white rounded font-bold flex items-center gap-1">
            {busy && <Loader2 className="w-3.5 h-3.5 animate-spin" />} Tester la connexion
          </button>
        )}
      </div>
      {msg && <p className={`p-2 rounded ${msg.startsWith('✓') ? 'bg-emerald-50 text-emerald-900' : 'bg-rose-50 text-rose-800'}`}>{msg}</p>}
    </div>
  );
};

export const TempsFacturationSettingsPanel: React.FC<{ entite?: 'compta' | 'social' }> = ({ entite = 'compta' }) => {
  const q = entite === 'social' ? '?entite=social' : '';
  const nom = entite === 'social' ? 'Q3 Social' : 'Q3 Expertise';
  return (
  <div className="space-y-4 text-xs">
      <ApiBlock
        title={`Facturation Pennylane (compte Pennylane de ${nom})`}
        intro={`Temps validés par l’expert → facture créée dans Pennylane (${entite === 'social' ? 'prestations du pôle social' : 'prestations des pôles comptable, juridique et conseil'}). Jeton de l’API du compte Pennylane de ${nom} (pas l’API Groupe). Adresse, chemin et format de la facture : d’après la documentation Pennylane. Dans le modèle, mettez "{LIGNES}" à l’endroit de la liste des lignes.`}
        path={`/api/pennylane/facturation${q}`}
        fields={[
          ['baseUrl', 'Adresse de l’API (https://…)'],
          ['path', 'Chemin de création d’une facture'],
          ['bodyTemplate', 'Modèle JSON de la facture', true],
          ['lineTemplate', 'Modèle JSON d’une ligne', true],
        ]}
      />

      <ApiBlock
        title={`API Silae (paie) — ${nom}`}
        intro="Adresse, en-tête d’authentification et chemins : d’après la documentation de l’API remise par Silae. Le numéro de dossier Silae se saisit dans l’onglet « Temps & facturation » de chaque dossier."
        path={`/api/silae/settings${q}`}
        testPath={`/api/silae/test${q}`}
        fields={[
          ['baseUrl', 'Adresse de l’API (https://…)'],
          ['testPath', 'Chemin de test (lecture)'],
          ['authHeader', 'En-tête d’authentification'],
          ['authPrefix', 'Préfixe de la clé (ex. « Bearer »)'],
          ['bulletinsPath', 'Chemin des bulletins d’un dossier ({DOSSIER_SILAE}, {PERIODE})'],
        ]}
      />
  </div>
  );
};
