import React, { useEffect, useMemo, useState } from 'react';
import { AlertTriangle, Check, Loader2, Plus, RotateCcw, Search, Trash2, X } from 'lucide-react';
import { ProspectClient } from '../types';
import { apiJson, getEspace, getServerIdentity } from '../serverSync';
import { nomDe } from '../utils/me';
import {
  Personne,
  TICKET_COLONNES,
  TICKET_TYPES,
  Ticket,
  TicketStatut,
  commentTicket,
  createTicket,
  expertParDefaut,
  fetchPersonnes,
  deleteTicket,
  patchTicket,
  relanceTicket,
  useTickets,
} from '../utils/ticketsApi';
import { deciderTemps } from '../utils/tempsApi';
import { ContactBar } from './ContactBar';

const COULEURS: Record<TicketStatut, { bg: string; title: string; card: string }> = {
  a_faire: { bg: 'bg-amber-50', title: 'text-amber-800', card: 'border-l-amber-400' },
  en_cours: { bg: 'bg-blue-50', title: 'text-blue-800', card: 'border-l-blue-500' },
  fait: { bg: 'bg-emerald-50', title: 'text-emerald-800', card: 'border-l-emerald-500' },
  archive: { bg: 'bg-slate-100', title: 'text-slate-600', card: 'border-l-slate-400' },
  corbeille: { bg: 'bg-rose-50', title: 'text-rose-800', card: 'border-l-rose-400' },
};

const fr = (iso?: string) => (iso ? new Date(iso).toLocaleDateString('fr-FR') : '');

/**
 * Tickets internes (remplacent les e-mails entre collègues) : tableau en 4 colonnes, sans glisser-déposer —
 * un bouton par action. Chacun voit les tickets qui lui sont attribués et ceux qu'il a créés.
 */
