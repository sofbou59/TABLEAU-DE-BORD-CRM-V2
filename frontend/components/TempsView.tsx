import {ImportSocial} from './ImportSocial';
import React, { useEffect, useMemo, useState } from 'react';
import { ProspectClient } from '../types';
import { getServerIdentity } from '../serverSync';
import { nomDe } from '../utils/me';
import { TEMPS_STATUTS, Temps, facturerTemps, fetchTemps } from '../utils/tempsApi';
import { TICKETS_EVENT } from '../utils/ticketsApi';
import { TempsPanel } from './TempsPanel';

const eur = (n: number) => `${n.toFixed(2).replace('.', ',')} €`;
const fr = (d: string) => d.split('-').reverse().join('/');

type Vue = 'miens' | 'a_valider' | 'valide' | 'tous';
const VUES: [Vue, string][] = [
  ['miens', 'Mes temps'],
  ['a_valider', 'À valider'],
  ['valide', 'Validés, à facturer'],
  ['tous', 'Tous'],
];

/**
 * Menu « Temps & facturation » : « Nouveau temps » (ou Maj+T partout dans le site) ouvre la saisie sur un client ;
 * dessous, la liste filtrée en un clic (mes temps, à valider, à facturer, tous).
 */
export const TempsView: React.FC<{ prospects: ProspectClient[]; onUpdateProspect: (p: ProspectClient) => void; nouveau?: { n: number; dossierId?: number } }> = ({
  prospects,
  onUpdateProspect,
  nouveau,
}) => {
  const me = getServerIdentity()?.profileId || '';
  const seesAll = Boolean(getServerIdentity()?.seesAll);
  const clients = useMemo(() => prospects.filter((p) => p.statut === 'ACTIF' || p.isTestClient).sort((a, b) => (a.raisonSociale || '').localeCompare(b.raisonSociale || '')), [prospects]);
  const [saisie, setSaisie] = useState(false);
  const [dossierId, setDossierId] = useState<number | ''>('');
  const [temps, setTemps] = useState<Temps[]>([]);
  const [vue, setVue] = useState<Vue>('miens');
  const [qui, setQui] = useState('');
  const [msg, setMsg] = useState<string | null>(null);
  const load = () => fetchTemps().then(setTemps).catch((e) => setMsg(`✗ ${e.message}`));
  useEffect(() => {
    load();
    window.addEventListener(TICKETS_EVENT, load);
    return () => window.removeEventListener(TICKETS_EVENT, load);
  }, []);
  // Maj+T (ou bouton) : ouvre la saisie, sur le client en cours si on vient d'un dossier
  useEffect(() => {
    if (!nouveau?.n) return;
    setDossierId(nouveau.dossierId ?? '');
    setSaisie(true);
  }, [nouveau?.n]);
  const dossier = clients.find((c) => c.id === dossierId);
  const list = temps
    .filter((t) => (vue === 'miens' ? t.profileId === me : vue === 'tous' ? true : t.statut === vue) && (!qui || t.profileId === qui))
    .sort((a, b) => b.date.localeCompare(a.date));
  const total = list.reduce((s, t) => s + t.quantite * t.prixHT, 0);
  const aFacturer = list.filter((t) => t.statut === 'valide');
  const personnes = [...new Set(temps.map((t) => t.profileId))];
  const fermer = () => {
    setSaisie(false);
    load();
  };

  return (
    <div className="p-6 space-y-4 text-xs"><ImportSocial onDone={load} />
      <div className="flex flex-wrap items-center gap-3">
        <h2 className="text-lg font-bold text-slate-900">Temps & facturation</h2>
        <button onClick={() => setSaisie(true)} className="px-4 py-2 bg-blue-600 hover:bg-blue-700 text-white rounded-xl font-bold text-sm" title="Raccourci : Maj + T">
          + Nouveau temps <span className="ml-1 text-[10px] font-semibold opacity-80">Maj+T</span>
        </button>
      </div>

      {saisie && (
        <div className="fixed inset-0 z-50 bg-black/50 flex items-start justify-center p-4 overflow-auto" onClick={fermer}>
          <div className="bg-white rounded-2xl p-5 w-full max-w-3xl space-y-3 mt-10" onClick={(e) => e.stopPropagation()}>
            <div className="flex items-center justify-between gap-2">
              <span className="text-base font-bold">Nouveau temps</span>
              <button onClick={fermer} className="px-2 py-1 rounded border border-slate-300 font-semibold">
                Fermer
              </button>
            </div>
            <select autoFocus value={dossierId} onChange={(e) => setDossierId(e.target.value ? Number(e.target.value) : '')} className="w-full p-2 border border-slate-300 rounded-lg">
              <option value="">— choisir le client —</option>
              {clients.map((c) => (
                <option key={c.id} value={c.id}>
                  {[c.numClient, [c.forme, c.raisonSociale].filter(Boolean).join(' ') || c.repNom].filter(Boolean).join(' · ')}
                </option>
              ))}
            </select>
            {dossier && <TempsPanel key={dossier.id} client={dossier} onSave={onUpdateProspect} />}
          </div>
        </div>
      )}

      <div className="bg-white border border-slate-200 rounded-xl p-4 space-y-2">
        <div className="flex flex-wrap items-center gap-2">
          {VUES.filter(([v]) => seesAll || v !== 'tous').map(([v, label]) => (
            <button key={v} onClick={() => setVue(v)} className={`px-3 py-1.5 rounded-lg font-bold border ${vue === v ? 'bg-[#152a4a] text-white border-[#152a4a]' : 'bg-white border-slate-300'}`}>
              {label}
            </button>
          ))}
          <select value={qui} onChange={(e) => setQui(e.target.value)} className="p-1.5 border border-slate-300 rounded">
            <option value="">Tout le monde</option>
            {personnes.map((p) => (
              <option key={p} value={p}>
                {nomDe(p)}
              </option>
            ))}
          </select>
          <span className="text-slate-500">
            {list.length} ligne(s) · {eur(total)} HT
          </span>
          {seesAll && aFacturer.length > 0 && (
            <button
              onClick={async () => {
                setMsg(null);
                try {
                  const d = await facturerTemps(aFacturer.map((t) => t.id));
                  setMsg(d.facturation.map((f) => `${f.ok ? '✓' : '✗'} ${f.dossier} — ${f.detail}`).join(' | '));
                  load();
                } catch (e: any) {
                  setMsg(`✗ ${e.message}`);
                }
              }}
              className="ml-auto px-3 py-1.5 bg-emerald-700 text-white rounded-lg font-bold"
            >
              Facturer dans Pennylane les temps validés ({aFacturer.length})
            </button>
          )}
        </div>
        {msg && <p className={`p-2 rounded ${msg.startsWith('✗') ? 'bg-rose-50 text-rose-800' : 'bg-emerald-50 text-emerald-900'}`}>{msg}</p>}
        <table className="w-full text-left">
          <thead className="text-[10px] uppercase text-slate-500 border-b border-slate-200">
            <tr>
              <th className="p-1">Date</th>
              <th className="p-1">Dossier</th>
              <th className="p-1">Qui</th>
              <th className="p-1">Prestation</th>
              <th className="p-1 text-right">Qté</th>
              <th className="p-1 text-right">Montant HT</th>
              <th className="p-1">Statut</th>
            </tr>
          </thead>
          <tbody>
            {list.map((t) => (
              <tr
                key={t.id}
                className="border-b border-slate-100 hover:bg-slate-50 cursor-pointer"
                title="Ouvrir la saisie sur ce client"
                onClick={() => {
                  setDossierId(t.dossierId);
                  setSaisie(true);
                }}
              >
                <td className="p-1">{fr(t.date)}</td>
                <td className="p-1 font-semibold">{t.dossierNom}</td>
                <td className="p-1">{nomDe(t.profileId)}</td>
                <td className="p-1">{t.libelle}</td>
                <td className="p-1 text-right">{t.quantite}</td>
                <td className="p-1 text-right">{eur(t.quantite * t.prixHT)}</td>
                <td className="p-1">
                  <span className={`px-1.5 rounded font-semibold ${TEMPS_STATUTS[t.statut].cls}`}>{TEMPS_STATUTS[t.statut].label}</span>
                  {t.factureErreur && t.statut === 'valide' && <span className="ml-1 text-amber-700">{t.factureErreur}</span>}
                </td>
              </tr>
            ))}
            {!list.length && (
              <tr>
                <td colSpan={7} className="p-2 text-slate-500">
                  Aucun temps.
                </td>
              </tr>
            )}
          </tbody>
        </table>
      </div>
    </div>
  );
};
