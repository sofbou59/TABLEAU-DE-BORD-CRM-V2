import React, { useMemo, useState } from 'react';
import { Loader2, Send, Sparkles, Undo2, X } from 'lucide-react';
import { api } from '../serverSync';
import { formatEuro } from '../utils/calculations';
import { ProspectClient } from '../types';
import { getStoredAdvancedSettings } from '../utils/cabinetSettingsStorage';
import { renderEmailTemplate } from '../utils/emailVariables';
import { sendCabinetEmail } from '../utils/outlookMail';
import { UserProfile } from '../utils/userSession';

interface Props {
  client: ProspectClient;
  currentUser: UserProfile;
  onClose: () => void;
  /** Historique du dossier : appelé après un envoi effectif */
  onSent: (message: string) => void;
}

/** E-mail depuis un dossier, à partir des modèles créés par l'administrateur (Paramètres › 6). */
export const EmailComposerModal: React.FC<Props> = ({ client, currentUser, onClose, onSent }) => {
  const adv = getStoredAdvancedSettings();
  const templates = adv.customEmailTemplates || [];
  const ctx = { collaborateur: `${currentUser.prenom} ${currentUser.nom}`.trim() };
  const [templateId, setTemplateId] = useState(templates[0]?.id || '');
  const tpl = templates.find((t) => t.id === templateId);
  const initial = useMemo(
    () => ({
      to: !tpl ? client.repMail || '' : tpl.destinataire === 'client' ? client.repMail || '' : tpl.destinataire === 'expert' ? adv.emailExpertDefault || '' : '',
      subject: tpl ? renderEmailTemplate(tpl.objet, client, ctx) : '',
      body: tpl ? renderEmailTemplate(tpl.corps, client, ctx) : '',
    }),
    [templateId],
  );
  const [to, setTo] = useState(initial.to);
  const [subject, setSubject] = useState(initial.subject);
  const [body, setBody] = useState(initial.body);
  const [sending, setSending] = useState(false);
  const [aiBusy, setAiBusy] = useState<null | 'reformulation_mail' | 'proposition_honoraires'>(null);
  const [previousBody, setPreviousBody] = useState<string | null>(null);

  /** Rédaction par l'IA (fournisseur et consignes réglés dans Paramètres) ; jamais de RIB ni d'identifiant transmis. */
  const runAi = async (task: 'reformulation_mail' | 'proposition_honoraires') => {
    if (task === 'reformulation_mail' && !body.trim()) return alert('Écrivez d’abord un brouillon à reformuler.');
    let missionLabels = '';
    try {
      const cat: { id: string; label: string }[] = JSON.parse(localStorage.getItem('q3_missions_crm_v8') || '[]');
      missionLabels = (client.missionsSelectionnees || []).map((id) => cat.find((m) => m.id === id)?.label || id).join(' ; ');
    } catch {
      /* catalogue illisible : missions non transmises */
    }
    const fiche =
      task === 'proposition_honoraires'
        ? {
            Société: [client.forme, client.raisonSociale].filter(Boolean).join(' '),
            Activité: client.activite,
            Dirigeant: [client.repCiv, client.repNom].filter(Boolean).join(' '),
            'CA estimé': client.caEstime ? formatEuro(client.caEstime) : '',
            Salariés: client.effectif,
            'Écritures estimées': client.nbrEcritures,
            Missions: missionLabels,
            'Honoraires annuels HT': client.honoHT ? formatEuro(client.honoHT) : '',
            'Mensualité TTC': client.ttcMois ? formatEuro(client.ttcMois) : '',
            Facturation: client.periodicite,
            'Compte rendu du rendez-vous': (client.rdvSynthese || '').slice(0, 4000),
          }
        : undefined;
    setAiBusy(task);
    try {
      const res = await api('/api/ai/generate', { method: 'POST', body: JSON.stringify({ task, text: task === 'reformulation_mail' ? body : body.slice(0, 4000), fiche }) });
      const data = await res.json().catch(() => ({}));
      if (!res.ok) return alert(`IA indisponible : ${data.error || res.status}`);
      setPreviousBody(body);
      setBody(data.text);
    } finally {
      setAiBusy(null);
    }
  };

  const choose = (id: string) => {
    const t = templates.find((x) => x.id === id);
    setTemplateId(id);
    if (!t) return;
    setTo(t.destinataire === 'client' ? client.repMail || '' : t.destinataire === 'expert' ? adv.emailExpertDefault || '' : '');
    setSubject(renderEmailTemplate(t.objet, client, ctx));
    setBody(renderEmailTemplate(t.corps, client, ctx));
  };

  const send = async () => {
    if (!to.trim() || !subject.trim() || !body.trim()) return alert('Destinataire, objet et texte sont obligatoires.');
    const leftover = (`${subject} ${body}`.match(/\{[A-Z_]+\}/g) || []).join(', ');
    if (leftover && !window.confirm(`Certaines variables n’ont pas pu être remplies : ${leftover}. Envoyer quand même ?`)) return;
    setSending(true);
    try {
      const result = await sendCabinetEmail({
        recipient: to,
        subject,
        body,
        senderName: ctx.collaborateur,
        senderTitle: currentUser.titre || currentUser.roleLabel,
        senderEmail: currentUser.email,
        senderPhone: currentUser.tel,
        structure: tpl?.structure || 'compta',
      });
      onSent(result === 'sent' ? `E-mail « ${subject} » envoyé à ${to}` : `E-mail « ${subject} » préparé dans la messagerie pour ${to}`);
      onClose();
    } catch (e: any) {
      alert(`L’e-mail n’a pas été envoyé : ${e.message}`);
    } finally {
      setSending(false);
    }
  };

  return (
    <div className="fixed inset-0 z-50 bg-black/50 flex items-center justify-center p-4" role="dialog" aria-label="Envoyer un e-mail">
      <div className="bg-white rounded-2xl max-w-2xl w-full p-5 space-y-3 text-xs shadow-2xl max-h-[90vh] overflow-auto">
        <div className="flex items-center justify-between">
          <h3 className="font-bold text-sm text-slate-900">E-mail — {[client.forme, client.raisonSociale].filter(Boolean).join(' ') || client.repNom}</h3>
          <button onClick={onClose} aria-label="Fermer">
            <X className="w-4 h-4" />
          </button>
        </div>
        {!templates.length ? (
          <p className="p-3 rounded-lg bg-amber-50 border border-amber-200 text-amber-900">
            Aucun modèle pour l’instant : l’administrateur les crée dans Paramètres › 6. Modèles & objets d’e-mails. Vous pouvez aussi écrire votre message librement ci-dessous.
          </p>
        ) : (
          <label className="block space-y-1">
            <span className="font-semibold">Modèle</span>
            <select value={templateId} onChange={(e) => choose(e.target.value)} className="w-full p-2 border border-slate-300 rounded-lg bg-white">
              {templates.map((t) => (
                <option key={t.id} value={t.id}>
                  {t.nom}
                </option>
              ))}
            </select>
          </label>
        )}
        <label className="block space-y-1">
          <span className="font-semibold">Destinataire</span>
          <input value={to} onChange={(e) => setTo(e.target.value)} className="w-full p-2 border border-slate-300 rounded-lg" />
        </label>
        <label className="block space-y-1">
          <span className="font-semibold">Objet</span>
          <input value={subject} onChange={(e) => setSubject(e.target.value)} className="w-full p-2 border border-slate-300 rounded-lg" />
        </label>
        <label className="block space-y-1">
          <span className="font-semibold">Message (signature ajoutée automatiquement)</span>
          <div className="flex flex-wrap gap-2 pb-1">
            <button type="button" onClick={() => runAi('reformulation_mail')} disabled={!!aiBusy} className="px-2.5 py-1 border border-violet-300 text-violet-800 bg-violet-50 rounded-lg font-semibold flex items-center gap-1 disabled:opacity-50">
              {aiBusy === 'reformulation_mail' ? <Loader2 className="w-3.5 h-3.5 animate-spin" /> : <Sparkles className="w-3.5 h-3.5" />} Reformuler (IA)
            </button>
            <button type="button" onClick={() => runAi('proposition_honoraires')} disabled={!!aiBusy} className="px-2.5 py-1 border border-violet-300 text-violet-800 bg-violet-50 rounded-lg font-semibold flex items-center gap-1 disabled:opacity-50">
              {aiBusy === 'proposition_honoraires' ? <Loader2 className="w-3.5 h-3.5 animate-spin" /> : <Sparkles className="w-3.5 h-3.5" />} Proposition d’honoraires (IA)
            </button>
            {previousBody !== null && (
              <button type="button" onClick={() => { setBody(previousBody); setPreviousBody(null); }} className="px-2.5 py-1 border border-slate-300 rounded-lg font-semibold flex items-center gap-1">
                <Undo2 className="w-3.5 h-3.5" /> Revenir au texte précédent
              </button>
            )}
          </div>
          <textarea rows={12} value={body} onChange={(e) => setBody(e.target.value)} className="w-full p-2 border border-slate-300 rounded-lg" style={{ fontFamily: 'Calibri, Carlito, Arial, sans-serif', fontSize: '12pt' }} />
        </label>
        <div className="flex justify-end gap-2">
          <button onClick={onClose} className="px-3 py-2 text-slate-600">
            Annuler
          </button>
          <button onClick={send} disabled={sending} className="px-4 py-2 bg-blue-600 text-white font-bold rounded-lg flex items-center gap-1.5 disabled:opacity-60">
            {sending ? <Loader2 className="w-4 h-4 animate-spin" /> : <Send className="w-4 h-4" />} Envoyer
          </button>
        </div>
      </div>
    </div>
  );
};