export const TicketsView: React.FC<{ prospects: ProspectClient[];initialId?:string }> = ({ prospects,initialId }) => {
  const me = getServerIdentity()?.profileId || '';
  const isAdmin = getServerIdentity()?.role === 'admin';
  const { tickets, error } = useTickets();
  const [personnes, setPersonnes] = useState<Personne[]>([]);
  const [vue, setVue] = useState<'moi' | 'crees' | 'tous'>('moi');
  const [search, setSearch] = useState('');
  // Filtres : collaborateur (attribué ou créateur), client, période de création
  const [fCollab, setFCollab] = useState('');
  const [fClient, setFClient] = useState('');
  const [fDu, setFDu] = useState('');
  const [fAu, setFAu] = useState('');
  const [open, setOpen] = useState<string | null>(initialId||null);
  const [creating, setCreating] = useState(false);
  const [over, setOver] = useState<TicketStatut | null>(null);
  const [overPers, setOverPers] = useState<string | null>(null);
  const [dropErr, setDropErr] = useState<string | null>(null);
  const [corbeille, setCorbeille] = useState(false);
  const versCorbeille = (id: string) => patchTicket(id, { statut: 'corbeille' }).catch((er) => setDropErr(er.message));
  useEffect(() => {
    fetchPersonnes().then(setPersonnes).catch(() => setPersonnes([]));
  }, []);

  const n = (v: string) => v.normalize('NFD').replace(/[̀-ͯ]/g, '').toLowerCase();
  const visibles = tickets
    .filter((t) => (vue === 'moi' ? t.assigneA === me : vue === 'crees' ? t.creePar === me : true))
    .filter((t) => !search.trim() || n(`${t.numero} ${t.titre} ${t.dossierNom || ''} ${t.description}`).includes(n(search.trim())))
    .filter((t) => !fCollab || t.assigneA === fCollab || t.creePar === fCollab)
    .filter((t) => !fClient || String(t.dossierId) === fClient)
    .filter((t) => (!fDu || t.creeLe.slice(0, 10) >= fDu) && (!fAu || t.creeLe.slice(0, 10) <= fAu))
    .sort((a, b) => Number(b.priorite === 'urgente') - Number(a.priorite === 'urgente') || b.majLe.localeCompare(a.majLe));
  const ticket = tickets.find((t) => t.id === open);

  return (
    <div className="p-6 space-y-4 text-xs">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <h2 className="text-lg font-bold text-slate-900">Tickets internes</h2>
        <div className="flex flex-wrap items-center gap-2">
          <div className="flex rounded-lg border border-slate-300 overflow-hidden">
            {(
              [
                ['moi', 'Pour moi'],
                ['crees', 'Créés par moi'],
                ...(isAdmin ? [['tous', 'Tous']] : []),
              ] as [typeof vue, string][]
            ).map(([k, l]) => (
              <button key={k} onClick={() => setVue(k)} className={`px-3 py-1.5 font-semibold ${vue === k ? 'bg-[#152a4a] text-white' : 'bg-white'}`}>
                {l}
              </button>
            ))}
          </div>
          <div className="relative">
            <Search className="w-3.5 h-3.5 text-slate-400 absolute left-2 top-1/2 -translate-y-1/2" />
            <input value={search} onChange={(e) => setSearch(e.target.value)} placeholder="Rechercher…" className="pl-7 pr-2 py-1.5 border border-slate-300 rounded-lg w-48" />
          </div>
          <button onClick={() => setCreating(true)} className="px-3 py-1.5 bg-blue-600 text-white rounded-lg font-bold flex items-center gap-1">
            <Plus className="w-3.5 h-3.5" /> Nouveau ticket
          </button>
        </div>
      </div>
      {(error || dropErr) && <p className="p-2 rounded bg-rose-50 text-rose-800">{error || dropErr}</p>}
      <div className="flex flex-wrap items-center gap-2 p-2 rounded-lg bg-white border border-slate-200">
        <span className="font-semibold">Filtres :</span>
        <select value={fCollab} onChange={(e) => setFCollab(e.target.value)} className="p-1.5 border border-slate-300 rounded">
          <option value="">Tous les collaborateurs</option>
          {personnes.map((p) => (
            <option key={p.profileId} value={p.profileId}>
              {nomDe(p.profileId)}
            </option>
          ))}
        </select>
        <select value={fClient} onChange={(e) => setFClient(e.target.value)} className="p-1.5 border border-slate-300 rounded max-w-[220px]">
          <option value="">Tous les clients</option>
          {[...new Map(tickets.filter((t) => t.dossierId).map((t) => [String(t.dossierId), t.dossierNom || String(t.dossierId)])).entries()]
            .sort((a, b) => a[1].localeCompare(b[1]))
            .map(([id, nom]) => (
              <option key={id} value={id}>
                {nom}
              </option>
            ))}
        </select>
        <label>
          du <input type="date" value={fDu} onChange={(e) => setFDu(e.target.value)} className="p-1 border border-slate-300 rounded" />
        </label>
        <label>
          au <input type="date" value={fAu} onChange={(e) => setFAu(e.target.value)} className="p-1 border border-slate-300 rounded" />
        </label>
        {(fCollab || fClient || fDu || fAu) && (
          <button onClick={() => (setFCollab(''), setFClient(''), setFDu(''), setFAu(''))} className="px-2 py-1 border border-slate-300 rounded">
            Effacer
          </button>
        )}
        <span className="ml-auto text-slate-500">Glissez un ticket d’une colonne à l’autre, ou ouvrez-le.</span>
      </div>

      {/* Attribution par glisser : déposer un ticket sur un collègue le lui attribue */}
      <div className="flex flex-wrap items-center gap-1.5">
        <span className="font-semibold text-slate-600">Attribuer en glissant sur :</span>
        {personnes.map((p) => (
          <div
            key={p.profileId}
            onDragOver={(e) => {
              e.preventDefault();
              setOverPers(p.profileId);
            }}
            onDragLeave={() => setOverPers(null)}
            onDrop={(e) => {
              e.preventDefault();
              setOverPers(null);
              const id = e.dataTransfer.getData('text/plain');
              const t = tickets.find((x) => x.id === id);
              if (!t || t.assigneA === p.profileId) return;
              patchTicket(id, { assigneA: p.profileId }).catch((er) => setDropErr(er.message));
            }}
            className={`px-3 py-1.5 rounded-full border-2 font-semibold ${overPers === p.profileId ? 'border-blue-600 bg-blue-100 text-blue-900' : 'border-dashed border-slate-300 bg-white text-slate-700'}`}
          >
            {nomDe(p.profileId)}
          </div>
        ))}
        <div
          onDragOver={(e) => {
            e.preventDefault();
            setOverPers('corbeille');
          }}
          onDragLeave={() => setOverPers(null)}
          onDrop={(e) => {
            e.preventDefault();
            setOverPers(null);
            versCorbeille(e.dataTransfer.getData('text/plain'));
          }}
          onClick={() => setCorbeille(!corbeille)}
          role="button"
          className={`ml-auto px-3 py-1.5 rounded-full border-2 font-semibold flex items-center gap-1 cursor-pointer ${overPers === 'corbeille' || corbeille ? 'border-rose-600 bg-rose-100 text-rose-900' : 'border-dashed border-rose-300 bg-white text-rose-700'}`}
          title="Glissez un ticket ici pour le mettre à la corbeille ; cliquez pour l’ouvrir"
        >
          <Trash2 className="w-3.5 h-3.5" /> Corbeille ({visibles.filter((t) => t.statut === 'corbeille').length})
        </div>
      </div>

      {corbeille && (
        <div className="p-2 rounded-xl bg-rose-50 border border-rose-200 space-y-1">
          <div className="font-bold text-rose-800">Corbeille — tickets retirés du tableau (restaurables)</div>
          {visibles.filter((t) => t.statut === 'corbeille').length === 0 && <div className="text-slate-500">Corbeille vide.</div>}
          {visibles
            .filter((t) => t.statut === 'corbeille')
            .map((t) => (
              <div key={t.id} className="flex items-center gap-2 bg-white rounded px-2 py-1">
                <span className="text-slate-400 font-mono">#{t.numero}</span>
                <span className="font-semibold">{t.titre}</span>
                {t.dossierNom && <span className="text-slate-500">{t.dossierNom}</span>}
                <button onClick={() => patchTicket(t.id, { statut: 'a_faire' }).catch((er) => setDropErr(er.message))} className="ml-auto px-2 py-0.5 border border-slate-300 rounded flex items-center gap-1">
                  <RotateCcw className="w-3 h-3" /> Restaurer
                </button>
                {(isAdmin || t.creePar === me) && (
                  <button
                    onClick={() => window.confirm(`Supprimer définitivement le ticket #${t.numero} ?`) && deleteTicket(t.id).catch((er) => setDropErr(er.message))}
                    className="px-2 py-0.5 border border-rose-300 text-rose-700 rounded"
                  >
                    Supprimer définitivement
                  </button>
                )}
              </div>
            ))}
        </div>
      )}

      <div className="grid grid-cols-1 md:grid-cols-4 gap-3">
        {TICKET_COLONNES.map((col) => {
          const list = visibles.filter((t) => t.statut === col.id);
          const c = COULEURS[col.id];
          return (
            <div
              key={col.id}
              onDragOver={(e) => {
                e.preventDefault();
                setOver(col.id);
              }}
              onDragLeave={() => setOver(null)}
              onDrop={(e) => {
                e.preventDefault();
                setOver(null);
                const id = e.dataTransfer.getData('text/plain');
                const t = tickets.find((x) => x.id === id);
                if (!t || t.statut === col.id) return;
                if (t.type === 'validation_temps' && col.id === 'fait') return setDropErr('Validez ou refusez les temps depuis le ticket.');
                patchTicket(id, { statut: col.id }).catch((er) => setDropErr(er.message));
              }}
              className={`${c.bg} rounded-xl p-2 space-y-2 min-h-[300px] border-2 ${over === col.id ? 'border-blue-500' : 'border-transparent'}`}
            >
              <div className={`font-bold px-1 ${c.title}`}>
                {col.label} ({list.length})
              </div>
              {list.map((t) => (
                <div
                  key={t.id}
                  role="button"
                  tabIndex={0}
                  draggable
                  onDragStart={(e) => e.dataTransfer.setData('text/plain', t.id)}
                  onClick={() => setOpen(t.id)}
                  className={`w-full text-left bg-white rounded-lg p-2 border-l-4 ${t.priorite === 'urgente' ? 'border-l-red-600' : c.card} border-y border-r border-slate-200 hover:shadow-md space-y-1 cursor-grab`}
                >
                  <div className="flex items-center gap-1 flex-wrap">
                    <span className="text-slate-400 font-mono">#{t.numero}</span>
                    {t.priorite === 'urgente' && <span className="px-1.5 rounded bg-red-600 text-white font-bold">URGENT</span>}
                    {t.relances.length > 0 && <span className="px-1.5 rounded bg-amber-100 text-amber-800 font-bold">Relancé ×{t.relances.length}</span>}
                    <span className="px-1.5 rounded bg-slate-100 text-slate-600">{TICKET_TYPES[t.type]}</span>
                  </div>
                  <div className="font-semibold text-slate-900">{t.titre}</div>
                  {t.dossierNom && <div className="text-slate-500">{t.dossierNom}</div>}
                  {(() => {
                    const d = prospects.find((p) => p.id === t.dossierId);
                    return d ? <ContactBar client={d} /> : null;
                  })()}
                  <div className="text-[10px] text-slate-400">
                    {nomDe(t.creePar)} → {nomDe(t.assigneA)} · {fr(t.majLe)}
                    {t.echeance ? ` · échéance ${fr(t.echeance)}` : ''}
                  </div>
                </div>
              ))}
            </div>
          );
        })}
      </div>

      {ticket && <TicketDetail ticket={ticket} personnes={personnes} dossier={prospects.find((p) => p.id === ticket.dossierId)} onClose={() => setOpen(null)} />}
      {creating && <NewTicketModal personnes={personnes} prospects={prospects} onClose={() => setCreating(false)} />}
    </div>
  );
};

