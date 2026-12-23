import { familleOfPiece } from '../utils/piecesConfig';
import { SelectAllToggle } from './SelectAllToggle';
import React, { useState } from 'react';
import { ProspectClient } from '../types';
import { DocumentCheckItem } from '../typesCompliance';
import { USERS_LIST, UserProfile, getStoredTeamList } from '../utils/userSession';
import { getStoredPiecesDemandees, PieceDemandeeConfig, piecesEntree } from '../utils/piecesConfig';
import { getStoredAdvancedSettings } from '../utils/cabinetSettingsStorage';
import { buildSignatureHtml, buildSignatureText, emailBodyHtml, wrapEmailHtml } from '../utils/emailLogoService';
import { isOutlookSendConfigured, sendCabinetEmail } from '../utils/outlookMail';

import { X, Mail, Copy, Check, Settings, Sparkles, Download } from 'lucide-react';

interface MissingDocsEmailModalProps {
  client: ProspectClient;
  documents?: DocumentCheckItem[];
  currentUser?: UserProfile;
  /** Appelé uniquement quand l'e-mail est réellement envoyé (ou que l'envoi est confirmé par le collaborateur) */
  onRequested?: (pieceIds: string[]) => void;
  onClose: () => void;
}

const DEFAULT_TEMPLATE = `Bonjour,

Je suis {COLLABORATEUR_NOM}, le collaborateur comptable qui sera en charge de votre dossier.

Je vous remercie pour les informations transmises.

Afin de réaliser nos lettres de mission et alimenter votre dossier, pouvez-vous nous transmettre en un seul mail par partie les éléments manquants (merci de faire un dossier par associé), à savoir : 

{SECTION_COMPTA}
{SECTION_SOCIAL}
Merci de votre confiance.
Cordialement.`;

