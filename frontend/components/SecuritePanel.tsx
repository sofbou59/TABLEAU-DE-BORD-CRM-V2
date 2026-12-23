import React, { useEffect, useState } from 'react';
import { Loader2, RefreshCw, ShieldAlert } from 'lucide-react';
import { api } from '../serverSync';

interface AuditEntry {
  at: string;
  login: string;
  action: string;
  dossier?: number | string;
  detail?: string;
  ip?: string;
}

const ACTIONS: { id: string; label: string }[] = [
  { id: '', label: 'Toutes les actions' },
  { id: 'connexion', label: 'Connexions (réussies / échouées)' },
  { id: 'deconnexion', label: 'Déconnexions' },
  { id: 'session', label: 'Sessions expirées (inactivité)' },
  { id: 'rib', label: 'RIB (affichage, modification)' },
  { id: 'droits', label: 'Droits et comptes' },
  { id: 'acces.refuse', label: 'Accès refusés' },
  { id: 'document', label: 'Documents générés' },
  { id: 'mail', label: 'E-mails' },
  { id: 'export', label: 'Exports' },
  { id: 'dossier', label: 'Dossiers (suppression, entrée en base)' },
  { id: 'parametres', label: 'Paramètres' },
];

const LABELS: Record<string, string> = {
  connexion: 'Connexion',
  'connexion.echec': 'Échec de connexion',
  'connexion.echec_2fa': 'Code 2FA refusé',
  deconnexion: 'Déconnexion',
  'session.expiree_inactivite': 'Déconnexion pour inactivité',
  'rib.affichage': 'Affichage du RIB',
  'rib.modification': 'Modification du RIB',
  'rib.chiffrement': 'Chiffrement des RIB existants',
  'droits.attribution': 'Attribution du dossier',
  'droits.modification': 'Modification de droits',
  'droits.creation_compte': 'Création de compte',
  'droits.suppression_compte': 'Suppression de compte',
  'droits.reinit_2fa': 'Réinitialisation 2FA',
  'acces.refuse': 'Accès refusé',
  'document.generation': 'Document généré',
  'document.apercu': 'Aperçu de document',
  'mail.envoi': 'E-mail envoyé',
  'mail.preparation': 'E-mail préparé (messagerie)',
  'mail.relance_cloture_preparee': 'Relances avant clôture préparées',
  'export.excel': 'Export Excel',
  'dossier.suppression': 'Suppression de dossier',
  'dossier.entree_base': 'Entrée en base',
  'parametres.securite': 'Paramètres de sécurité',
  'parametres.ia': 'Paramètres IA',
};

