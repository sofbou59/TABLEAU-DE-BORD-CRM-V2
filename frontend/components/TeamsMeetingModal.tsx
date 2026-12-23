import React, { useState } from 'react';
import { Loader2, Video, X } from 'lucide-react';
import { ProspectClient } from '../types';
import { createTeamsMeetingInvitation, isOutlookSendConfigured } from '../utils/outlookMail';
import { getMe } from '../utils/me';

const pad = (n: number) => String(n).padStart(2, '0');

/**
 * Réunion Teams depuis n'importe quel dossier : créée dans le calendrier Outlook de la personne connectée
 * (Microsoft Graph), Outlook envoie l'invitation au dirigeant. Le lien affiché est celui renvoyé par Microsoft.
 */
export const TeamsMeetingModal: React.FC<{ client: ProspectClient; onClose: () => void }> = ({ client, onClose }) => {
  const me = getMe();
  const now = new Date(Date.now() + 60 * 60_000);
  const societe = [client.forme, client.raisonSociale].filter(Boolean).join(' ');
  const [date, setDate] = useState(`${now.getFullYear()}-${pad(now.getMonth() + 1)}-${pad(now.getDate())}`);
  const [heure, setHeure] = useState(`${pad(now.getHours())}:00`);
  const [duree, setDuree] = useState(30);
  const [objet, setObjet] = useState(`Réunion Q3 Expertise — ${societe}`);
  const [invites, setInvites] = useState(client.repMail || '');
  const [message, setMessage] = useState(`Bonjour,\n\nJe vous propose un échange en visioconférence Teams${societe ? ` au sujet de ${societe}` : ''}.\n\nCordialement,`);
  const [busy, setBusy] = useState(false);
  const [result, setResult] = useState<{ ok: boolean; text: string; url?: string } | null>(null);

  const create = async () => {
    setBusy(true);
    setResult(null);
    try {
      const attendees = invites.split(/[;,\s]+/).filter((x) => /^[^@\s]+@[^@\s]+\.[^@\s]+$/.test(x));
      if (!attendees.length) throw new Error('Indiquez au moins une adresse e-mail valide.');
      const { joinUrl } = await createTeamsMeetingInvitation({
        recipient: attendees.join(';'),
        subject: objet,
        body: message,
        senderName: `${me.prenom} ${me.nom}`.trim(),
        senderTitle: me.titre || me.roleLabel,
        senderEmail: me.email,
        senderPhone: me.tel,
        attendees,
        startLocal: `${date}T${heure}:00`,
        durationMinutes: duree,
      });
      setResult({ ok: true, text: `Réunion créée dans votre calendrier Outlook ; invitation envoyée par Outlook à ${attendees.join(', ')}.`, url: joinUrl });
    } catch (e: any) {
      setResult({ ok: false, text: e.message || 'Création impossible.' });
    } finally {
      setBusy(false);
    }
  };

  const input = 'w-full p-1.5 border border-slate-300 rounded';
  return (
    <div className="fixed inset-0 z-50 bg-black/50 flex items-center justify-center p-4" onClick={(e) => e.stopPropagation()}>
      <div className="bg-white rounded-2xl p-5 w-full max-w-lg space-y-3 text-xs shadow-xl">
        <div className="flex items-center justify-between">
          <div className="font-bold text-sm flex items-center gap-2">
            <Video className="w-4 h-4 text-indigo-600" /> Réunion Teams — {societe || 'dossier'}
          </div>
          <button onClick={onClose} aria-label="Fermer">
            <X className="w-4 h-4" />
          </button>
        </div>
        {!isOutlookSendConfigured() && (
          <p className="p-2 rounded bg-amber-50 text-amber-900">Outlook n’est pas relié (Paramètres › Connexions › Outlook) : la réunion ne peut pas être créée automatiquement.</p>
        )}
        <div className="grid grid-cols-3 gap-2">
          <label>
            Date
            <input type="date" value={date} onChange={(e) => setDate(e.target.value)} className={input} />
          </label>
          <label>
            Heure
            <input type="time" step={900} value={heure} onChange={(e) => setHeure(e.target.value)} className={input} />
          </label>
          <label>
            Durée
            <select value={duree} onChange={(e) => setDuree(Number(e.target.value))} className={input}>
              {[15, 30, 45, 60, 90].map((d) => (
                <option key={d} value={d}>
                  {d} min
                </option>
              ))}
            </select>
          </label>
        </div>
        <label className="block">
          Invités (e-mails)
          <input value={invites} onChange={(e) => setInvites(e.target.value)} className={input} />
        </label>
        <label className="block">
          Objet
          <input value={objet} onChange={(e) => setObjet(e.target.value)} className={input} />
        </label>
        <label className="block">
          Message
          <textarea rows={5} value={message} onChange={(e) => setMessage(e.target.value)} className={input} />
        </label>
        {result && (
          <div className={`p-2 rounded ${result.ok ? 'bg-emerald-50 text-emerald-900' : 'bg-rose-50 text-rose-800'}`}>
            {result.ok ? '✓ ' : '✗ '}
            {result.text}
            {result.url && (
              <div className="mt-1 flex gap-2">
                <a href={result.url} target="_blank" rel="noreferrer" className="underline font-bold">
                  Rejoindre la réunion
                </a>
                <button onClick={() => navigator.clipboard.writeText(result.url!)} className="underline">
                  Copier le lien
                </button>
              </div>
            )}
          </div>
        )}
        <div className="flex justify-end gap-2">
          <button onClick={onClose} className="px-3 py-1.5 border border-slate-300 rounded-lg font-semibold">
            Fermer
          </button>
          <button onClick={create} disabled={busy || !isOutlookSendConfigured()} className="px-3 py-1.5 bg-indigo-600 text-white rounded-lg font-bold flex items-center gap-1 disabled:opacity-50">
            {busy && <Loader2 className="w-3.5 h-3.5 animate-spin" />} Créer la réunion et inviter
          </button>
        </div>
      </div>
    </div>
  );
};
