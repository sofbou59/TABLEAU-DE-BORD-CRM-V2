import React, { useEffect, useState } from 'react';
import { Plus } from 'lucide-react';
import { ProspectClient } from '../types';
import { nomDe } from '../utils/me';
import { Personne, TICKET_COLONNES, TICKET_TYPES, fetchPersonnes, useTickets } from '../utils/ticketsApi';
import { NewTicketModal } from './TicketsView';

/** Tickets internes liés au dossier (ceux que la personne connectée peut voir). */
export const DossierTicketsPanel: React.FC<{ client: ProspectClient; prospects: ProspectClient[] }> = ({ client, prospects }) => {
  const { tickets } = useTickets();
  const [personnes, setPersonnes] = useState<Personne[]>([]);
  const [creating, setCreating] = useState(false);
  useEffect(() => {
    fetchPersonnes().then(setPersonnes).catch(() => undefined);
  }, []);
  const list = tickets.filter((t) => t.dossierId === client.id).sort((a, b) => b.majLe.localeCompare(a.majLe));
  return (
    <div className="space-y-2 text-xs">
      <button onClick={() => setCreating(true)} className="px-3 py-1.5 bg-blue-600 text-white rounded-lg font-bold flex items-center gap-1">
        <Plus className="w-3.5 h-3.5" /> Nouveau ticket sur ce dossier
      </button>
      {list.map((t) => (
        <div key={t.id} className="p-2 rounded-lg border border-slate-200 bg-white flex flex-wrap items-center gap-2">
          <span className="font-mono text-slate-400">#{t.numero}</span>
          {t.priorite === 'urgente' && <span className="px-1.5 rounded bg-red-600 text-white font-bold">URGENT</span>}
          <span className="px-1.5 rounded bg-slate-100">{TICKET_TYPES[t.type]}</span>
          <span className="font-semibold flex-1">{t.titre}</span>
          <span className="text-slate-500">
            {nomDe(t.creePar)} → {nomDe(t.assigneA)}
          </span>
          <span className="px-1.5 rounded bg-blue-50 text-blue-800 font-semibold">{TICKET_COLONNES.find((c) => c.id === t.statut)?.label}</span>
        </div>
      ))}
      {!list.length && <p className="text-slate-500">Aucun ticket sur ce dossier (menu « Tickets » pour tout voir).</p>}
      {creating && <NewTicketModal personnes={personnes} prospects={prospects} initial={{ dossierId: client.id }} onClose={() => setCreating(false)} />}
    </div>
  );
};
