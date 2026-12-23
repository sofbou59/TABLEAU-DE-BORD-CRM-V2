import React, { useEffect, useState } from 'react';
import { apiJson as call } from '../serverSync';
import { UserProfile } from '../utils/userSession';
import { POSTE_LABELS, Poste } from './AccountsPanel';

interface Account {
  login: string;
  profileId: string;
  role: 'admin' | 'user';
  poste: Poste;
  disabled: boolean;
  hasPassword: boolean;
}

const EVENT = 'q3:comptes';

/** Comptes de connexion (administrateurs), relus après chaque modification. */
export function useComptes() {
  const [comptes, setComptes] = useState<Account[]>([]);
  useEffect(() => {
    const load = () => call('/api/admin/users').then(setComptes).catch(() => setComptes([]));
    load();
    window.addEventListener(EVENT, load);
    return () => window.removeEventListener(EVENT, load);
  }, []);
  return comptes;
}

/**
 * Accès au site directement sur la fiche du collaborateur : création du compte (lien d'activation à transmettre),
 * poste (quels dossiers il voit), droit administrateur, désactivation. Le détail reste dans « Comptes d'accès & droits ».
 */
export const CompteAccesMini: React.FC<{ collab: UserProfile; comptes: Account[] }> = ({ collab, comptes }) => {
  const compte = comptes.find((a) => a.profileId === collab.id);
  const [poste, setPoste] = useState<Poste>(collab.role === 'expert_admin' ? 'expert' : 'collaborateur');
  const [admin, setAdmin] = useState(collab.role === 'expert_admin');
  const [lien, setLien] = useState<string | null>(null);
  const [msg, setMsg] = useState<string | null>(null);
  const run = async (fn: () => Promise<void>) => {
    setMsg(null);
    try {
      await fn();
      window.dispatchEvent(new CustomEvent(EVENT));
    } catch (e: any) {
      setMsg(e.message);
    }
  };
  const patch = (body: object) => run(async () => void (await call(`/api/admin/users/${encodeURIComponent(compte!.login)}`, { method: 'PATCH', body: JSON.stringify(body) })));

  return (
    <div className="p-2.5 rounded-lg bg-slate-50 border border-slate-200 space-y-1.5 text-[11px]">
      <div className="font-bold text-slate-700">Accès au site</div>
      {!compte ? (
        <>
          <div className="flex flex-wrap items-center gap-1.5">
            <select value={poste} onChange={(e) => setPoste(e.target.value as Poste)} className="p-1 border border-slate-300 rounded">
              {Object.entries(POSTE_LABELS).map(([k, l]) => (
                <option key={k} value={k}>
                  {l}
                </option>
              ))}
            </select>
            <label className="flex items-center gap-1">
              <input type="checkbox" checked={admin} onChange={(e) => setAdmin(e.target.checked)} /> Admin
            </label>
          </div>
          <button
            disabled={!collab.email}
            onClick={() =>
              run(async () => {
                const d = await call('/api/admin/users', { method: 'POST', body: JSON.stringify({ login: collab.email, profileId: collab.id, role: admin ? 'admin' : 'user', poste }) });
                setLien(`${window.location.origin}/reset?token=${d.token}`);
              })
            }
            className="px-2 py-1 bg-blue-600 text-white rounded font-bold disabled:opacity-50"
            title={collab.email ? `Identifiant : ${collab.email}` : 'Renseignez d’abord l’e-mail'}
          >
            Créer l’accès ({collab.email || 'e-mail manquant'})
          </button>
        </>
      ) : (
        <div className="flex flex-wrap items-center gap-1.5">
          <span className={`px-1.5 rounded font-bold ${compte.disabled ? 'bg-rose-100 text-rose-700' : compte.hasPassword ? 'bg-emerald-100 text-emerald-800' : 'bg-amber-100 text-amber-800'}`}>
            {compte.disabled ? 'Désactivé' : compte.hasPassword ? 'Actif' : 'Lien d’activation non utilisé'}
          </span>
          <select value={compte.poste} onChange={(e) => patch({ poste: e.target.value })} className="p-1 border border-slate-300 rounded">
            {Object.entries(POSTE_LABELS).map(([k, l]) => (
              <option key={k} value={k}>
                {l}
              </option>
            ))}
          </select>
          <label className="flex items-center gap-1">
            <input type="checkbox" checked={compte.role === 'admin'} onChange={(e) => patch({ role: e.target.checked ? 'admin' : 'user' })} /> Admin
          </label>
          <button
            onClick={() =>
              run(async () => {
                const d = await call(`/api/admin/users/${encodeURIComponent(compte.login)}/reset-link`, { method: 'POST' });
                setLien(`${window.location.origin}/reset?token=${d.token}`);
              })
            }
            className="px-2 py-0.5 border border-slate-300 rounded"
          >
            Lien mot de passe
          </button>
          <button onClick={() => window.confirm(compte.disabled ? 'Réactiver ce compte ?' : 'Désactiver ce compte ?') && patch({ disabled: !compte.disabled })} className="px-2 py-0.5 border border-slate-300 rounded">
            {compte.disabled ? 'Réactiver' : 'Désactiver'}
          </button>
        </div>
      )}
      {lien && (
        <div className="space-y-1">
          <code className="block break-all bg-white p-1 rounded border">{lien}</code>
          <button onClick={() => navigator.clipboard.writeText(lien)} className="px-2 py-0.5 bg-[#152a4a] text-white rounded font-bold">
            Copier le lien à transmettre
          </button>
        </div>
      )}
      {msg && <p className="text-rose-700">{msg}</p>}
    </div>
  );
};
