import React, { useState } from 'react';
import { Database, Loader2, Upload } from 'lucide-react';
import { api, flushWrites } from '../serverSync';

interface Ligne {
  ligne: number;
  numClient?: number;
  nom: string;
  siren: string;
  contact: string;
  statut: string;
  etat: 'nouveau' | 'deja_present' | 'invalide';
  motif?: string;
}
interface Analyse {
  token: string;
  feuille: string;
  reconnues: { colonne: string; champ: string }[];
  ignorees: string[];
  lignes: Ligne[];
}

/**
 * Paramètres › 2 : import des anciens dossiers clients depuis le classeur BDD du cabinet (BDD.xlsm ou .xlsx).
 * Le classeur est seulement lu ; aperçu ligne par ligne avant confirmation ; aucun doublon (N° de dossier ou SIREN).
 */
export const ImportBddPanel: React.FC<{ structure?: 'compta' | 'social' }> = ({ structure = 'compta' }) => {
  const [busy, setBusy] = useState(false);
  const [analyse, setAnalyse] = useState<Analyse | null>(null);
  const [msg, setMsg] = useState<string | null>(null);

  const analyser = async (file?: File) => {
    if (!file) return;
    setBusy(true);
    setMsg(null);
    setAnalyse(null);
    try {
      const res = await fetch(`/api/clients/import/analyse?nom=${encodeURIComponent(file.name)}&structure=${structure}`, {
        method: 'POST',
        credentials: 'same-origin',
        headers: { 'X-Q3-Request': '1', 'Content-Type': 'application/octet-stream' },
        body: file,
      });
      const d = await res.json().catch(() => ({}));
      if (!res.ok) return setMsg(`✗ ${d.error || res.status}`);
      setAnalyse(d);
    } finally {
      setBusy(false);
    }
  };

  const confirmer = async () => {
    if (!analyse) return;
    const n = analyse.lignes.filter((l) => l.etat === 'nouveau').length;
    if (!window.confirm(`Importer ${n} dossier(s) client(s) dans le CRM ?`)) return;
    setBusy(true);
    try {
      await flushWrites(); // ne pas écraser une modification en cours d'envoi
      const res = await api('/api/clients/import/confirmer', { method: 'POST', body: JSON.stringify({ token: analyse.token }) });
      const d = await res.json().catch(() => ({}));
      if (!res.ok) return setMsg(`✗ ${d.error || res.status}`);
      setMsg(`✓ ${d.importes} dossier(s) importé(s)${d.relies ? `, ${d.relies} client(s) existant(s) relié(s) à la paie` : ''}${d.ignores ? `, ${d.ignores} ignoré(s) (créés entre-temps)` : ''}. Ils apparaissent dans le Tableau de suivi et le Contrôle documentaire.`);
      setAnalyse(null);
    } finally {
      setBusy(false);
    }
  };

  const nouveaux = analyse?.lignes.filter((l) => l.etat === 'nouveau') || [];
  return (
    <div className="bg-white border border-slate-200 rounded-2xl p-6 shadow-2xs space-y-3 text-xs">
      <h3 className="text-base font-bold text-slate-900 flex items-center gap-2">
        <Database className="w-5 h-5 text-emerald-600" /> Importer les dossiers existants — BDD {structure === 'social' ? 'paie' : 'compta'}
      </h3>
      <p className="text-slate-500">
        Déposez votre classeur BDD (.xlsm ou .xlsx, feuille « BDD »). Il est seulement lu : votre fichier n’est pas modifié et ses macros ne sont
        pas exécutées. Vous voyez d’abord la liste, puis vous confirmez. Un client déjà présent (même N° de dossier ou même SIREN) n’est jamais
        créé en double.
      </p>
      <label className="inline-flex items-center gap-2 px-3 py-2 bg-emerald-600 text-white font-bold rounded-lg cursor-pointer">
        {busy ? <Loader2 className="w-4 h-4 animate-spin" /> : <Upload className="w-4 h-4" />} Choisir le classeur BDD
        <input type="file" accept=".xlsm,.xlsx" className="hidden" disabled={busy} onChange={(e) => { analyser(e.target.files?.[0]); e.target.value = ''; }} />
      </label>
      {msg && <p className={`p-2.5 rounded-lg font-semibold ${msg.startsWith('✓') ? 'bg-emerald-50 text-emerald-900' : 'bg-rose-50 text-rose-800'}`}>{msg}</p>}

      {analyse && (
        <div className="space-y-2">
          <p>
            Feuille « {analyse.feuille} » : <strong>{nouveaux.length} nouveau(x)</strong>, {analyse.lignes.filter((l) => l.etat === 'deja_present').length} déjà présent(s),{' '}
            {analyse.lignes.filter((l) => l.etat === 'invalide').length} doublon(s) dans le classeur.
          </p>
          <details>
            <summary className="cursor-pointer text-slate-600">
              {analyse.reconnues.length} colonne(s) reconnue(s){analyse.ignorees.length ? `, ${analyse.ignorees.length} non utilisée(s)` : ''}
            </summary>
            <p className="mt-1 text-slate-600">Reconnues : {analyse.reconnues.map((r) => r.colonne).join(', ')}</p>
            {analyse.ignorees.length > 0 && <p className="text-slate-400">Non utilisées : {analyse.ignorees.join(', ')}</p>}
          </details>
          <div className="max-h-[50vh] overflow-auto border border-slate-200 rounded-xl">
            <table className="w-full text-left">
              <thead className="text-[10px] uppercase text-slate-500 bg-slate-50 sticky top-0">
                <tr>
                  <th className="p-2">Ligne</th>
                  <th className="p-2">N°</th>
                  <th className="p-2">Client</th>
                  <th className="p-2">SIREN</th>
                  <th className="p-2">Contact</th>
                  <th className="p-2">Statut BDD</th>
                  <th className="p-2">Import</th>
                </tr>
              </thead>
              <tbody>
                {analyse.lignes.map((l) => (
                  <tr key={l.ligne} className={`border-t border-slate-100 ${l.etat !== 'nouveau' ? 'text-slate-400' : ''}`}>
                    <td className="p-2">{l.ligne}</td>
                    <td className="p-2 font-mono">{l.numClient || ''}</td>
                    <td className="p-2 font-semibold">{l.nom}</td>
                    <td className="p-2 font-mono">{l.siren}</td>
                    <td className="p-2">{l.contact}</td>
                    <td className="p-2">{l.statut === 'ACTIF' ? 'Actif' : 'Archivé'}</td>
                    <td className="p-2">
                      {l.etat === 'nouveau' ? '✓ Nouveau' : l.etat === 'deja_present' ? 'Déjà présent' : 'Doublon'}
                      {l.motif && <span className="block text-[10px] text-amber-700">{l.motif}</span>}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
          <div className="flex gap-2">
            <button onClick={confirmer} disabled={busy || !nouveaux.length} className="px-3 py-2 bg-[#152a4a] text-white font-bold rounded-lg disabled:opacity-50">
              Importer {nouveaux.length} dossier(s)
            </button>
            <button onClick={() => setAnalyse(null)} className="px-3 py-2 text-slate-600">
              Annuler
            </button>
          </div>
        </div>
      )}
    </div>
  );
};