const TicketDetail: React.FC<{ ticket: Ticket; personnes: Personne[]; dossier?: ProspectClient; onClose: () => void }> = ({ ticket: t, personnes, dossier, onClose }) => {
  const [partage, setPartage] = useState<string[]>([]);
  const [comment, setComment] = useState('');
  const [busy, setBusy] = useState(false);
  const [msg, setMsg] = useState<string | null>(null);
  const run = async (fn: () => Promise<unknown>, ok?: string) => {
    setBusy(true);
    setMsg(null);
    try {
      await fn();
      if (ok) setMsg(ok);
    } catch (e: any) {
      setMsg(`✗ ${e.message}`);
    } finally {
      setBusy(false);
    }
  };
  const move = (statut: TicketStatut) => run(() => patchTicket(t.id, { statut }));
  const decide = (decision: 'valider' | 'refuser') => {
    const motif = decision === 'refuser' ? window.prompt('Motif du refus :') : '';
    if (decision === 'refuser' && !motif) return;
    run(async () => {
      const d = await deciderTemps(t.id, decision, motif || undefined);
      setMsg(
        decision === 'refuser'
          ? '✓ Temps refusés ; le collaborateur a reçu un ticket.'
          : `✓ Temps validés. Facturation : ${d.facturation.map((f) => `${f.ok ? '✓' : '✗'} ${f.dossier} — ${f.detail}`).join(' | ') || '—'}`,
      );
    });
  };

  return (
    <div className="fixed inset-0 z-50 bg-black/50 flex items-center justify-center p-4">
      <div className="bg-white rounded-2xl p-5 w-full max-w-2xl max-h-[90vh] overflow-auto space-y-3 text-xs">
        <div className="flex items-start justify-between gap-2">
          <div>
            <div className="text-slate-400 font-mono">
              #{t.numero} · {TICKET_TYPES[t.type]} · créé le {fr(t.creeLe)} par {nomDe(t.creePar)}
            </div>
            <div className="text-base font-bold">{t.titre}</div>
            {t.dossierNom && <div className="text-slate-600">Dossier : {t.dossierNom}</div>}
            {dossier && <ContactBar client={dossier} className="mt-1" />}
          </div>
          <div className="flex items-center gap-1">
            {(getServerIdentity()?.role === 'admin' || t.creePar === getServerIdentity()?.profileId) && (
              <button
                onClick={() => window.confirm(`Supprimer définitivement le ticket #${t.numero} ?`) && run(async () => {
                    await deleteTicket(t.id);
                    onClose();
                  })}
                className="px-2 py-1 rounded border border-rose-300 text-rose-700 font-bold flex items-center gap-1"
              >
                <Trash2 className="w-3.5 h-3.5" /> Supprimer
              </button>
            )}
            <button onClick={onClose} aria-label="Fermer">
              <X className="w-4 h-4" />
            </button>
          </div>
        </div>
        {t.description && <pre className="whitespace-pre-wrap font-sans bg-slate-50 p-2 rounded">{t.description}</pre>}

        <div className="flex flex-wrap items-center gap-2">
          <label>
            Attribué à{' '}
            <select value={t.assigneA} onChange={(e) => run(() => patchTicket(t.id, { assigneA: e.target.value }))} className="p-1 border border-slate-300 rounded">
              {personnes.map((p) => (
                <option key={p.profileId} value={p.profileId}>
                  {nomDe(p.profileId)}
                </option>
              ))}
            </select>
          </label>
          <label className="flex items-center gap-1">
            <input type="checkbox" checked={t.priorite === 'urgente'} onChange={(e) => run(() => patchTicket(t.id, { priorite: e.target.checked ? 'urgente' : 'normale' }))} /> Urgent
          </label>
          <label>
            Échéance <input type="date" value={t.echeance || ''} onChange={(e) => run(() => patchTicket(t.id, { echeance: e.target.value }))} className="p-1 border border-slate-300 rounded" />
          </label>
        </div>

        {t.type === 'validation_temps' && t.statut !== 'fait' && t.statut !== 'archive' ? (
          <div className="flex gap-2">
            <button disabled={busy} onClick={() => decide('valider')} className="px-3 py-1.5 bg-emerald-600 text-white rounded-lg font-bold flex items-center gap-1">
              <Check className="w-3.5 h-3.5" /> Valider et facturer
            </button>
            <button disabled={busy} onClick={() => decide('refuser')} className="px-3 py-1.5 border border-rose-300 text-rose-700 rounded-lg font-bold">
              Refuser
            </button>
          </div>
        ) : (
          <div className="flex flex-wrap gap-2">
            {TICKET_COLONNES.filter((c) => c.id !== t.statut).map((c) => (
              <button key={c.id} disabled={busy} onClick={() => move(c.id)} className="px-3 py-1.5 border border-slate-300 rounded-lg font-semibold">
                → {c.label}
              </button>
            ))}
            {t.statut !== 'corbeille' && (
              <button disabled={busy} onClick={() => run(async () => (await patchTicket(t.id, { statut: 'corbeille' }), onClose()))} className="px-3 py-1.5 border border-rose-300 text-rose-700 rounded-lg font-semibold flex items-center gap-1">
                <Trash2 className="w-3.5 h-3.5" /> Corbeille
              </button>
            )}
            <button
              disabled={busy}
              onClick={() => {
                const note = window.prompt('Relance (message facultatif) :');
                if (note !== null) run(() => relanceTicket(t.id, note, true), '✓ Ticket relancé et passé en urgent.');
              }}
              className="px-3 py-1.5 bg-amber-500 text-white rounded-lg font-bold flex items-center gap-1"
            >
              <AlertTriangle className="w-3.5 h-3.5" /> Relancer
            </button>
            {getEspace().passerelle &&
              getEspace().autres.map((e) => (
                <button
                  key={e.structure}
                  disabled={busy}
                  onClick={() =>
                    window.confirm(`Transmettre ce ticket à ${e.nom} ? (une copie y est créée pour le collaborateur du dossier)`) &&
                    run(async () => {
                      const r = await apiJson('/api/passerelle/ticket', {
                        method: 'POST',
                        body: JSON.stringify({
                          cible: e.structure,
                          clientId: t.dossierId,
                          titre: t.titre,
                          urgent: t.priorite === 'urgente',
                          description: [t.description, ...(t.commentaires || []).map((c) => `— ${nomDe(c.par)} : ${c.texte}`)].filter(Boolean).join('\n'),
                        }),
                      });
                      if (!r.ok) throw new Error(r.detail);
                      setMsg(`✓ ${r.detail}`);
                    })
                  }
                  className="px-3 py-1.5 border border-indigo-300 text-indigo-800 rounded-lg font-semibold"
                >
                  → {e.nom}
                </button>
              ))}
          </div>
        )}
        {busy && <Loader2 className="w-4 h-4 animate-spin" />}
        {msg && <p className={`p-2 rounded ${msg.startsWith('✗') ? 'bg-rose-50 text-rose-800' : 'bg-emerald-50 text-emerald-900'}`}>{msg}</p>}

        <div className="p-2 rounded bg-slate-50 space-y-1">
          <div className="font-semibold">Transmettre aussi à (une copie du ticket par personne) :</div>
          <PersonnesCoches personnes={personnes.filter((p) => p.profileId !== t.assigneA)} value={partage} onChange={setPartage} />
          <button
            disabled={busy || !partage.length}
            onClick={() =>
              run(
                () =>
                  Promise.all(partage.map((a) => createTicket({ titre: t.titre, description: t.description, type: t.type === 'validation_temps' ? 'demande' : t.type, priorite: t.priorite, dossierId: t.dossierId, echeance: t.echeance, assigneA: a }))).then(() => setPartage([])),
                `✓ Transmis à ${partage.map(nomDe).join(', ')}.`,
              )
            }
            className="px-3 py-1 bg-[#152a4a] text-white rounded font-bold disabled:opacity-50"
          >
            Transmettre
          </button>
        </div>

        <div className="space-y-1">
          <div className="font-bold">Suivi</div>
          {[...t.relances.map((r) => ({ at: r.at, par: r.par, texte: `Relance${r.note ? ` : ${r.note}` : ''}` })), ...t.commentaires]
            .sort((a, b) => a.at.localeCompare(b.at))
            .map((c, i) => (
              <div key={i} className="p-1.5 rounded bg-slate-50">
                <span className="text-slate-400">
                  {new Date(c.at).toLocaleString('fr-FR')} · {nomDe(c.par)} :
                </span>{' '}
                {c.texte}
              </div>
            ))}
          <div className="flex gap-2">
            <input value={comment} onChange={(e) => setComment(e.target.value)} placeholder="Ajouter un commentaire…" className="flex-1 p-1.5 border border-slate-300 rounded" />
            <button
              disabled={busy || !comment.trim()}
              onClick={() => run(() => commentTicket(t.id, comment.trim()).then(() => setComment('')))}
              className="px-3 py-1.5 bg-[#152a4a] text-white rounded font-bold disabled:opacity-50"
            >
              Envoyer
            </button>
          </div>
        </div>
      </div>
    </div>
  );
};

