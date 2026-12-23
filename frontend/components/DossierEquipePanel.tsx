import React from 'react';
import { UserCog } from 'lucide-react';
import { ProspectClient } from '../types';
import { getServerIdentity } from '../serverSync';
import { getStoredTeamList } from '../utils/userSession';

interface Props {
  client: ProspectClient;
  onSave: (updated: ProspectClient) => void;
}

export const teamLabel = (id?: string) => {
  if (!id) return '—';
  const m = getStoredTeamList().find((t) => t.id === id);
  return m ? `${m.prenom} ${m.nom}` : id;
};

/**
 * Équipe du dossier : collaborateur fixe et suppléant. Seul un administrateur les attribue (le serveur refuse
 * toute autre modification) ; un collaborateur ne voit que les dossiers où il est fixe ou suppléant.
 */
export const DossierEquipePanel: React.FC<Props> = ({ client, onSave }) => {
  const admin = getServerIdentity()?.role === 'admin';
  const team = getStoredTeamList();
  const assign = (field: 'collabFixe' | 'collabSuppleant', id: string) => {
    if (field === 'collabSuppleant' && id && id === client.collabFixe) return alert('Le suppléant doit être différent du collaborateur fixe.');
    if (field === 'collabFixe' && id && id === client.collabSuppleant) return alert('Le collaborateur fixe doit être différent du suppléant.');
    onSave({
      ...client,
      [field]: id || undefined,
      historique: [
        ...(client.historique || []),
        { at: new Date().toLocaleString('fr-FR'), msg: `${field === 'collabFixe' ? 'Collaborateur fixe' : 'Suppléant'} : ${id ? teamLabel(id) : 'aucun'}` },
      ],
    });
  };
  const select = (field: 'collabFixe' | 'collabSuppleant') =>
    admin ? (
      <select value={client[field] || ''} onChange={(e) => assign(field, e.target.value)} className="p-1.5 border border-slate-300 rounded bg-white font-semibold">
        <option value="">— Non attribué —</option>
        {team.map((t) => (
          <option key={t.id} value={t.id}>
            {t.prenom} {t.nom}
          </option>
        ))}
      </select>
    ) : (
      <span className="font-semibold text-slate-900">{teamLabel(client[field])}</span>
    );
  return (
    <div className="flex flex-wrap items-center gap-x-5 gap-y-2 text-xs bg-white border border-slate-200 rounded-xl px-4 py-2.5">
      <span className="font-bold text-slate-900 uppercase tracking-wide flex items-center gap-1.5">
        <UserCog className="w-4 h-4 text-blue-600" /> Équipe du dossier
      </span>
      <label className="flex items-center gap-2">
        <span className="text-slate-500">Collaborateur fixe</span>
        {select('collabFixe')}
      </label>
      <label className="flex items-center gap-2">
        <span className="text-slate-500">Suppléant</span>
        {select('collabSuppleant')}
      </label>
      {!admin && <span className="text-[10px] text-slate-400">Attribution réservée à l’administrateur.</span>}
    </div>
  );
};
