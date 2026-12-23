import React, { useState } from 'react';
import { isOutlookSendConfigured, sendCabinetEmail } from '../utils/outlookMail';
import { getServerIdentity } from '../serverSync';
import { USERS_LIST, getStoredTeamList } from '../utils/userSession';
import { DocumentCheckItem } from '../typesCompliance';
import { ProspectClient } from '../types';
import {
  calculateDocumentStatus,
  generateMissingDocsEmail,
  getDaysRemaining,
} from '../utils/complianceEngine';
import { AlertTriangle, Clock, CheckCircle, Mail, Copy, Send } from 'lucide-react';

interface ClientComplianceTabProps {
  client: ProspectClient;
  documents: DocumentCheckItem[];
  onUpdateDocuments: (docs: DocumentCheckItem[]) => void;
  collaborateurNom?: string;
}

export const ClientComplianceTab: React.FC<ClientComplianceTabProps> = ({
  client,
  documents,
  onUpdateDocuments,
  collaborateurNom = 'M. DHAINAUT',
}) => {
  const [filterCategory, setFilterCategory] = useState<string>('all');
  const [filterStatus, setFilterStatus] = useState<string>('all');
  const [showEmailModal, setShowEmailModal] = useState(false);
  const [emailText, setEmailText] = useState('');
  const [copied, setCopied] = useState(false);

  // Edit / Details modal
  const [editingDoc, setEditingDoc] = useState<DocumentCheckItem | null>(null);

  // Handlers for document properties
  const handleToggleReceived = (docId: string) => {
    const updated = documents.map((doc) => {
      if (doc.id === docId) {
        const nextReceived = !doc.received;
        const nextDoc: DocumentCheckItem = {
          ...doc,
          received: nextReceived,
          dateReception: nextReceived ? new Date().toLocaleDateString('fr-FR') : undefined,
        };
        nextDoc.status = calculateDocumentStatus(nextDoc);
        return nextDoc;
      }
      return doc;
    });
    onUpdateDocuments(updated);
  };

  const handleToggleSigned = (docId: string) => {
    const updated = documents.map((doc) => {
      if (doc.id === docId) {
        const nextSigned = !doc.signed;
        const nextDoc: DocumentCheckItem = {
          ...doc,
          signed: nextSigned,
          dateSignature: nextSigned ? new Date().toLocaleDateString('fr-FR') : undefined,
        };
        nextDoc.status = calculateDocumentStatus(nextDoc);
        return nextDoc;
      }
      return doc;
    });
    onUpdateDocuments(updated);
  };

  /** Modification directe dans le tableau (date d'expiration, type de pièce d'identité) */
  const patchDoc = (docId: string, patch: Partial<DocumentCheckItem>) => {
    const updated = documents.map((doc) => {
      if (doc.id !== docId) return doc;
      const nextDoc: DocumentCheckItem = { ...doc, ...patch };
      nextDoc.status = calculateDocumentStatus(nextDoc);
      return nextDoc;
    });
    onUpdateDocuments(updated);
  };
  const toIso = (fr?: string) => {
    const m = (fr || '').match(/^(\d{1,2})\/(\d{1,2})\/(\d{4})$/);
    return m ? `${m[3]}-${m[2].padStart(2, '0')}-${m[1].padStart(2, '0')}` : '';
  };
  const toFr = (iso: string) => (iso ? iso.split('-').reverse().join('/') : undefined);
  const isIdentite = (doc: DocumentCheckItem) => doc.id.startsWith('doc_cni');

  // Lecture automatique de la date d'expiration sur la photo / le PDF de la pièce (IA, si activée par l'admin)
  const [lecture, setLecture] = useState<{ docId: string; busy: boolean; msg?: string; ok?: boolean } | null>(null);
  const lirePiece = async (doc: DocumentCheckItem, file?: File) => {
    if (!file) return;
    setLecture({ docId: doc.id, busy: true });
    try {
      const res = await fetch(`/api/ai/lire-piece?clientId=${client.id}`, {
        method: 'POST',
        credentials: 'same-origin',
        headers: { 'X-Q3-Request': '1', 'Content-Type': file.type || 'application/octet-stream' },
        body: file,
      });
      const d = await res.json().catch(() => ({}));
      if (!res.ok) return setLecture({ docId: doc.id, busy: false, ok: false, msg: d.error || `Erreur ${res.status}` });
      if (!d.dateExpiration) {
        return setLecture({ docId: doc.id, busy: false, ok: false, msg: 'Date illisible sur ce document : saisissez-la à la main.' });
      }
      patchDoc(doc.id, { dateExpiration: d.dateExpiration, ...(d.type ? { typePiece: d.type } : {}) });
      setLecture({
        docId: doc.id,
        busy: false,
        ok: true,
        msg:
          `Date lue : ${d.dateExpiration} — vérifiez-la sur le document.` +
          (d.formatCni === 'ancienne'
            ? ' Ancienne CNI : si elle a été délivrée à un majeur entre 2004 et 2013, sa validité réelle est de 15 ans (date imprimée + 5 ans) — corrigez la date si c’est le cas.'
            : ''),
      });
    } catch {
      setLecture({ docId: doc.id, busy: false, ok: false, msg: 'Serveur injoignable.' });
    }
  };

  const handleSaveDocEdit = () => {
    if (!editingDoc) return;
    const recalculated: DocumentCheckItem = {
      ...editingDoc,
      status: calculateDocumentStatus(editingDoc),
    };
    const updated = documents.map((d) => (d.id === recalculated.id ? recalculated : d));
    onUpdateDocuments(updated);
    setEditingDoc(null);
  };

  const handlePrepareEmail = () => {
    const missingDocs = documents.filter((d) => !d.received || d.status === 'expire');
    const generated = generateMissingDocsEmail(client, collaborateurNom, missingDocs);
    setEmailText(generated);
    setShowEmailModal(true);
  };

  const handleCopyEmail = () => {
    navigator.clipboard.writeText(emailText);
    setCopied(true);
    setTimeout(() => setCopied(false), 2000);
  };

  // Filtered documents
  const filteredDocs = documents.filter((doc) => {
    const matchCat = filterCategory === 'all' || doc.category === filterCategory;
    const matchStat = filterStatus === 'all' || doc.status === filterStatus;
    return matchCat && matchStat;
  });

  const missingCount = documents.filter((d) => d.status === 'manquant' && d.mandatory).length;
  const expiredCount = documents.filter((d) => d.status === 'expire').length;
  const expiringSoonCount = documents.filter((d) => d.status === 'expire_bientot').length;
  const unsignedCount = documents.filter((d) => d.status === 'non_signe').length;

  return (
    <div className="space-y-5">
      {/* Overview status box */}
      <div className="bg-white border border-slate-200 rounded-xl p-4 shadow-xs">
        <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3 border-b border-slate-100 pb-3">
          <div>
            <div className="flex items-center gap-2">
              <span className="text-xs font-bold text-slate-900 uppercase tracking-wider font-mono">
                CONFORMITÉ DOCUMENTAIRE & GESTION DES VALIDITÉS
              </span>
              {missingCount === 0 && expiredCount === 0 && unsignedCount === 0 ? (
                <span className="px-2 py-0.5 rounded-full text-[10px] font-bold bg-emerald-100 text-emerald-800">
                  Dossier Conforme
                </span>
              ) : (
                <span className="px-2 py-0.5 rounded-full text-[10px] font-bold bg-amber-100 text-amber-800">
                  {missingCount + expiredCount + unsignedCount} point(s) à régulariser
                </span>
              )}
            </div>
            <p className="text-xs text-slate-500 mt-1">
              Contrôle automatique de l'exhaustivité des pièces, signatures contractuelles et dates de validité.
            </p>
          </div>

          <button
            onClick={handlePrepareEmail}
            className="flex items-center gap-2 px-3.5 py-2 bg-blue-600 hover:bg-blue-700 text-white rounded-lg text-xs font-semibold shadow-xs transition-colors"
          >
            <Mail className="w-3.5 h-3.5" />
            <span>Générer l'e-mail de demande de pièces</span>
          </button>
        </div>

        {/* Counter cards strip */}
        <div className="grid grid-cols-2 sm:grid-cols-4 gap-3 mt-3 pt-1">
          <div className="p-2.5 rounded-lg bg-red-50/60 border border-red-100 text-xs">
            <span className="text-red-600 block text-[11px] font-medium">Manquants obligatoires</span>
            <span className="text-lg font-bold font-mono text-red-700 mt-0.5 block">
              {missingCount}
            </span>
          </div>

          <div className="p-2.5 rounded-lg bg-orange-50/60 border border-orange-100 text-xs">
            <span className="text-orange-600 block text-[11px] font-medium">Non signés</span>
            <span className="text-lg font-bold font-mono text-orange-700 mt-0.5 block">
              {unsignedCount}
            </span>
          </div>

          <div className="p-2.5 rounded-lg bg-amber-50/60 border border-amber-100 text-xs">
            <span className="text-amber-600 block text-[11px] font-medium">Expirés</span>
            <span className="text-lg font-bold font-mono text-amber-700 mt-0.5 block">
              {expiredCount}
            </span>
          </div>

          <div className="p-2.5 rounded-lg bg-yellow-50/60 border border-yellow-200 text-xs">
            <span className="text-yellow-700 block text-[11px] font-medium">Expire bientôt (≤ 30j)</span>
            <span className="text-lg font-bold font-mono text-yellow-800 mt-0.5 block">
              {expiringSoonCount}
            </span>
          </div>
        </div>
      </div>

      {/* Filter and selector row */}
      <div className="flex flex-wrap items-center justify-between gap-3 text-xs">
        <div className="flex items-center gap-2">
          <label className="text-slate-500 font-medium">Catégorie :</label>
          <select
            value={filterCategory}
            onChange={(e) => setFilterCategory(e.target.value)}
            className="px-2.5 py-1.5 bg-white border border-slate-200 rounded-lg text-slate-800"
          >
            <option value="all">Toutes les catégories</option>
            <option value="identite_juridique">Identité & Juridique</option>
            <option value="cabinet_contrat">Contrats Cabinet & Mandats</option>
            <option value="bancaire_fiscal">Bancaire & Fiscal</option>
            <option value="administratif_social">Social & RH</option>
          </select>
        </div>

        <div className="flex items-center gap-2">
          <label className="text-slate-500 font-medium">Statut :</label>
          <select
            value={filterStatus}
            onChange={(e) => setFilterStatus(e.target.value)}
            className="px-2.5 py-1.5 bg-white border border-slate-200 rounded-lg text-slate-800"
          >
            <option value="all">Tous les statuts</option>
            <option value="manquant">Manquants</option>
            <option value="non_signe">Non signés</option>
            <option value="expire">Expirés</option>
            <option value="expire_bientot">Expire bientôt</option>
            <option value="conforme">Conformes</option>
          </select>
        </div>
      </div>

      {/* Document items list table */}
      <div className="bg-white border border-slate-200 rounded-xl overflow-hidden shadow-2xs">
        <div className="overflow-x-auto">
          <table className="w-full text-left text-xs">
            <thead className="bg-[#f9fafc] border-b border-slate-200 text-slate-600 font-semibold text-[11px]">
              <tr>
                <th className="py-3 px-4">Document</th>
                <th className="py-3 px-4">Catégorie</th>
                <th className="py-3 px-4 text-center">Reçu</th>
                <th className="py-3 px-4 text-center">Signé</th>
                <th className="py-3 px-4">Échéance / Validité</th>
                <th className="py-3 px-4">Statut</th>
                <th className="py-3 px-4 text-right">Actions</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-100">
              {filteredDocs.map((doc) => {
                const days = getDaysRemaining(doc.dateExpiration);

                return (
                  <tr key={doc.id} className="hover:bg-slate-50/80 transition-colors">
                    <td className="py-3 px-4">
                      <div className="font-semibold text-slate-900">{doc.name}</div>
                      {doc.notes && (
                        <div className="text-[10px] text-slate-400 mt-0.5">{doc.notes}</div>
                      )}
                    </td>

                    <td className="py-3 px-4 text-slate-600">
                      <span className="text-[11px] px-2 py-0.5 bg-slate-100 text-slate-700 rounded font-medium">
                        {doc.categoryLabel}
                      </span>
                    </td>

                    <td className="py-3 px-4 text-center">
                      <button
                        onClick={() => handleToggleReceived(doc.id)}
                        className={`w-6 h-6 rounded inline-flex items-center justify-center font-bold text-xs transition-colors ${
                          doc.received
                            ? 'bg-emerald-600 text-white'
                            : 'border border-slate-300 text-slate-300 hover:border-slate-400'
                        }`}
                        title={doc.received ? 'Marquer comme manquant' : 'Marquer comme reçu'}
                      >
                        {doc.received ? '✓' : ''}
                      </button>
                    </td>

                    <td className="py-3 px-4 text-center">
                      {doc.signatureRequired ? (
                        <button
                          onClick={() => handleToggleSigned(doc.id)}
                          className={`w-6 h-6 rounded inline-flex items-center justify-center font-bold text-xs transition-colors ${
                            doc.signed
                              ? 'bg-indigo-600 text-white'
                              : 'border border-slate-300 text-slate-300 hover:border-slate-400'
                          }`}
                          title={doc.signed ? 'Marquer comme non signé' : 'Marquer comme signé'}
                        >
                          {doc.signed ? '✓' : ''}
                        </button>
                      ) : (
                        <span className="text-slate-300">—</span>
                      )}
                    </td>

                    <td className="py-3 px-4 font-mono text-slate-700">
                      {isIdentite(doc) || doc.dateExpiration ? (
                        <div className="space-y-1">
                          {isIdentite(doc) && (
                            <select
                              value={doc.typePiece || 'cni'}
                              onChange={(e) => patchDoc(doc.id, { typePiece: e.target.value as DocumentCheckItem['typePiece'] })}
                              className="block w-full px-1.5 py-0.5 border border-slate-200 rounded bg-white font-sans text-[11px]"
                              aria-label="Type de pièce d’identité"
                            >
                              <option value="cni">Carte d’identité</option>
                              <option value="passeport">Passeport</option>
                              <option value="titre_sejour">Titre de séjour</option>
                            </select>
                          )}
                          <input
                            type="date"
                            value={toIso(doc.dateExpiration)}
                            onChange={(e) => patchDoc(doc.id, { dateExpiration: toFr(e.target.value) })}
                            className="px-1.5 py-0.5 border border-slate-200 rounded text-[11px]"
                            aria-label={`Date d’expiration — ${doc.name}`}
                            title="Date d’expiration de la pièce (modifiable)"
                          />
                          {days !== null && (
                            <span
                              className={`block text-[10px] font-sans font-semibold ${days <= 0 ? 'text-red-700' : days <= 30 ? 'text-yellow-700' : 'text-slate-400'}`}
                            >
                              {days <= 0 ? `Expiré (${Math.abs(days)}j)` : `${days}j restants`}
                            </span>
                          )}
                          {isIdentite(doc) && !doc.dateExpiration && <span className="block text-[10px] font-sans text-amber-700">Date à saisir</span>}
                          {isIdentite(doc) && (
                            <label className="inline-flex items-center gap-1 px-1.5 py-0.5 border border-blue-200 bg-blue-50 text-blue-800 rounded font-sans text-[10px] font-semibold cursor-pointer" title="Choisissez la photo ou le PDF de la pièce : la date d’expiration est lue et reste modifiable">
                              {lecture?.docId === doc.id && lecture.busy ? 'Lecture…' : '📷 Lire sur le document'}
                              <input
                                type="file"
                                accept="image/jpeg,image/png,image/webp,application/pdf"
                                className="hidden"
                                disabled={lecture?.busy}
                                onChange={(e) => {
                                  lirePiece(doc, e.target.files?.[0]);
                                  e.target.value = '';
                                }}
                              />
                            </label>
                          )}
                          {lecture?.docId === doc.id && lecture.msg && (
                            <span className={`block text-[10px] font-sans max-w-[220px] ${lecture.ok ? 'text-emerald-700' : 'text-red-700'}`}>{lecture.msg}</span>
                          )}
                        </div>
                      ) : (
                        <span className="text-slate-400 text-[11px]">Non soumis</span>
                      )}
                    </td>

                    <td className="py-3 px-4">
                      {doc.status === 'conforme' && (
                        <span className="inline-flex items-center gap-1 text-[11px] font-semibold text-emerald-700 bg-emerald-50 px-2 py-0.5 rounded border border-emerald-200">
                          <CheckCircle className="w-3 h-3 text-emerald-600" /> Conforme
                        </span>
                      )}
                      {doc.status === 'manquant' && (
                        <span className="inline-flex items-center gap-1 text-[11px] font-semibold text-red-700 bg-red-50 px-2 py-0.5 rounded border border-red-200">
                          <AlertTriangle className="w-3 h-3 text-red-600" /> Manquant
                        </span>
                      )}
                      {doc.status === 'non_signe' && (
                        <span className="inline-flex items-center gap-1 text-[11px] font-semibold text-orange-700 bg-orange-50 px-2 py-0.5 rounded border border-orange-200">
                          <Clock className="w-3 h-3 text-orange-600" /> Non signé
                        </span>
                      )}
                      {doc.status === 'expire' && (
                        <span className="inline-flex items-center gap-1 text-[11px] font-semibold text-red-800 bg-red-100 px-2 py-0.5 rounded border border-red-300">
                          <AlertTriangle className="w-3 h-3 text-red-700" /> Expiré
                        </span>
                      )}
                      {doc.status === 'expire_bientot' && (
                        <span className="inline-flex items-center gap-1 text-[11px] font-semibold text-amber-800 bg-amber-50 px-2 py-0.5 rounded border border-amber-300">
                          <Clock className="w-3 h-3 text-amber-600" /> Expire bientôt
                        </span>
                      )}
                    </td>

                    <td className="py-3 px-4 text-right">
                      <button
                        onClick={() => setEditingDoc({ ...doc })}
                        className="px-2 py-1 text-slate-600 hover:text-blue-600 hover:bg-slate-100 rounded text-[11px] font-medium"
                      >
                        Gérer
                      </button>
                    </td>
                  </tr>
                );
              })}
            </tbody>
          </table>
        </div>
      </div>

      {/* Edit modal for single document */}
      {editingDoc && (
        <div className="fixed inset-0 z-50 bg-slate-900/50 backdrop-blur-xs flex items-center justify-center p-4">
          <div className="bg-white rounded-xl shadow-xl max-w-md w-full p-6 space-y-4">
            <h3 className="text-base font-bold text-slate-900">
              Contrôle documentaire : {editingDoc.name}
            </h3>

            <div className="space-y-3 text-xs">
              <div className="flex items-center justify-between p-3 bg-slate-50 border border-slate-200 rounded">
                <label className="text-slate-700 font-semibold">Document reçu</label>
                <input
                  type="checkbox"
                  checked={editingDoc.received}
                  onChange={(e) =>
                    setEditingDoc({
                      ...editingDoc,
                      received: e.target.checked,
                      dateReception: e.target.checked
                        ? new Date().toLocaleDateString('fr-FR')
                        : undefined,
                    })
                  }
                  className="rounded text-blue-600"
                />
              </div>

              {editingDoc.signatureRequired && (
                <div className="flex items-center justify-between p-3 bg-slate-50 border border-slate-200 rounded">
                  <label className="text-slate-700 font-semibold">Signature vérifiée</label>
                  <input
                    type="checkbox"
                    checked={editingDoc.signed}
                    onChange={(e) =>
                      setEditingDoc({
                        ...editingDoc,
                        signed: e.target.checked,
                        dateSignature: e.target.checked
                          ? new Date().toLocaleDateString('fr-FR')
                          : undefined,
                      })
                    }
                    className="rounded text-blue-600"
                  />
                </div>
              )}

              <div>
                <label className="text-slate-500 block mb-1">
                  Date d'expiration effective (JJ/MM/AAAA)
                </label>
                <input
                  type="text"
                  value={editingDoc.dateExpiration || ''}
                  onChange={(e) =>
                    setEditingDoc({ ...editingDoc, dateExpiration: e.target.value })
                  }
                  placeholder="Ex : 12/04/2026"
                  className="w-full px-3 py-1.5 border border-slate-200 rounded font-mono text-slate-800"
                />
                <span className="text-[10px] text-slate-400 mt-1 block">
                  Permet de distinguer la date imprimée de la validité réelle.
                </span>
              </div>

              <div>
                <label className="text-slate-500 block mb-1">Commentaire / Emplacement GED</label>
                <input
                  type="text"
                  value={editingDoc.notes || ''}
                  onChange={(e) =>
                    setEditingDoc({ ...editingDoc, notes: e.target.value })
                  }
                  placeholder="Ex : Classé dans NAS / 01_JURIDIQUE"
                  className="w-full px-3 py-1.5 border border-slate-200 rounded text-slate-800"
                />
              </div>
            </div>

            <div className="flex justify-end gap-2 pt-2 border-t border-slate-100">
              <button
                onClick={() => setEditingDoc(null)}
                className="px-3 py-1.5 text-xs text-slate-600 hover:bg-slate-100 rounded"
              >
                Annuler
              </button>
              <button
                onClick={handleSaveDocEdit}
                className="px-4 py-1.5 text-xs font-semibold text-white bg-blue-600 hover:bg-blue-700 rounded shadow-xs"
              >
                Enregistrer
              </button>
            </div>
          </div>
        </div>
      )}

      {/* Email Generator Modal */}
      {showEmailModal && (
        <div className="fixed inset-0 z-50 bg-slate-900/50 backdrop-blur-xs flex items-center justify-center p-4">
          <div className="bg-white rounded-xl shadow-xl max-w-2xl w-full p-6 space-y-4">
            <div className="flex items-center justify-between border-b border-slate-200 pb-3">
              <div>
                <h3 className="text-base font-bold text-slate-900">
                  E-mail type de demande de pièces manquantes
                </h3>
                <p className="text-xs text-slate-500">
                  Modèle structuré par partie comptable/juridique et sociale pour {client.forme} {client.raisonSociale}.
                </p>
              </div>

              <div className="flex items-center gap-2">
                <button
                  onClick={handleCopyEmail}
                  className="flex items-center gap-1.5 px-3 py-1.5 bg-blue-600 text-white rounded text-xs font-semibold hover:bg-blue-700"
                >
                  <Copy className="w-3.5 h-3.5" />
                  <span>{copied ? 'Copié !' : 'Copier l\'e-mail'}</span>
                </button>
                <button
                  onClick={() => setShowEmailModal(false)}
                  className="px-3 py-1.5 text-xs text-slate-600 hover:bg-slate-100 rounded"
                >
                  Fermer
                </button>
              </div>
            </div>

            <div className="bg-slate-50 p-4 border border-slate-200 rounded-lg">
              <textarea
                value={emailText}
                onChange={(e) => setEmailText(e.target.value)}
                rows={16}
                className="w-full bg-transparent font-sans text-xs text-slate-800 leading-relaxed border-none focus:outline-none resize-y"
              />
            </div>

            <div className="flex justify-between items-center text-xs text-slate-500">
              <span>
                Destinataire : <strong>{client.repMail || 'Non renseigné'}</strong>
              </span>
              <button
                onClick={async () => {
                  const me = getServerIdentity();
                  const profile =
                    getStoredTeamList().find((u) => u.id === me?.profileId) || USERS_LIST.find((u) => u.id === me?.profileId);
                  try {
                    const result = await sendCabinetEmail({
                      recipient: client.repMail || '',
                      subject: `Pièces manquantes - Q3 Expertise - ${client.forme} ${client.raisonSociale}`,
                      body: emailText,
                      senderName: profile ? `${profile.prenom} ${profile.nom}` : me?.login || 'Q3 Expertise',
                      senderTitle: profile?.titre || profile?.roleLabel || '',
                      senderEmail: profile?.email || me?.login || '',
                      senderPhone: profile?.tel || '',
                    });
                    if (result === 'sent') alert(`E-mail envoyé à ${client.repMail}`);
                  } catch (err: any) {
                    alert(`L'e-mail n'a pas été envoyé : ${err.message}`);
                  }
                }}
                className="text-blue-600 hover:underline font-semibold flex items-center gap-1"
              >
                <Send className="w-3.5 h-3.5" /> {isOutlookSendConfigured() ? 'Envoyer le mail' : 'Ouvrir dans Outlook'}
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
};
