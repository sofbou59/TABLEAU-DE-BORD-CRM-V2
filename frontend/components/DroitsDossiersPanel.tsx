import React, { useMemo, useState } from 'react';
import { Search, ShieldCheck } from 'lucide-react';
import { ProspectClient } from '../types';
import { UserProfile } from '../utils/userSession';

interface Props {
  prospects: ProspectClient[];
  team: UserProfile[];
  onUpdate: (p: ProspectClient) => void;
}

/**
 * Utilisateurs & droits — vue par dossier : qui est collaborateur fixe, qui est suppléant, et donc qui y a accès
 * (en plus des experts-comptables et chefs de mission, qui voient tous les dossiers). Attribution réservée aux administrateurs.
 */
export const DroitsDossiersPanel: React.FC<Props> = ({ prospects, team, onUpdate }) => {
  const [q, setQ] = useState('');
  const [filtre, setFiltre] = useState<'tous' | 'non_attribues' | string>('tous');
  const name = (id?: string) => {
    const t = team.find((x) => x.id === id);
    return t ? `${t.prenom} ${t.nom}` : id || '—';
  };
  const list = useMemo(
    () =>
      prospects
        .filter((p) => !p.brouillon && !p.isTestClient)
        .filter((p) => (filtre === 'tous' ? true : filtre === 'non_attribues' ? !p.collabFixe : p.collabFixe === filtre || p.collabSuppleant === filtre))
        .filter((p) => `${p.numClient ?? ''} ${p.raisonSociale} ${p.repNom}`.toLowerCase().includes(q.toLowerCase()))
        .sort((a, b) => (a.raisonSociale || a.repNom || '').localeCompare(b.raisonSociale || b.repNom || '')),
    [prospects, q, filtre],
  );
  const assign = (p: ProspectClient, field: 'collabFixe' | 'collabSuppleant', id: string) => {
    const other = field === 'collabFixe' ? p.collabSuppleant : p.collabFixe;
    if (id && id === other) return alert('Le collaborateur fixe et le suppléant doivent être différents.');
    onUpdate({
      ...p,
      [field]: id || undefined,
      historique: [...(p.historique || []), { at: new Date().toLocaleString('fr-FR'), msg: `${field === 'collabFixe' ? 'Collaborateur fixe' : 'Suppléant'} : ${id ? name(id) : 'aucun'}` }],
    });
  };
  const select = (p: ProspectClient, field: 'collabFixe' | 'collabSuppleant') => (
    <select value={p[field] || ''} onChange={(e) => assign(p, field, e.target.value)} className="p-1 border border-slate-200 rounded bg-white">
      <option value="">— Non attribué —</option>
      {team.map((t) => (
        <option key={t.id} value={t.id}>
          {t.prenom} {t.nom}
        </option>
      ))}
    </select>
  );
  const nonAttribues = prospects.filter((p) => !p.brouillon && !p.isTestClient && p.statut === 'ACTIF' && !p.collabFixe).length;

  return (
    <div className="bg-white border border-slate-200 rounded-2xl p-6 shadow-2xs space-y-4 text-xs">
      <div>
        <h3 className="text-base font-bold text-slate-900 flex items-center gap-2">
          <ShieldCheck className="w-5 h-5 text-blue-600" /> Utilisateurs & droits — vue par dossier
        </h3>
        <p className="text-slate-500 text-[11px] mt-0.5">
          Un collaborateur ne voit que les dossiers où il est fixe ou suppléant (plus les prospects pas encore attribués). Experts-comptables et
          chefs de mission voient tous les dossiers. Le serveur applique ces règles : un dossier non attribué n’est jamais envoyé à son navigateur.
        </p>
      </div>
      {nonAttribues > 0 && (
        <p className="p-2.5 rounded-lg bg-amber-50 border border-amber-200 text-amber-900">
          {nonAttribues} client(s) actif(s) sans collaborateur fixe : seuls les experts-comptables et chefs de mission y ont accès.
        </p>
      )}
      <div className="flex flex-wrap gap-2">
        <div className="relative">
          <Search className="w-3.5 h-3.5 absolute left-2 top-2 text-slate-400" />
          <input value={q} onChange={(e) => setQ(e.target.value)} placeholder="Rechercher un dossier" className="pl-7 p-1.5 border border-slate-300 rounded-lg" />
        </div>
        <select value={filtre} onChange={(e) => setFiltre(e.target.value)} className="p-1.5 border border-slate-300 rounded-lg bg-white">
          <option value="tous">Tous les dossiers</option>
          <option value="non_attribues">Sans collaborateur fixe</option>
          {team.map((t) => (
            <option key={t.id} value={t.id}>
              Dossiers de {t.prenom} {t.nom}
            </option>
          ))}
        </select>
        <span className="self-center text-slate-500">{list.length} dossier(s)</span>
      </div>
      <div className="overflow-auto max-h-[60vh] border border-slate-200 rounded-xl">
        <table className="w-full text-left">
          <thead className="text-[10px] uppercase text-slate-500 bg-slate-50 sticky top-0">
            <tr>
              <th className="p-2">Dossier</th>
              <th className="p-2">Statut</th>
              <th className="p-2">Collaborateur fixe</th>
              <th className="p-2">Suppléant</th>
              <th className="p-2">Accès</th>
            </tr>
          </thead>
          <tbody>
            {list.map((p) => (
              <tr key={p.id} className="border-t border-slate-100">
                <td className="p-2 font-semibold text-slate-900">
                  {p.numClient ? `${p.numClient} - ` : ''}
                  {[p.forme, p.raisonSociale].filter(Boolean).join(' ') || p.repNom}
                </td>
                <td className="p-2">{p.statut}</td>
                <td className="p-2">{select(p, 'collabFixe')}</td>
                <td className="p-2">{select(p, 'collabSuppleant')}</td>
                <td className="p-2 text-slate-600">
                  Experts et chefs de mission
                  {p.collabFixe ? `, ${name(p.collabFixe)}` : ''}
                  {p.collabSuppleant ? `, ${name(p.collabSuppleant)}` : ''}
                  {!p.collabFixe && !p.collabSuppleant && p.statut !== 'ACTIF' ? ', tous les collaborateurs (prospect non attribué)' : ''}
                </td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
    </div>
  );
};
