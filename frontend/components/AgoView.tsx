import React, { useState } from 'react';
import { Gavel, Search } from 'lucide-react';
import { ProspectClient } from '../types';
import { UserProfile } from '../utils/userSession';
import { agoEtat, dernierExerciceClos, formeNonConcernee, frDate } from '../utils/depotsComptes';
import { AgoWizard } from './AgoWizard';
import { ContactBar } from './ContactBar';

interface Props {
  prospects: ProspectClient[];
  currentUser: UserProfile;
  onUpdateProspect: (p: ProspectClient) => void;
}

/** Menu « Assemblées générales » : AGO à préparer, signatures et dépôts INPI de tous les clients actifs. */
export const AgoView: React.FC<Props> = ({ prospects, currentUser, onUpdateProspect }) => {
  const [q, setQ] = useState('');
  const [filtre, setFiltre] = useState<'tous' | 'a_faire' | 'retard'>('a_faire');
  const [ouvert, setOuvert] = useState<number | null>(null);
  const auteur = `${currentUser.prenom} ${currentUser.nom}`.trim();
  const lignes = prospects
    .filter((p) => p.statut === 'ACTIF' && !p.isTestClient && !formeNonConcernee(p.forme))
    .map((p) => {
      const ex = dernierExerciceClos(p);
      const etat = agoEtat(p, ex);
      const dos = ex ? p.agoDossiers?.[ex] : undefined;
      return { p, ex, etat, dos };
    })
    .filter(({ etat, dos }) => (filtre === 'tous' ? true : filtre === 'retard' ? etat.etat === 'retard' : etat.etat !== 'tenue' || !dos?.depot))
    .filter(({ p }) => `${p.numClient ?? ''} ${p.raisonSociale} ${p.repNom}`.toLowerCase().includes(q.toLowerCase()))
    .sort((a, b) => (a.ex || '').localeCompare(b.ex || ''));
  const client = ouvert !== null ? prospects.find((p) => p.id === ouvert) : undefined;
  return (
    <div className="space-y-4 text-xs">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <h1 className="text-xl font-bold text-slate-900 flex items-center gap-2">
          <Gavel className="w-5 h-5 text-blue-600" /> Assemblées générales (approbation des comptes)
        </h1>
        <div className="flex flex-wrap gap-2">
          <div className="relative">
            <Search className="w-3.5 h-3.5 absolute left-2 top-2 text-slate-400" />
            <input value={q} onChange={(e) => setQ(e.target.value)} placeholder="Rechercher" className="pl-7 p-1.5 border border-slate-300 rounded-lg" />
          </div>
          <select value={filtre} onChange={(e) => setFiltre(e.target.value as any)} className="p-1.5 border border-slate-300 rounded-lg bg-white">
            <option value="a_faire">À préparer / à déposer</option>
            <option value="retard">AGO en retard</option>
            <option value="tous">Tous les clients</option>
          </select>
        </div>
      </div>
      <div className="bg-white border border-slate-200 rounded-xl overflow-auto">
        <table className="w-full text-left">
          <thead className="text-[10px] uppercase text-slate-500 bg-slate-50">
            <tr>
              <th className="p-2">Client</th>
              <th className="p-2">Contact</th>
              <th className="p-2">Exercice clos</th>
              <th className="p-2">AGO</th>
              <th className="p-2">PV / signature</th>
              <th className="p-2">Dépôt INPI</th>
              <th className="p-2"></th>
            </tr>
          </thead>
          <tbody>
            {lignes.length === 0 && (
              <tr>
                <td colSpan={7} className="p-4 text-slate-500">
                  Rien à faire pour ce filtre.
                </td>
              </tr>
            )}
            {lignes.map(({ p, ex, etat, dos }) => (
              <tr key={p.id} className="border-t border-slate-100">
                <td className="p-2 font-semibold text-slate-900">
                  {p.numClient ? `${p.numClient} - ` : ''}
                  {[p.forme, p.raisonSociale].filter(Boolean).join(' ')}
                </td>
                <td className="p-2">
                  <ContactBar client={p} />
                </td>
                <td className="p-2">{ex ? frDate(ex) : '—'}</td>
                <td className={`p-2 font-semibold ${etat.etat === 'tenue' ? 'text-emerald-700' : etat.etat === 'retard' ? 'text-red-700' : 'text-slate-600'}`}>{etat.label}</td>
                <td className="p-2">{dos?.signatures?.ago ? `Signature : ${dos.signatures.ago.statut}` : dos?.documents?.ago ? 'PV généré' : dos ? 'En préparation' : '—'}</td>
                <td className="p-2">{dos?.depot ? `✓ ${frDate(dos.depot.deposeLe)}` : '—'}</td>
                <td className="p-2 text-right">
                  <button onClick={() => setOuvert(p.id)} disabled={!ex} className="px-3 py-1.5 bg-blue-600 text-white rounded-lg font-bold disabled:opacity-40" title={ex ? '' : 'Date de clôture absente de la fiche'}>
                    {dos ? 'Reprendre' : 'Préparer l’AGO'}
                  </button>
                </td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
      {client && <AgoWizard client={client} auteur={auteur} onSave={onUpdateProspect} onClose={() => setOuvert(null)} />}
    </div>
  );
};