export const NewTicketModal: React.FC<{
  personnes: Personne[];
  prospects: ProspectClient[];
  initial?: Partial<Ticket>;
  onClose: () => void;
  onCreated?: (t: Ticket) => void;
}> = ({ personnes, prospects, initial = {}, onClose, onCreated }) => {
  const [f, setF] = useState<Partial<Ticket>>({ type: 'demande', priorite: 'normale', ...initial });
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState<string | null>(null);
  const [dests, setDests] = useState<string[]>(initial.assigneA ? [initial.assigneA] : []);
  const dest = dests.length ? dests : [expertParDefaut(personnes)].filter(Boolean);
  const dossiers = useMemo(() => [...prospects].sort((a, b) => (a.raisonSociale || '').localeCompare(b.raisonSociale || '')), [prospects]);
  const save = async () => {
    setBusy(true);
    setErr(null);
    try {
      for (const a of dest) onCreated?.(await createTicket({ ...f, assigneA: a }));
      onClose();
    } catch (e: any) {
      setErr(e.message);
    } finally {
      setBusy(false);
    }
  };
  const input = 'w-full p-1.5 border border-slate-300 rounded';
  return (
    <div className="fixed inset-0 z-50 bg-black/50 flex items-center justify-center p-4">
      <div className="bg-white rounded-2xl p-5 w-full max-w-lg space-y-2 text-xs">
        <div className="font-bold text-sm">Nouveau ticket</div>
        <label className="block">
          Titre
          <input value={f.titre || ''} onChange={(e) => setF({ ...f, titre: e.target.value })} className={input} />
        </label>
        <div className="grid grid-cols-2 gap-2">
          <div className="col-span-2">
            Pour (un ticket par personne cochée)
            <PersonnesCoches personnes={personnes} value={dest} onChange={setDests} />
          </div>
          <label>
            Dossier
            <select value={f.dossierId ?? ''} onChange={(e) => setF({ ...f, dossierId: e.target.value ? Number(e.target.value) : undefined })} className={input}>
              <option value="">—</option>
              {dossiers.map((p) => (
                <option key={p.id} value={p.id}>
                  {[p.forme, p.raisonSociale].filter(Boolean).join(' ') || p.repNom}
                </option>
              ))}
            </select>
          </label>
          <label>
            Échéance
            <input type="date" value={f.echeance || ''} onChange={(e) => setF({ ...f, echeance: e.target.value })} className={input} />
          </label>
          <label className="flex items-center gap-1 pt-4">
            <input type="checkbox" checked={f.priorite === 'urgente'} onChange={(e) => setF({ ...f, priorite: e.target.checked ? 'urgente' : 'normale' })} /> Urgent
          </label>
        </div>
        <label className="block">
          Description
          <textarea rows={6} value={f.description || ''} onChange={(e) => setF({ ...f, description: e.target.value })} className={input} />
        </label>
        {err && <p className="p-2 rounded bg-rose-50 text-rose-800">{err}</p>}
        <div className="flex justify-end gap-2">
          <button onClick={onClose} className="px-3 py-1.5 border border-slate-300 rounded-lg">
            Annuler
          </button>
          <button onClick={save} disabled={busy || !f.titre?.trim() || !dest.length} className="px-3 py-1.5 bg-blue-600 text-white rounded-lg font-bold disabled:opacity-50">
            Créer
          </button>
        </div>
      </div>
    </div>
  );
};

