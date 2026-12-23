import React, { useMemo, useState } from 'react';
import { AlertTriangle, PhoneCall, Search } from 'lucide-react';
import { ProspectClient } from '../types';
import { ContactBar } from './ContactBar';
import { EchangesPanel } from './EchangesPanel';
import { DossierTicketsPanel } from './DossierTicketsPanel';
import { createTicket, expertParDefaut, fetchPersonnes, useTickets } from '../utils/ticketsApi';
import { useSpeechDictation } from '../hooks/useSpeechDictation';
import { getServerIdentity } from '../serverSync';
import { getStoredTeamList } from '../utils/userSession';

const digits = (v?: string) => (v || '').replace(/\D/g, '').replace(/^33/, '0');
const nomClient = (c: ProspectClient) => [c.forme, c.raisonSociale].filter(Boolean).join(' ') || `${c.repPrenom || ''} ${c.repNom || ''}`.trim();

/** Client reconnu par son numéro de téléphone (dirigeant ou interlocuteurs de la fiche). */
export function clientParTelephone(prospects: ProspectClient[], tel?: string): ProspectClient | undefined {
  const d = digits(tel);
  if (d.length < 9) return undefined;
  return prospects.find(
    (p) => p.statut === 'ACTIF' && [p.repTel, ...((p.organisation as any)?.interlocuteurs || []).map((i: any) => i.tel)].some((t) => digits(t).slice(-9) === d.slice(-9)),
  );
}

/**
 * Appel d'un client (et non d'un prospect) : recherche par téléphone, nom ou n° de dossier, notes d'appel au micro
 * avec synthèse IA, enregistrées dans le registre des échanges du dossier ; urgent / relance = ticket à l'équipe.
 */
