import React, { useEffect, useState } from 'react';
import { CalendarClock, Loader2, Send, X } from 'lucide-react';
import { ProspectClient } from '../types';
import { getServerIdentity, REMOTE_UPDATE_EVENT } from '../serverSync';
import { getRelanceClotureSettings } from '../utils/cabinetSettingsStorage';
import { renderEmailTemplate } from '../utils/emailVariables';
import { sendCabinetEmail } from '../utils/outlookMail';
import { UserProfile } from '../utils/userSession';
import { relancePieces } from './RelanceCloturePanel';
import { teamLabel } from './DossierEquipePanel';

export interface MailQueueItem {
  id: string;
  type: 'relance_cloture';
  clientId: number;
  cloture: string;
  createdAt: string;
  statut: 'a_envoyer' | 'envoye' | 'ignore';
  collabFixe?: string;
  envoyeAt?: string;
  envoyePar?: string;
}

const QUEUE_KEY = 'q3_mail_queue';
export const readMailQueue = (): MailQueueItem[] => {
  try {
    return JSON.parse(localStorage.getItem(QUEUE_KEY) || '[]');
  } catch {
    return [];
  }
};
export const MAIL_QUEUE_EVENT = 'q3:mail-queue';
const writeQueue = (list: MailQueueItem[]) => {
  localStorage.setItem(QUEUE_KEY, JSON.stringify(list));
  window.dispatchEvent(new CustomEvent(MAIL_QUEUE_EVENT));
};

/** Relances à valider par la personne connectée : celles de ses dossiers (fixe), ou toutes pour qui voit tous les dossiers. */
export function myPendingMails(list: MailQueueItem[], prospects: ProspectClient[]) {
  const me = getServerIdentity();
  return list.filter((m) => {
    if (m.statut !== 'a_envoyer') return false;
    const p = prospects.find((x) => x.id === m.clientId);
    if (!p) return false;
    const fixe = p.collabFixe || m.collabFixe;
    return fixe ? fixe === me?.profileId || Boolean(me?.seesAll) : Boolean(me?.seesAll);
  });
}

interface Props {
  prospects: ProspectClient[];
  currentUser: UserProfile;
  onUpdateProspect: (p: ProspectClient) => void;
}