/** Liste déroulante de l'équipe avec cases à cocher (+ « Toute l'équipe »). */
const PersonnesCoches: React.FC<{ personnes: Personne[]; value: string[]; onChange: (v: string[]) => void }> = ({ personnes, value, onChange }) => {
  const [open, setOpen] = useState(false);
  const all = personnes.length > 0 && personnes.every((p) => value.includes(p.profileId));
  const label = !value.length ? 'Choisir…' : all ? 'Toute l’équipe' : value.map(nomDe).join(', ');
  return (
    <div className="relative">
      <button type="button" onClick={() => setOpen((o) => !o)} className="w-full p-1.5 border border-slate-300 rounded bg-white text-left flex justify-between gap-2">
        <span className="truncate">{label}</span>
        <span>▾</span>
      </button>
      {open && (
        <div className="absolute z-10 mt-1 w-full bg-white border border-slate-300 rounded shadow-lg p-1.5 space-y-1 max-h-64 overflow-auto">
          <label className="flex items-center gap-1.5 font-semibold border-b border-slate-100 pb-1">
            <input type="checkbox" checked={all} onChange={(e) => onChange(e.target.checked ? personnes.map((p) => p.profileId) : [])} />
            Toute l’équipe
          </label>
          {personnes.map((p) => (
            <label key={p.profileId} className="flex items-center gap-1.5">
              <input type="checkbox" checked={value.includes(p.profileId)} onChange={(e) => onChange(e.target.checked ? [...value, p.profileId] : value.filter((x) => x !== p.profileId))} />
              {nomDe(p.profileId)}
              {p.compte === false && <span className="text-slate-400">(sans compte : verra le ticket à sa 1re connexion)</span>}
            </label>
          ))}
          <button type="button" onClick={() => setOpen(false)} className="w-full mt-1 py-1 bg-[#152a4a] text-white rounded font-bold">
            OK
          </button>
        </div>
      )}
    </div>
  );
};
