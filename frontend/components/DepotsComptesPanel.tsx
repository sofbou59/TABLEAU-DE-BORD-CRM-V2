import { AgoWizard } from './AgoWizard';
import React, { useEffect, useState } from 'react';
import { Landmark, Loader2, RefreshCw } from 'lucide-react';
import { ProspectClient } from '../types';
import { agoEtat, DepotsComptes, dernierExerciceClos, fetchDepots, frDate, setAgo, situationCouleur } from '../utils/depotsComptes';

interface Props {
  client: ProspectClient;
  auteur: string;
  onSave: (updated: ProspectClient) => void;
}

/**
 * Dépôts des comptes annuels (annonces BODACC, mêmes règles que le classeur INPI_COMPTES_ANNUELS du cabinet)
 * et assemblées générales ordinaires d'approbation des comptes, exercice par exercice.
 */
export const DepotsComptesPanel: React.FC<Props> = ({ client, auteur, onSave }) => {
  const [data, setData] = useState<DepotsComptes | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [loading, setLoading] = useState(false);
  const [wizard, setWizard] = useState(false);

  const load = async (refresh = false) => {
    setLoading(true);
    setError(null);
    try {
      setData(await fetchDepots(client.id, refresh));
    } catch (e: any) {
      setError(e.message);
    } finally {
      setLoading(false);
    }
  };
  useEffect(() => {
    setData(null);
    load();
  }, [client.id, client.siren, client.siret, client.forme, client.exercice]);

  // Exercices affichés : ceux connus du BODACC + le dernier exercice clos d'après la fiche
  const dernier = dernierExerciceClos(client);
  const lignes = [...(data?.lignes || [])];
  if (dernier && !lignes.some((l) => Math.abs(Date.parse(l.exercice) - Date.parse(dernier)) <= 31 * 86_400_000)) lignes.push({ exercice: dernier, statut: 'Pas encore dû' });
  lignes.sort((a, b) => b.exercice.localeCompare(a.exercice));
  const recentes = lignes.slice(0, 8);
  const agoDernier = agoEtat(client, dernier);

  const toggleAgo = (exercice: string, tenue: boolean) => {
    let date: string | undefined;
    if (tenue) {
      const v = window.prompt('Date de l’AGO (JJ/MM/AAAA) :', new Date().toLocaleDateString('fr-FR'));
      if (v === null) return;
      const m = v.match(/^(\d{1,2})\/(\d{1,2})\/(\d{4})$/);
      if (!m) return alert('Date invalide (format JJ/MM/AAAA).');
      date = `${m[3]}-${m[2].padStart(2, '0')}-${m[1].padStart(2, '0')}`;
    }
    onSave(setAgo(client, exercice, tenue, auteur, date));
  };

  return (
    <div className="bg-white border border-slate-200 rounded-xl p-5 shadow-2xs space-y-3 text-xs">
      <div className="flex flex-wrap items-center justify-between gap-2 border-b border-slate-200 pb-2">
        <span className="font-bold text-slate-900 uppercase tracking-wide flex items-center gap-1.5">
          <Landmark className="w-4 h-4 text-blue-600" /> Dépôts des comptes (BODACC) & AGO
        </span>
        <div className="flex items-center gap-2">
          {data && <span className={`px-2 py-0.5 rounded-full font-bold ${situationCouleur(data.situation)}`}>{data.situation}</span>}
          <span className={`px-2 py-0.5 rounded-full font-bold ${agoDernier.etat === 'tenue' ? 'bg-emerald-100 text-emerald-800' : agoDernier.etat === 'retard' ? 'bg-red-100 text-red-800' : 'bg-slate-100 text-slate-700'}`}>
            AGO {dernier ? frDate(dernier) : ''} : {agoDernier.label}
          </span>
          <button onClick={() => setWizard(true)} className="px-2.5 py-1 bg-blue-600 text-white rounded-lg font-bold">
            Préparer l’AGO
          </button>
          <button onClick={() => load(true)} disabled={loading} className="px-2.5 py-1 border border-slate-300 rounded-lg font-semibold flex items-center gap-1 disabled:opacity-50">
            {loading ? <Loader2 className="w-3.5 h-3.5 animate-spin" /> : <RefreshCw className="w-3.5 h-3.5" />} Actualiser
          </button>
        </div>
      </div>

      {error && <p className="p-2 rounded-lg bg-amber-50 border border-amber-200 text-amber-900">{error}</p>}
      {data?.situation === 'Erreur de connexion' && (
        <p className="p-2 rounded-lg bg-amber-50 border border-amber-200 text-amber-900">
          Le serveur n’a pas pu joindre le BODACC (accès Internet du serveur ou service momentanément indisponible). Réessayez avec « Actualiser ».
        </p>
      )}
      {data && (
        <>
          {data.annees.length > 0 && (
            <div className="overflow-x-auto">
              <table className="w-full text-center">
                <thead className="text-[10px] uppercase text-slate-500">
                  <tr>{data.annees.map((a) => <th key={a.annee} className="p-1">{a.annee}</th>)}</tr>
                </thead>
                <tbody>
                  <tr>
                    {data.annees.map((a) => (
                      <td
                        key={a.annee}
                        className={`p-1.5 border border-slate-100 font-semibold ${a.cellule.includes('MANQUANT') ? 'bg-red-50 text-red-700' : a.cellule.includes('VÉRIFIER') ? 'bg-amber-50 text-amber-800' : a.cellule ? 'bg-emerald-50 text-emerald-800' : 'text-slate-300'}`}
                      >
                        {a.cellule || '—'}
                      </td>
                    ))}
                  </tr>
                </tbody>
              </table>
            </div>
          )}
          <div className="text-slate-500 flex flex-wrap gap-x-4">
            <span>Clôture : {data.clotureActuelle}</span>
            <span>Contrôle : {data.controle}</span>
            <span>Manquants : {data.nbManquants}</span>
            <span>Vérifié le {new Date(data.verifieLe).toLocaleString('fr-FR')}</span>
            <span className="text-slate-400">{data.diagnostic}</span>
          </div>
        </>
      )}

      <table className="w-full text-left">
        <thead className="text-[10px] uppercase text-slate-500 border-b border-slate-200">
          <tr>
            <th className="p-1.5">Exercice clos le</th>
            <th className="p-1.5">Dépôt des comptes (BODACC)</th>
            <th className="p-1.5">AGO d’approbation</th>
          </tr>
        </thead>
        <tbody>
          {recentes.map((l) => {
            const ago = client.ago?.[l.exercice];
            return (
              <tr key={l.exercice} className="border-b border-slate-100">
                <td className="p-1.5 font-mono">{frDate(l.exercice)}</td>
                <td className={`p-1.5 font-semibold ${l.statut === 'Manquant' ? 'text-red-700' : l.statut.startsWith('Déposé') ? 'text-emerald-700' : 'text-slate-500'}`}>
                  {l.statut}
                  {l.dateDepot ? ` — publié le ${frDate(l.dateDepot)}` : ''}
                </td>
                <td className="p-1.5">
                  <label className="flex items-center gap-1.5">
                    <input type="checkbox" checked={!!ago} onChange={(e) => toggleAgo(l.exercice, e.target.checked)} />
                    {ago ? `Tenue${ago.tenueLe ? ` le ${frDate(ago.tenueLe)}` : ''} (${ago.par})` : 'Non tenue'}
                  </label>
                </td>
              </tr>
            );
          })}
          {recentes.length === 0 && (
            <tr>
              <td colSpan={3} className="p-2 text-slate-500">
                Aucun exercice connu (renseignez la date de clôture et le SIREN).
              </td>
            </tr>
          )}
        </tbody>
      </table>
      <p className="text-[10px] text-slate-400">
        Source : annonces « dépôt des comptes » du BODACC (API publique de la DILA). Un exercice est dit manquant 8 mois après sa clôture
        (mêmes règles que le classeur INPI_COMPTES_ANNUELS). L’AGO doit être tenue dans les 6 mois suivant la clôture.
      </p>
      {wizard && <AgoWizard client={client} auteur={auteur} onSave={onSave} onClose={() => setWizard(false)} />}
    </div>
  );
};
