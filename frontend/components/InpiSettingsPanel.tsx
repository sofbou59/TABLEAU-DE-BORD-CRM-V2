import React, { useEffect, useState } from 'react';
import { Gavel, Loader2 } from 'lucide-react';
import { api } from '../serverSync';

/** Paramètres › 16 : AGO et dépôt au guichet unique de l'INPI (compte INPI chiffré sur le serveur, test réel). */
export const InpiSettingsPanel: React.FC<{ entite?: 'compta' | 'social' }> = ({ entite = 'compta' }) => {
  const q = entite === 'social' ? '?entite=social' : '';
  const [login, setLogin] = useState('');
  const [password, setPassword] = useState('');
  const [passwordSet, setPasswordSet] = useState(false);
  const [msg, setMsg] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  useEffect(() => {
    api(`/api/ago/inpi/settings${q}`)
      .then((r) => r.json())
      .then((d) => {
        setLogin(d.login || '');
        setPasswordSet(Boolean(d.passwordSet));
      })
      .catch(() => undefined);
  }, []);
  const save = async (patch: Record<string, string>) => {
    const r = await api(`/api/ago/inpi/settings${q}`, { method: 'PUT', body: JSON.stringify(patch) });
    const d = await r.json().catch(() => ({}));
    if (!r.ok) return setMsg(`✗ ${d.error || r.status}`);
    setPasswordSet(Boolean(d.passwordSet));
    setPassword('');
    setMsg('✓ Compte INPI enregistré (mot de passe chiffré sur le serveur).');
  };
  const test = async () => {
    setBusy(true);
    try {
      const r = await api(`/api/ago/inpi/test${q}`, { method: 'POST' });
      const d = await r.json().catch(() => ({}));
      setMsg(r.ok ? `${d.ok ? '✓' : '✗'} ${d.detail}` : `✗ ${d.error || r.status}`);
    } finally {
      setBusy(false);
    }
  };
  return (
    <div className="bg-white border border-slate-200 rounded-2xl p-6 shadow-2xs space-y-4 text-xs">
      <h3 className="text-base font-bold text-slate-900 flex items-center gap-2">
        <Gavel className="w-5 h-5 text-violet-600" /> AGO et dépôt des comptes (guichet unique INPI)
      </h3>
      <p className="text-slate-600">
        Les AGO se préparent dans le menu « Assemblées générales » ou depuis chaque dossier (questions sur le résultat, les dividendes, les associés, la
        confidentialité), puis le PV et la déclaration de confidentialité sont générés aux couleurs de vos modèles Word, modifiables, et envoyés en
        signature par Yousign.
      </p>
      {msg && <p className={`p-2.5 rounded-lg font-semibold ${msg.startsWith('✓') ? 'bg-emerald-50 text-emerald-900' : 'bg-rose-50 text-rose-800'}`}>{msg}</p>}
      <div className="grid grid-cols-1 md:grid-cols-2 gap-3">
        <label className="space-y-1">
          <span className="font-semibold block">Identifiant du compte INPI (e-mail)</span>
          <input value={login} onChange={(e) => setLogin(e.target.value)} className="w-full p-2 border border-slate-300 rounded-lg" />
        </label>
        <label className="space-y-1">
          <span className="font-semibold block">Mot de passe INPI {passwordSet ? '(enregistré)' : ''}</span>
          <input type="password" autoComplete="new-password" value={password} onChange={(e) => setPassword(e.target.value)} placeholder={passwordSet ? '•••••••• (inchangé)' : ''} className="w-full p-2 border border-slate-300 rounded-lg" />
        </label>
      </div>
      <div className="flex flex-wrap gap-2">
        <button onClick={() => save({ login, ...(password ? { password } : {}) })} className="px-3 py-2 bg-[#152a4a] text-white font-bold rounded-lg">
          Enregistrer
        </button>
        <button onClick={test} disabled={busy} className="px-3 py-2 bg-violet-600 text-white font-bold rounded-lg flex items-center gap-1.5 disabled:opacity-50">
          {busy && <Loader2 className="w-4 h-4 animate-spin" />} Tester la connexion INPI
        </button>
      </div>
      <p className="text-[10px] text-slate-500">
        Le mot de passe est chiffré sur le serveur et n’est jamais réaffiché. Le dépôt des comptes par API nécessite la documentation de l’API « formalités » du
        guichet unique (à demander à l’INPI) : en attendant, le dépôt se fait sur procedures.inpi.fr et se confirme dans le dossier.
      </p>
    </div>
  );
};