/** File « E-mails à envoyer » : relances avant clôture préparées par le serveur, envoyées en un clic après relecture. */
export const MailQueuePanel: React.FC<Props> = ({ prospects, currentUser, onUpdateProspect }) => {
  const [queue, setQueue] = useState<MailQueueItem[]>(readMailQueue);
  const [open, setOpen] = useState<{ item: MailQueueItem; to: string; subject: string; body: string } | null>(null);
  const [sending, setSending] = useState(false);
  const [showAll, setShowAll] = useState(false);
  useEffect(() => {
    const reload = () => setQueue(readMailQueue());
    window.addEventListener(REMOTE_UPDATE_EVENT, reload);
    return () => window.removeEventListener(REMOTE_UPDATE_EVENT, reload);
  }, []);

  const me = getServerIdentity();
  const pending = myPendingMails(queue, prospects);
  const mine = pending.filter((m) => (prospects.find((p) => p.id === m.clientId)?.collabFixe || m.collabFixe) === me?.profileId);
  const visible = showAll ? pending : mine.length || !me?.seesAll ? mine : pending;
  const history = queue.filter((m) => m.statut !== 'a_envoyer').sort((a, b) => (b.envoyeAt || b.createdAt).localeCompare(a.envoyeAt || a.createdAt)).slice(0, 30);
  const ctxBase = { collaborateur: `${currentUser.prenom} ${currentUser.nom}`.trim() };

  const prepare = (item: MailQueueItem) => {
    const p = prospects.find((x) => x.id === item.clientId);
    if (!p) return;
    const cfg = getRelanceClotureSettings();
    const listePieces = relancePieces(cfg)
      .map((x) => `- ${x.label}`)
      .join('\n');
    const ctx = { ...ctxBase, cloture: item.cloture, listePieces };
    setOpen({ item, to: p.repMail || '', subject: renderEmailTemplate(cfg.objet, p, ctx), body: renderEmailTemplate(cfg.corps, p, ctx) });
  };

  const mark = (id: string, statut: MailQueueItem['statut']) => {
    const list = readMailQueue();
    const cur = list.find((m) => m.id === id);
    if (!cur || cur.statut === 'envoye') return false; // jamais deux fois pour la même clôture
    writeQueue(list.map((m) => (m.id === id ? { ...m, statut, envoyeAt: new Date().toISOString(), envoyePar: ctxBase.collaborateur } : m)));
    setQueue(readMailQueue());
    return true;
  };

  const send = async () => {
    if (!open) return;
    if (!open.to.trim()) return alert('Aucune adresse e-mail pour ce client : complétez la fiche du dirigeant.');
    const current = readMailQueue().find((m) => m.id === open.item.id);
    if (current?.statut !== 'a_envoyer') {
      setOpen(null);
      return alert('Cette relance a déjà été traitée par un collègue.');
    }
    setSending(true);
    try {
      const result = await sendCabinetEmail({
        recipient: open.to,
        subject: open.subject,
        body: open.body,
        senderName: ctxBase.collaborateur,
        senderTitle: currentUser.titre || currentUser.roleLabel,
        senderEmail: currentUser.email,
        senderPhone: currentUser.tel,
      });
      // Messagerie ouverte (pas d'envoi direct) : l'envoi n'est pas vérifiable, on le fait confirmer
      if (result === 'opened' && !window.confirm('Avez-vous bien envoyé l’e-mail depuis votre messagerie ?')) return;
      mark(open.item.id, 'envoye');
      const p = prospects.find((x) => x.id === open.item.clientId);
      if (p)
        onUpdateProspect({
          ...p,
          historique: [...(p.historique || []), { at: new Date().toLocaleString('fr-FR'), msg: `Relance avant clôture du ${new Date(`${open.item.cloture}T12:00:00`).toLocaleDateString('fr-FR')} ${result === 'sent' ? 'envoyée' : 'envoyée depuis la messagerie'} à ${open.to} par ${ctxBase.collaborateur}` }],
        });
      setOpen(null);
    } catch (e: any) {
      alert(`L’e-mail n’a pas été envoyé : ${e.message}`);
    } finally {
      setSending(false);
    }
  };

  const nom = (id: number) => {
    const p = prospects.find((x) => x.id === id);
    return p ? `${p.numClient ? `${p.numClient} - ` : ''}${[p.forme, p.raisonSociale].filter(Boolean).join(' ') || p.repNom}` : `Dossier ${id}`;
  };

  return (
    <div className="space-y-5 text-xs">
      <div className="bg-white border border-slate-200 rounded-2xl p-6 shadow-2xs space-y-3">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <h2 className="text-base font-bold text-slate-900 flex items-center gap-2">
            <CalendarClock className="w-5 h-5 text-blue-600" /> E-mails à envoyer ({visible.length})
          </h2>
          {me?.seesAll && (
            <label className="flex items-center gap-1.5">
              <input type="checkbox" checked={showAll} onChange={(e) => setShowAll(e.target.checked)} /> Voir les relances de tous les collaborateurs ({pending.length})
            </label>
          )}
        </div>
        <p className="text-slate-500">
          Relances avant clôture préparées automatiquement. Relisez, modifiez si besoin, puis envoyez : rien ne part sans votre clic, et une
          relance ne peut être envoyée qu’une fois par clôture.
        </p>
        {visible.length === 0 ? (
          <p className="p-3 rounded-lg bg-slate-50 text-slate-600">Aucun e-mail en attente.</p>
        ) : (
          <div className="divide-y divide-slate-100 border border-slate-200 rounded-xl">
            {visible.map((m) => (
              <div key={m.id} className="p-2.5 flex flex-wrap items-center justify-between gap-2">
                <div>
                  <div className="font-semibold text-slate-900">{nom(m.clientId)}</div>
                  <div className="text-slate-500">
                    Clôture au {new Date(`${m.cloture}T12:00:00`).toLocaleDateString('fr-FR')} · collaborateur fixe :{' '}
                    {teamLabel(prospects.find((p) => p.id === m.clientId)?.collabFixe || m.collabFixe)}
                  </div>
                </div>
                <div className="flex gap-2">
                  <button onClick={() => prepare(m)} className="px-3 py-1.5 bg-blue-600 text-white font-bold rounded-lg flex items-center gap-1">
                    <Send className="w-3.5 h-3.5" /> Relire et envoyer
                  </button>
                  <button onClick={() => window.confirm('Ne pas envoyer cette relance ?') && mark(m.id, 'ignore')} className="px-3 py-1.5 border border-slate-300 rounded-lg font-semibold">
                    Ignorer
                  </button>
                </div>
              </div>
            ))}
          </div>
        )}
      </div>

      {history.length > 0 && (
        <div className="bg-white border border-slate-200 rounded-2xl p-6 shadow-2xs space-y-2">
          <h3 className="font-bold text-slate-900">Derniers traitements</h3>
          {history.map((m) => (
            <div key={m.id} className="flex gap-3 text-slate-600">
              <span className="w-32 shrink-0">{m.envoyeAt ? new Date(m.envoyeAt).toLocaleString('fr-FR') : ''}</span>
              <span className="flex-1">{nom(m.clientId)} — clôture {new Date(`${m.cloture}T12:00:00`).toLocaleDateString('fr-FR')}</span>
              <span className={m.statut === 'envoye' ? 'text-emerald-700 font-semibold' : 'text-slate-400'}>{m.statut === 'envoye' ? `Envoyé par ${m.envoyePar}` : `Ignoré par ${m.envoyePar}`}</span>
            </div>
          ))}
        </div>
      )}

      {open && (
        <div className="fixed inset-0 z-50 bg-black/50 flex items-center justify-center p-4" role="dialog" aria-label="Relance avant clôture">
          <div className="bg-white rounded-2xl max-w-2xl w-full p-5 space-y-3 shadow-2xl max-h-[90vh] overflow-auto">
            <div className="flex items-center justify-between">
              <h3 className="font-bold text-sm text-slate-900">Relance avant clôture — {nom(open.item.clientId)}</h3>
              <button onClick={() => setOpen(null)} aria-label="Fermer">
                <X className="w-4 h-4" />
              </button>
            </div>
            <label className="block space-y-1">
              <span className="font-semibold">Destinataire</span>
              <input value={open.to} onChange={(e) => setOpen({ ...open, to: e.target.value })} className="w-full p-2 border border-slate-300 rounded-lg" />
            </label>
            <label className="block space-y-1">
              <span className="font-semibold">Objet</span>
              <input value={open.subject} onChange={(e) => setOpen({ ...open, subject: e.target.value })} className="w-full p-2 border border-slate-300 rounded-lg" />
            </label>
            <label className="block space-y-1">
              <span className="font-semibold">Message (signature ajoutée automatiquement)</span>
              <textarea
                rows={14}
                value={open.body}
                onChange={(e) => setOpen({ ...open, body: e.target.value })}
                className="w-full p-2 border border-slate-300 rounded-lg"
                style={{ fontFamily: 'Calibri, Carlito, Arial, sans-serif', fontSize: '12pt' }}
              />
            </label>
            <div className="flex justify-end gap-2">
              <button onClick={() => setOpen(null)} className="px-3 py-2 text-slate-600">
                Annuler
              </button>
              <button onClick={send} disabled={sending} className="px-4 py-2 bg-blue-600 text-white font-bold rounded-lg flex items-center gap-1.5 disabled:opacity-60">
                {sending ? <Loader2 className="w-4 h-4 animate-spin" /> : <Send className="w-4 h-4" />} Envoyer
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
};