export const AppelClientView: React.FC<{ prospects: ProspectClient[]; initialId?: number; onUpdate: (p: ProspectClient) => void; onOpenDossier: (p: ProspectClient) => void }> = ({
  prospects,
  initialId,
  onUpdate,
  onOpenDossier,
}) => {
  const clients = useMemo(() => prospects.filter((p) => p.statut === 'ACTIF'), [prospects]);
  const [q, setQ] = useState('');
  const [id, setId] = useState<number | undefined>(initialId);
  const [msg, setMsg] = useState<string | null>(null);
  const client = clients.find((c) => c.id === id);
  // Notes prises avant d'avoir trouvé le client : reprises dans sa fiche dès qu'il est choisi
  const [brouillon, setBrouillon] = useState('');
  const [notesPourClient, setNotesPourClient] = useState('');
  const dictation = useSpeechDictation((text) => setBrouillon((b) => (b ? `${b.replace(/\s+$/, '')}\n${text}` : text)));
  const { tickets } = useTickets();
  const me = getServerIdentity()?.profileId;
  const mesTickets = tickets.filter((t) => t.assigneA === me && (t.statut === 'a_faire' || t.statut === 'en_cours')).slice(0, 15);
  const n = (v: string) => v.normalize('NFD').replace(/[̀-ͯ]/g, '').toLowerCase();
  const res = q.trim()
    ? clients
        .filter((c) => {
          const d = digits(q);
          return (d.length >= 4 && digits(c.repTel).includes(d)) || n(`${nomClient(c)} ${c.repNom} ${c.numClient || ''} ${c.siren || ''}`).includes(n(q.trim()));
        })
        .slice(0, 12)
    : [];

  const ticket = async (type: 'urgent' | 'relance') => {
    if (!client) return;
    const note = window.prompt(type === 'urgent' ? 'Urgent — que demande le client ?' : 'Relance du client — message :', '');
    if (note === null) return;
    setMsg(null);
    try {
      const personnes = await fetchPersonnes();
      const team = getStoredTeamList();
      const fixe = personnes.find((p) => p.profileId === client.collabFixe)?.profileId;
      const dest = fixe || expertParDefaut(personnes);
      const t = await createTicket({
        type: 'relance_client',
        priorite: 'urgente',
        titre: `${type === 'urgent' ? 'URGENT' : 'Relance'} client : ${nomClient(client)}`,
        description: `${note || '(sans message)'}\n\nTél : ${client.repTel || '—'} · E-mail : ${client.repMail || '—'}`,
        assigneA: dest,
        dossierId: client.id,
      });
      setMsg(`✓ Ticket #${t.numero} créé pour ${team.find((u) => u.id === dest)?.prenom || dest}.`);
    } catch (e: any) {
      setMsg(`✗ ${e.message}`);
    }
  };

  return (
    <div className="p-6 space-y-4 text-xs">
      <div className="bg-white border border-slate-200 rounded-xl p-4 space-y-2">
        <div className="font-bold text-sm flex items-center gap-2">
          <PhoneCall className="w-4 h-4 text-emerald-600" /> Client au téléphone
        </div>
        <div className="relative max-w-md">
          <Search className="w-3.5 h-3.5 text-slate-400 absolute left-2 top-1/2 -translate-y-1/2" />
          <input autoFocus value={q} onChange={(e) => setQ(e.target.value)} placeholder="Téléphone, nom, société ou n° de dossier…" className="w-full pl-7 p-2 border border-slate-300 rounded-lg" />
        </div>
        {res.length > 0 && (
          <div className="divide-y divide-slate-100 border border-slate-200 rounded-lg max-w-2xl">
            {res.map((c) => (
              <button
                key={c.id}
                onClick={() => {
                  setNotesPourClient(brouillon);
                  setBrouillon('');
                  setId(c.id);
                  setQ('');
                }}
                className="w-full text-left p-2 hover:bg-blue-50 flex justify-between"
              >
                <span className="font-semibold">
                  {c.numClient ? `${c.numClient} · ` : ''}
                  {nomClient(c)}
                </span>
                <span className="text-slate-500">{c.repTel}</span>
              </button>
            ))}
          </div>
        )}
        {q.trim() && !res.length && <p className="text-slate-500">Aucun client trouvé (pour un nouveau contact, onglet « Prospects »).</p>}
      </div>

      {!client && (
        <div className="grid grid-cols-1 xl:grid-cols-3 gap-4">
          <div className="xl:col-span-2 bg-white border-2 border-emerald-200 rounded-xl p-4 space-y-2">
            <div className="font-bold text-emerald-800">Échanges — notes de l’appel</div>
            <div className="flex items-center gap-2">
              {dictation.supported &&
                (dictation.active ? (
                  <button onClick={dictation.stop} className="px-2 py-1 bg-rose-600 text-white rounded font-bold">
                    Arrêter le micro
                  </button>
                ) : (
                  <button onClick={dictation.start} className="px-2 py-1 bg-emerald-600 text-white rounded font-bold">
                    Micro
                  </button>
                ))}
              {dictation.interim && <span className="text-slate-400 italic">{dictation.interim}</span>}
            </div>
            <textarea rows={8} value={brouillon} onChange={(e) => setBrouillon(e.target.value)} placeholder="Prenez vos notes dès le début de l’appel…" className="w-full p-2 border border-slate-300 rounded-lg" />
            <p className="text-slate-500">Choisissez le client ci-dessus : les notes passent dans sa fiche, prêtes à être résumées et enregistrées au registre.</p>
          </div>
          <div className="bg-white border-2 border-orange-200 rounded-xl p-4 space-y-2">
            <div className="font-bold text-orange-800">Mes tickets en cours</div>
            {mesTickets.map((t) => (
              <div key={t.id} className="p-2 rounded border border-slate-200">
                <span className="text-slate-400 font-mono">#{t.numero}</span> {t.priorite === 'urgente' && <span className="px-1 rounded bg-red-600 text-white font-bold">URGENT</span>}{' '}
                <span className="font-semibold">{t.titre}</span>
              </div>
            ))}
            {!mesTickets.length && <p className="text-slate-500">Aucun ticket en attente.</p>}
          </div>
        </div>
      )}

      {client && (
        <>
          <div className="bg-white border border-slate-200 rounded-xl p-4 flex flex-wrap items-center gap-3">
            <div>
              <div className="text-base font-bold">
                {nomClient(client)} <span className="text-xs font-mono text-slate-500">{client.numClient ? `N° ${client.numClient}` : ''}</span>
              </div>
              <ContactBar client={client} />
            </div>
            <div className="ml-auto flex gap-2">
              <button onClick={() => setId(undefined)} className="px-3 py-1.5 rounded-xl font-bold border border-slate-300 bg-white hover:bg-slate-50" title="Revenir à la recherche (erreur ou autre dossier)">
                ← Changer de client
              </button>
              <button onClick={() => ticket('urgent')} className="px-3 py-1.5 rounded-xl font-black border-2 border-red-300 text-red-600 bg-white hover:bg-red-50">
                URGENT
              </button>
              <button onClick={() => ticket('relance')} className="px-3 py-1.5 rounded-xl font-bold bg-amber-500 text-white flex items-center gap-1">
                <AlertTriangle className="w-3.5 h-3.5" /> Relance
              </button>
              <button onClick={() => onOpenDossier(client)} className="px-3 py-1.5 rounded-xl font-bold bg-blue-600 text-white">
                Ouvrir le dossier
              </button>
            </div>
          </div>
          {msg && <p className={`p-2 rounded ${msg.startsWith('✓') ? 'bg-emerald-50 text-emerald-900' : 'bg-rose-50 text-rose-800'}`}>{msg}</p>}
          <div className="grid grid-cols-1 xl:grid-cols-3 gap-4">
            <div className="xl:col-span-2 bg-white border-2 border-emerald-200 rounded-xl p-4">
              <div className="font-bold mb-2 text-emerald-800">Échanges — notes de l’appel (registre du dossier)</div>
              <EchangesPanel key={client.id} client={client} onSave={onUpdate} nouvelAppel notesInitiales={notesPourClient} />
            </div>
            <div className="bg-white border-2 border-orange-200 rounded-xl p-4">
              <div className="font-bold mb-2 text-orange-800">Tickets du client</div>
              <DossierTicketsPanel client={client} prospects={[client]} />
            </div>
          </div>
        </>
      )}
    </div>
  );
};