export const MissingDocsEmailModal: React.FC<MissingDocsEmailModalProps> = ({
  client,
  documents = [],
  currentUser = USERS_LIST[0],
  onRequested,
  onClose,
}) => {
  // Liste des collaborateurs
  const [team] = useState<UserProfile[]>(() => getStoredTeamList());

  // L'e-mail est toujours signé par le collaborateur connecté
  const selectedCollab: UserProfile = team.find((u) => u.id === currentUser.id) || currentUser;

  // Catalogue des pièces demandées (issu du paramétrage dynamique)
  const [piecesCatalog] = useState<PieceDemandeeConfig[]>(() => getStoredPiecesDemandees());
  // Liste : entrée en relation (reprise du dossier) ou préparation des comptes annuels
  const [listMode, setListMode] = useState<'entree' | 'cloture'>('entree');
  const visibleCatalog =
    listMode === 'entree' ? piecesEntree(piecesCatalog, { societeACreer: client.isSocieteACreer }) : piecesCatalog.filter((p) => p.contexte === 'cloture');

  // Cases à cocher des pièces manquantes
  const [selectedPieces, setSelectedPieces] = useState<string[]>(() => {
    // Suivi des pièces existant : on propose les pièces ni reçues ni validées
    if (client.pieces && Object.keys(client.pieces).length) {
      return piecesCatalog
        .filter((p) => {
          const st = client.pieces?.[p.id]?.statut || 'a_demander';
          return st === 'a_demander' || st === 'demandee' || st === 'refusee';
        })
        .map((p) => p.id);
    }
    const initial: string[] = [];
    // Pré-sélectionner intelligemment selon les documents réels marqués comme manquants ou expirés
    const cniDoc = documents.find((d) => d.id === 'doc_cni');
    if (cniDoc && (cniDoc.status === 'manquant' || cniDoc.status === 'expire')) {
      initial.push('cni_associes');
    }
    const ribDoc = documents.find((d) => d.id === 'doc_rib');
    if (ribDoc && ribDoc.status === 'manquant') {
      initial.push('rib_societe');
    }
    const kbisDoc = documents.find((d) => d.id === 'doc_kbis');
    if (kbisDoc && (kbisDoc.status === 'manquant' || kbisDoc.status === 'expire')) {
      initial.push('kbis');
    }
    const statutsDoc = documents.find((d) => d.id === 'doc_statuts');
    if (statutsDoc && statutsDoc.status === 'manquant') {
      initial.push('statuts');
    }
    const salDoc = documents.find((d) => d.id === 'doc_contrats_salaries');
    if (salDoc && salDoc.status === 'manquant') {
      initial.push('contrats_dpae');
    }

    if (initial.length === 0) {
      return ['cni_associes', 'rib_societe'];
    }
    return initial;
  });

  // Objet de l'e-mail (entièrement paramétrable)
  const [emailSubject, setEmailSubject] = useState<string>(() => {
    try {
      const adv = getStoredAdvancedSettings();
      if (adv.emailMissingDocsSubject) {
        return adv.emailMissingDocsSubject
          .replace('{FORME}', client.forme || '')
          .replace('{RAISON_SOCIALE}', client.raisonSociale || '');
      }
    } catch (e) {}
    return `Q3 Expertise — Pièces complémentaires pour votre dossier ${client.forme} ${client.raisonSociale}`;
  });

  // Template de corps de mail éditable
  const [template, setTemplate] = useState<string>(() => {
    try {
      const saved = localStorage.getItem('q3_email_template_custom');
      if (saved) return saved;
    } catch (e) {}
    return DEFAULT_TEMPLATE;
  });

  const [isEditingTemplate, setIsEditingTemplate] = useState(false);
  const [tempTemplateText, setTempTemplateText] = useState(template);
  const [copyStatus, setCopyStatus] = useState<string | null>(null);

  const togglePiece = (id: string) => {
    setSelectedPieces((prev) =>
      prev.includes(id) ? prev.filter((p) => p !== id) : [...prev, id]
    );
  };

  const selectAll = () => {
    setSelectedPieces(visibleCatalog.map((p) => p.id));
  };

  const deselectAll = () => {
    setSelectedPieces([]);
  };

  const handleSaveTemplate = () => {
    setTemplate(tempTemplateText);
    try {
      localStorage.setItem('q3_email_template_custom', tempTemplateText);
    } catch (e) {}
    setIsEditingTemplate(false);
    setCopyStatus("Modèle et objet d'e-mail enregistrés !");
    setTimeout(() => setCopyStatus(null), 2500);
  };

  const handleResetTemplate = () => {
    setTemplate(DEFAULT_TEMPLATE);
    setTempTemplateText(DEFAULT_TEMPLATE);
    setEmailSubject(`Q3 Expertise — Pièces complémentaires pour votre dossier ${client.forme} ${client.raisonSociale}`);
    try {
      localStorage.removeItem('q3_email_template_custom');
    } catch (e) {}
    setCopyStatus("Modèle réinitialisé au standard Q3 Expertise");
    setTimeout(() => setCopyStatus(null), 2500);
  };

  // Construction DYNAMIQUE du contenu du mail basé EXCLUSIVEMENT sur les pièces cochées
  const checkedCompta = visibleCatalog.filter(
    (p) => p.category === 'compta' && selectedPieces.includes(p.id)
  );

  const checkedSocial = visibleCatalog.filter(
    (p) => p.category === 'social' && selectedPieces.includes(p.id)
  );

  // Pièces regroupées par rubrique (Juridique, Comptable, Fiscal…) quand il y en a plusieurs
  const groupedLines = (list: PieceDemandeeConfig[]) => {
    const groups = Array.from(new Set(list.map((p) => familleOfPiece(p))));
    if (groups.length <= 1) return list.map((p) => `- ${p.detail || p.label}`).join('\n');
    return groups
      .map((g) => `${g.replace(/^\d+\.\s*/, '')} :\n` + list.filter((p) => familleOfPiece(p) === g).map((p) => `- ${p.detail || p.label}`).join('\n'))
      .join('\n\n');
  };

  let sectionComptaText = '';
  if (checkedCompta.length > 0) {
    sectionComptaText = `1. Partie comptable, fiscale et juridique :\n\n` +
      groupedLines(checkedCompta) + '\n';
  }

  let sectionSocialText = '';
  if (checkedSocial.length > 0) {
    sectionSocialText = `2. Partie sociale :\n\n` +
      groupedLines(checkedSocial) + '\n';
  }

  // Si Farid Morouche est sélectionné, sa signature est strictement "Expert-Comptable"
  const collabTitre = selectedCollab.nom.includes('MOROUCHE')
    ? 'Expert-Comptable'
    : selectedCollab.titre;

  const renderedBody = template
    .replace('{COLLABORATEUR_NOM}', `M. ${selectedCollab.nom}`)
    .replace('{SECTION_COMPTA}', sectionComptaText)
    .replace('{SECTION_SOCIAL}', sectionSocialText)
    .replace('{COLLABORATEUR_SIGNATURE}', '')
    .trimEnd();

  const sender = {
    name: `${selectedCollab.prenom} ${selectedCollab.nom}`.trim(),
    title: collabTitre,
    email: selectedCollab.email,
    phone: selectedCollab.tel,
  };
  const signatureHtml = buildSignatureHtml(sender);
  // Texte complet (lien mailto: / copie texte) : corps + signature texte
  const fullTextBody = `${renderedBody}\n\n${buildSignatureText(sender)}`;

  // Signature HTML avec logo cliquable
  const htmlEmailContent = wrapEmailHtml(emailSubject, emailBodyHtml(renderedBody), signatureHtml);

  // 1. Ouvrir dans Outlook via mailto
  // 1. Envoi en un clic (Outlook / Microsoft 365) — repli : ouverture de la messagerie
  const [sending, setSending] = useState(false);
  const outlookDirect = isOutlookSendConfigured();
  const handleOpenOutlook = async () => {
    setSending(true);
    try {
      const result = await sendCabinetEmail({
        recipient: client.repMail || '',
        subject: emailSubject,
        body: renderedBody,
        html: htmlEmailContent,
        senderName: sender.name,
        senderTitle: sender.title,
        senderEmail: sender.email,
        senderPhone: sender.phone,
      });
      if (result === 'sent') {
        onRequested?.(selectedPieces);
        setCopyStatus(`✓ E-mail envoyé à ${client.repMail}`);
        setTimeout(() => onClose(), 1500);
      } else {
        // Messagerie ouverte : l'envoi n'est pas vérifiable, on le fait confirmer par le collaborateur
        setTimeout(() => {
          if (window.confirm('Avez-vous bien envoyé l’e-mail depuis votre messagerie ?\nOK : les pièces cochées passent au statut « demandée ».')) {
            onRequested?.(selectedPieces);
            onClose();
          }
        }, 800);
      }
    } catch (err: any) {
      alert(`L'e-mail n'a pas été envoyé : ${err.message}`);
    } finally {
      setSending(false);
    }
  };

  // 2. Télécharger le fichier .eml pour Outlook (contient l'HTML et le logo complets !)
  const handleDownloadEmlFile = () => {
    const to = client.repMail || 'client@societe.fr';
    const emlContent = [
      `From: ${selectedCollab.email}`,
      `To: ${to}`,
      `Subject: ${emailSubject}`,
      `MIME-Version: 1.0`,
      `Content-Type: text/html; charset=utf-8`,
      ``,
      htmlEmailContent,
    ].join('\r\n');

    const blob = new Blob([emlContent], { type: 'message/rfc822' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = `Q3_Relance_Pieces_${client.raisonSociale.replace(/\s+/g, '_')}.eml`;
    document.body.appendChild(a);
    a.click();
    document.body.removeChild(a);
    URL.revokeObjectURL(url);
    setCopyStatus("✓ Fichier Outlook (.eml) téléchargé ! Ouvrez-le pour l'avoir avec le logo complet.");
    setTimeout(() => setCopyStatus(null), 3000);
  };

  // 3. Copier le HTML avec signature animée cliquable pour Outlook
  const handleCopyHtml = () => {
    try {
      const blob = new Blob([htmlEmailContent], { type: 'text/html' });
      const textBlob = new Blob([fullTextBody], { type: 'text/plain' });
      const data = [new ClipboardItem({ 'text/html': blob, 'text/plain': textBlob })];
      navigator.clipboard.write(data);
      setCopyStatus("✓ Format HTML copié ! Collez dans Outlook (Ctrl+V) pour voir le logo.");
    } catch (e) {
      navigator.clipboard.writeText(htmlEmailContent);
      setCopyStatus("✓ Code HTML copié !");
    }
    setTimeout(() => setCopyStatus(null), 3000);
  };

  // 4. Copier le texte brut
  const handleCopyText = () => {
    navigator.clipboard.writeText(fullTextBody);
    setCopyStatus("✓ Texte de l'e-mail copié dans le presse-papiers !");
    setTimeout(() => setCopyStatus(null), 2500);
  };

  return (
    <div className="fixed inset-0 z-50 overflow-hidden bg-slate-900/60 backdrop-blur-xs flex items-center justify-center p-4">
      <div className="bg-white w-full max-w-5xl max-h-[92vh] rounded-2xl shadow-2xl flex flex-col overflow-hidden animate-in fade-in duration-200">
        {/* Header */}
        <div className="p-5 border-b border-slate-200 bg-[#0d1e38] text-white flex items-center justify-between">
          <div className="flex items-center gap-3">
            <div className="w-10 h-10 rounded-xl bg-blue-600/30 border border-blue-400/40 flex items-center justify-center text-blue-300">
              <Mail className="w-5 h-5" />
            </div>
            <div>
              <div className="flex items-center gap-2">
                <span className="text-[10px] font-mono uppercase bg-blue-500/20 text-blue-200 px-2 py-0.5 rounded font-bold">
                  GÉNÉRATEUR D'E-MAIL CIBLÉ
                </span>
                <span className="text-xs text-slate-300 font-semibold">
                  Dossier : {client.forme} {client.raisonSociale}
                </span>
              </div>
              <h2 className="text-base font-bold text-white tracking-tight mt-0.5">
                Demande de pièces justificatives manquantes sur-mesure
              </h2>
            </div>
          </div>

          <button
            onClick={onClose}
            className="p-1.5 text-slate-400 hover:text-white rounded-lg hover:bg-white/10 transition-colors"
          >
            <X className="w-5 h-5" />
          </button>
        </div>

        {/* Content Viewport */}
        <div className="flex-1 overflow-y-auto p-6 grid grid-cols-1 lg:grid-cols-12 gap-6 text-xs">
          {/* Colonne Gauche : Sélecteur de pièces & Collaborateur (5/12) */}
          <div className="lg:col-span-5 space-y-4 border-r border-slate-200 pr-0 lg:pr-6">
            {/* Choix du Collaborateur expéditeur */}
            <div className="p-3.5 bg-slate-50 border border-slate-200 rounded-xl space-y-2">
              <label className="text-[11px] font-bold text-slate-700 block uppercase tracking-wide">
                Collaborateur expéditeur de l'e-mail :
              </label>
              <div className="w-full p-2 bg-white border border-slate-200 rounded-lg font-bold text-slate-900">
                {selectedCollab.prenom} {selectedCollab.nom} — {collabTitre}
              </div>
              <p className="text-[10px] text-slate-500">Signature automatique au nom du compte connecté.</p>
            </div>

            {/* Objet de l'e-mail modifiable */}
            <div className="space-y-1">
              <label className="text-[11px] font-bold text-slate-700 block uppercase tracking-wide">
                Objet de l'e-mail :
              </label>
              <input
                type="text"
                value={emailSubject}
                onChange={(e) => setEmailSubject(e.target.value)}
                className="w-full p-2 bg-white border border-slate-300 rounded-lg font-bold text-slate-900"
              />
            </div>

            {/* Sélecteur de pièces */}
            <div className="space-y-3">
              <div className="flex gap-1.5 text-[11px]">
                {([['entree', 'Entrée en relation / reprise'], ['cloture', 'Préparation des comptes annuels']] as const).map(([id, label]) => (
                  <button
                    key={id}
                    type="button"
                    onClick={() => setListMode(id)}
                    className={`px-2.5 py-1 rounded-full border font-semibold ${listMode === id ? 'bg-[#0b192c] text-white border-[#0b192c]' : 'bg-white border-slate-300 text-slate-600'}`}
                  >
                    {label}
                  </button>
                ))}
              </div>
              <div className="flex items-center justify-between border-b border-slate-200 pb-2">
                <span className="font-bold text-slate-900 text-xs">
                  Pièces à réclamer ({visibleCatalog.filter((p) => selectedPieces.includes(p.id)).length}/{visibleCatalog.length}) :
                </span>
                <SelectAllToggle
                  checked={visibleCatalog.filter((p) => selectedPieces.includes(p.id)).length}
                  total={visibleCatalog.length}
                  onChange={(all) => (all ? selectAll() : deselectAll())}
                  className="text-[11px]"
                />
              </div>

              <div className="space-y-2 max-h-[360px] overflow-y-auto pr-1">
                {visibleCatalog.map((piece) => {
                  const isChecked = selectedPieces.includes(piece.id);
                  return (
                    <label
                      key={piece.id}
                      className={`flex items-start gap-2.5 p-2.5 rounded-xl border cursor-pointer transition-all ${
                        isChecked
                          ? 'bg-blue-50/70 border-blue-300 text-slate-900 font-medium'
                          : 'bg-white border-slate-200 text-slate-600 hover:border-slate-300'
                      }`}
                    >
                      <input
                        type="checkbox"
                        checked={isChecked}
                        onChange={() => togglePiece(piece.id)}
                        className="mt-0.5 rounded text-blue-600 focus:ring-blue-500"
                      />
                      <div className="flex-1 text-[11px] leading-tight">
                        <span className="font-semibold block">{piece.label}</span>
                        <span className="text-[10px] text-slate-400 mt-0.5 block">{familleOfPiece(piece)}</span>
                      </div>
                    </label>
                  );
                })}
              </div>
            </div>
          </div>

          {/* Colonne Droite : Aperçu dynamique de l'email & Signature (7/12) */}
          <div className="lg:col-span-7 space-y-4 flex flex-col justify-between">
            <div>
              <div className="flex items-center justify-between border-b border-slate-200 pb-2">
                <span className="font-bold text-slate-900 text-xs flex items-center gap-1.5 uppercase">
                  <Sparkles className="w-4 h-4 text-blue-600" />
                  Aperçu du mail dynamique (S'adapte aux cases) :
                </span>
                <button
                  onClick={() => setIsEditingTemplate(!isEditingTemplate)}
                  className="text-[11px] font-bold text-blue-600 hover:underline flex items-center gap-1"
                >
                  <Settings className="w-3.5 h-3.5" />
                  <span>{isEditingTemplate ? 'Fermer paramétrage' : 'Modifier le gabarit'}</span>
                </button>
              </div>

              {/* Mode édition du gabarit */}
              {isEditingTemplate ? (
                <div className="mt-3 p-3.5 bg-slate-50 border border-slate-300 rounded-xl space-y-3">
                  <span className="font-bold text-slate-800 text-xs block">
                    Personnaliser le texte de base et les variables :
                  </span>
                  <textarea
                    rows={12}
                    value={tempTemplateText}
                    onChange={(e) => setTempTemplateText(e.target.value)}
                    className="w-full p-3 bg-white border border-slate-200 rounded-lg font-mono text-[11px] text-slate-800"
                  />
                  <div className="flex justify-between items-center">
                    <button
                      onClick={handleResetTemplate}
                      className="text-[10px] text-slate-500 hover:underline"
                    >
                      Réinitialiser au standard
                    </button>
                    <button
                      onClick={handleSaveTemplate}
                      className="px-3 py-1.5 bg-blue-600 hover:bg-blue-700 text-white font-bold rounded-lg text-xs"
                    >
                      Enregistrer le modèle
                    </button>
                  </div>
                </div>
              ) : (
                /* Aperçu en temps réel */
                <div className="mt-3 p-4 bg-slate-50 border border-slate-200 rounded-xl text-slate-800 font-sans text-xs leading-relaxed max-h-[380px] overflow-y-auto whitespace-pre-wrap">
                  {renderedBody}

                  {/* Aperçu de la signature réelle (logo cliquable vers q3expertise.fr) */}
                  <div className="mt-2 whitespace-normal" dangerouslySetInnerHTML={{ __html: signatureHtml }} />
                </div>
              )}
            </div>

            {/* Notification de copie */}
            {copyStatus && (
              <div className="p-2.5 bg-emerald-50 border border-emerald-200 text-emerald-900 rounded-xl text-xs font-bold flex items-center gap-2">
                <Check className="w-4 h-4 text-emerald-600" />
                <span>{copyStatus}</span>
              </div>
            )}

            {/* Actions Rapides */}
            <div className="pt-3 border-t border-slate-200 space-y-2">
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-2">
                {/* 1. Ouvrir dans Outlook via mailto */}
                <button
                  onClick={handleOpenOutlook}
                  disabled={sending}
                  className="py-2.5 px-3 bg-blue-600 hover:bg-blue-700 text-white font-bold rounded-xl flex items-center justify-center gap-2 shadow-xs transition-colors disabled:opacity-60"
                >
                  <Mail className="w-4 h-4" />
                  <span>{sending ? 'Envoi…' : outlookDirect ? `Envoyer à ${client.repMail || 'client'}` : 'Ouvrir dans Outlook'}</span>
                </button>

                {/* 2. Télécharger le fichier message .eml (avec Logo & HTML) */}
                <button
                  onClick={handleDownloadEmlFile}
                  className="py-2.5 px-3 bg-indigo-600 hover:bg-indigo-700 text-white font-bold rounded-xl flex items-center justify-center gap-2 shadow-xs transition-colors"
                  title="Télécharge le message complet avec logo prêt à être ouvert par double-clic dans Outlook"
                >
                  <Download className="w-4 h-4" />
                  <span>Télécharger message .eml (avec logo)</span>
                </button>
              </div>

              <div className="grid grid-cols-1 sm:grid-cols-2 gap-2">
                {/* 3. Copier le HTML avec Logo pour Outlook */}
                <button
                  onClick={handleCopyHtml}
                  className="py-2 px-3 bg-slate-100 hover:bg-slate-200 text-slate-800 font-bold rounded-xl flex items-center justify-center gap-1.5 transition-colors border border-slate-200"
                >
                  <Copy className="w-3.5 h-3.5 text-blue-600" />
                  <span>Copier le HTML (Coller Ctrl+V dans Outlook)</span>
                </button>

                {/* 4. Copier le texte brut */}
                <button
                  onClick={handleCopyText}
                  className="py-2 px-3 bg-slate-100 hover:bg-slate-200 text-slate-700 font-semibold rounded-xl flex items-center justify-center gap-1.5 transition-colors border border-slate-200"
                >
                  <Copy className="w-3.5 h-3.5" />
                  <span>Copier le texte brut</span>
                </button>
              </div>
            </div>
          </div>
        </div>
      </div>
    </div>
  );
};