/** Paramètres › Sécurité : déconnexion après inactivité et journal d'audit (lecture seule). */
export const SecuritePanel: React.FC = () => {
  const [idle, setIdle] = useState<number | ''>('');
  const [idleMsg, setIdleMsg] = useState<string | null>(null);
  const [entries, setEntries] = useState<AuditEntry[] | null>(null);
  const [action, setAction] = useState('');
  const [login, setLogin] = useState('');
  const [q, setQ] = useState('');
  const [du, setDu] = useState('');
  const [au, setAu] = useState('');
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    api('/api/admin/security')
      .then((r) => r.json())
      .then((d) => setIdle(d.idleMinutes))
      .catch(() => undefined);
  }, []);

  const load = async () => {
    setEntries(null);
    setError(null);
    try {
      const qs = new URLSearchParams({ limit: '500', ...(action ? { action } : {}), ...(login.trim() ? { login: login.trim().toLowerCase() } : {}), ...(q.trim() ? { q: q.trim() } : {}), ...(du ? { du } : {}), ...(au ? { au } : {}) });
      const r = await api(`/api/admin/audit?${qs}`);
      const d = await r.json();
      if (!r.ok) throw new Error(d.error || `Erreur ${r.status}`);
      setEntries(d);
    } catch (e: any) {
      setError(e.message);
      setEntries([]);
    }
  };
  useEffect(() => {
    load();
  }, [action, du, au]);

  const saveIdle = async () => {
    const r = await api('/api/admin/security', { method: 'PUT', body: JSON.stringify({ idleMinutes: idle }) });
    const d = await r.json().catch(() => ({}));
    setIdleMsg(r.ok ? `✓ Déconnexion après ${d.idleMinutes} minutes sans activité.` : `Échec : ${d.error || r.status}`);
  };

  return (
    <div className="space-y-6 text-xs">
      <div className="bg-white border border-slate-200 rounded-2xl p-6 shadow-2xs space-y-3">
        <h3 className="text-base font-bold text-slate-900 flex items-center gap-2">
          <ShieldAlert className="w-5 h-5 text-rose-600" /> Sécurité des sessions
        </h3>
        <div className="flex flex-wrap items-end gap-2">
          <label className="space-y-1">
            <span className="font-semibold block">Déconnexion automatique après (minutes sans activité)</span>
            <input type="number" min={5} max={480} value={idle} onChange={(e) => setIdle(e.target.value ? Number(e.target.value) : '')} className="w-32 p-1.5 border border-slate-300 rounded" />
          </label>
          <button onClick={saveIdle} className="px-3 py-2 bg-blue-600 text-white font-bold rounded-lg">
            Enregistrer
          </button>
        </div>
        {idleMsg && <p className="font-semibold">{idleMsg}</p>}
        <p className="text-slate-500">
          Comptes nominatifs uniquement (pas d’inscription libre), double authentification par code à 6 chiffres. La synchronisation automatique
          en arrière-plan ne compte pas comme une activité.
        </p>
      </div>

      <div className="bg-white border border-slate-200 rounded-2xl p-6 shadow-2xs space-y-3">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <h3 className="text-base font-bold text-slate-900">Journal d’audit</h3>
          <div className="flex flex-wrap gap-2">
            <select value={action} onChange={(e) => setAction(e.target.value)} className="p-1.5 border border-slate-300 rounded-lg bg-white">
              {ACTIONS.map((a) => (
                <option key={a.id} value={a.id}>
                  {a.label}
                </option>
              ))}
            </select>
            <input value={q} onChange={(e) => setQ(e.target.value)} onKeyDown={(e) => e.key === 'Enter' && load()} placeholder="Rechercher (dossier, détail…)" className="p-1.5 border border-slate-300 rounded-lg" />
            <input value={login} onChange={(e) => setLogin(e.target.value)} onKeyDown={(e) => e.key === 'Enter' && load()} placeholder="Utilisateur (e-mail)" className="p-1.5 border border-slate-300 rounded-lg" />
            <label className="flex items-center gap-1">
              du <input type="date" value={du} onChange={(e) => setDu(e.target.value)} className="p-1 border border-slate-300 rounded-lg" />
            </label>
            <label className="flex items-center gap-1">
              au <input type="date" value={au} onChange={(e) => setAu(e.target.value)} className="p-1 border border-slate-300 rounded-lg" />
            </label>
            <button onClick={load} className="px-2.5 py-1.5 border border-slate-300 rounded-lg font-semibold flex items-center gap-1">
              <RefreshCw className="w-3.5 h-3.5" /> Actualiser
            </button>
          </div>
        </div>
        <p className="text-slate-500">Journal en écriture seule : aucune entrée ne peut être modifiée ni effacée depuis le site.</p>
        {error && <p className="text-rose-700">{error}</p>}
        {entries === null ? (
          <p className="text-slate-500 flex items-center gap-2">
            <Loader2 className="w-4 h-4 animate-spin" /> Chargement…
          </p>
        ) : (
          <div className="overflow-auto max-h-[60vh] border border-slate-200 rounded-xl">
            <table className="w-full text-left">
              <thead className="text-[10px] uppercase text-slate-500 bg-slate-50 sticky top-0">
                <tr>
                  <th className="p-2">Date</th>
                  <th className="p-2">Utilisateur</th>
                  <th className="p-2">Action</th>
                  <th className="p-2">Dossier</th>
                  <th className="p-2">Détail</th>
                  <th className="p-2">IP</th>
                </tr>
              </thead>
              <tbody>
                {entries.length === 0 && (
                  <tr>
                    <td colSpan={6} className="p-3 text-slate-500">
                      Aucune entrée.
                    </td>
                  </tr>
                )}
                {entries.map((e, i) => (
                  <tr key={i} className={`border-t border-slate-100 ${/echec|refuse/.test(e.action) ? 'bg-rose-50' : ''}`}>
                    <td className="p-2 whitespace-nowrap">{new Date(e.at).toLocaleString('fr-FR')}</td>
                    <td className="p-2">{e.login}</td>
                    <td className="p-2 font-semibold">{LABELS[e.action] || e.action}</td>
                    <td className="p-2">{e.dossier ?? ''}</td>
                    <td className="p-2 break-all">{e.detail}</td>
                    <td className="p-2 text-slate-400">{e.ip}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </div>
    </div>
  );
};
