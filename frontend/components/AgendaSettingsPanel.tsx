import React, { useEffect, useState } from 'react';
import { Plus, Trash2 } from 'lucide-react';
import { apiJson } from '../serverSync';
import { getStoredTeamList } from '../utils/userSession';

interface Cal {
  id: string;
  nom: string;
  couleur: string;
  profileId: string;
  email: string;
  urlFin: string;
}

/** Paramètres › Agendas partagés : calendriers Outlook publiés (salariés, salle de réception…), liens chiffrés sur le serveur. */
export const AgendaSettingsPanel: React.FC = () => {
  const team = getStoredTeamList();
  const [list, setList] = useState<Cal[]>([]);
  const [f, setF] = useState({ nom: '', url: '', couleur: '#2563eb', profileId: '', email: '' });
  const [msg, setMsg] = useState<string | null>(null);
  const load = () => apiJson('/api/agenda/reglages').then(setList).catch((e) => setMsg(`✗ ${e.message}`));
  useEffect(() => {
    load();
  }, []);
  const ajouter = async () => {
    setMsg(null);
    try {
      await apiJson('/api/agenda/reglages', { method: 'POST', body: JSON.stringify(f) });
      setF({ nom: '', url: '', couleur: '#2563eb', profileId: '', email: '' });
      setMsg('✓ Calendrier ajouté. Vérifiez-le dans le menu Agenda.');
      load();
    } catch (e: any) {
      setMsg(`✗ ${e.message}`);
    }
  };
  return (
    <div className="p-5 bg-white border border-slate-200 rounded-2xl space-y-3 text-xs">
      <div className="font-bold text-sm">Agendas partagés (menu « Agenda »)</div>
      <p className="text-slate-600">
        Dans Outlook (outlook.fr / outlook.com) : ⚙ Paramètres › Calendrier › Calendriers partagés › <strong>Publier un calendrier</strong> › choisir le
        calendrier et « Peut afficher tous les détails » › Publier › copier le lien <strong>ICS</strong> et le coller ici. Faites-le pour chaque salarié et pour
        les ressources (salle de réception…). Le lien est chiffré sur le serveur et n’est jamais montré aux collaborateurs.
      </p>
      <p className="text-slate-600">
        Chaque salarié peut aussi relier lui-même son agenda (menu Agenda › « Mon agenda »), par exemple quand il aura sa propre adresse. L’<strong>adresse
        de la boîte</strong> permet d’ajouter ou supprimer des rendez-vous dans cet agenda depuis l’outil (droit de modification sur l’agenda partagé,
        Microsoft 365) et d’inviter la personne.
      </p>
      <div className="grid grid-cols-1 md:grid-cols-6 gap-2 items-end">
        <label className="md:col-span-1">
          <span className="font-semibold block">Nom</span>
          <input value={f.nom} onChange={(e) => setF({ ...f, nom: e.target.value })} placeholder="Ex. Salle de réception" className="w-full p-1.5 border border-slate-300 rounded" />
        </label>
        <label className="md:col-span-1">
          <span className="font-semibold block">Adresse de la boîte</span>
          <input value={f.email} onChange={(e) => setF({ ...f, email: e.target.value })} placeholder="salle@… / prenom@…" className="w-full p-1.5 border border-slate-300 rounded" />
        </label>
        <label className="md:col-span-2">
          <span className="font-semibold block">Lien ICS publié</span>
          <input value={f.url} onChange={(e) => setF({ ...f, url: e.target.value })} placeholder="https://outlook.live.com/owa/calendar/…/calendar.ics" className="w-full p-1.5 border border-slate-300 rounded font-mono" />
        </label>
        <label>
          <span className="font-semibold block">Salarié</span>
          <select value={f.profileId} onChange={(e) => setF({ ...f, profileId: e.target.value })} className="w-full p-1.5 border border-slate-300 rounded">
            <option value="">Ressource partagée</option>
            {team.map((u) => (
              <option key={u.id} value={u.id}>
                {u.prenom} {u.nom}
              </option>
            ))}
          </select>
        </label>
        <div className="flex items-center gap-2">
          <input type="color" value={f.couleur} onChange={(e) => setF({ ...f, couleur: e.target.value })} aria-label="Couleur" className="h-8 w-10" />
          <button onClick={ajouter} disabled={!f.nom || !f.url} className="px-3 py-1.5 bg-blue-600 text-white rounded font-bold flex items-center gap-1 disabled:opacity-50">
            <Plus className="w-3.5 h-3.5" /> Ajouter
          </button>
        </div>
      </div>
      {msg && <p className={`p-2 rounded ${msg.startsWith('✓') ? 'bg-emerald-50 text-emerald-900' : 'bg-rose-50 text-rose-800'}`}>{msg}</p>}
      <table className="w-full">
        <tbody>
          {list.map((c) => (
            <tr key={c.id} className="border-t border-slate-100">
              <td className="p-1">
                <span className="inline-block w-3 h-3 rounded-sm align-middle mr-1" style={{ background: c.couleur }} />
                <strong>{c.nom}</strong>
              </td>
              <td className="p-1 text-slate-500">{c.profileId ? team.find((u) => u.id === c.profileId)?.prenom || c.profileId : 'Ressource partagée'}</td>
              <td className="p-1 text-slate-600">{c.email}</td>
              <td className="p-1 font-mono text-slate-400">…{c.urlFin}</td>
              <td className="p-1 text-right">
                <button
                  onClick={() => window.confirm(`Retirer le calendrier « ${c.nom} » ?`) && apiJson(`/api/agenda/reglages/${c.id}`, { method: 'DELETE' }).then(load)}
                  aria-label="Retirer"
                >
                  <Trash2 className="w-3.5 h-3.5 text-rose-600" />
                </button>
              </td>
            </tr>
          ))}
          {!list.length && (
            <tr>
              <td className="p-1 text-slate-500">Aucun calendrier relié.</td>
            </tr>
          )}
        </tbody>
      </table>
    </div>
  );
};
