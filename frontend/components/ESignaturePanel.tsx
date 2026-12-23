import React, { useEffect, useMemo, useRef, useState } from 'react';
import { Eye, FileUp, Loader2, PenLine, RefreshCw, Send } from 'lucide-react';
import { ProspectClient, SignatureState, SignatureStatut } from '../types';
import { buildLmValues, buildSocialValues, structuresOf } from '../utils/lmValues';
import { getStoredTeamList } from '../utils/userSession';
import { getStoredAdvancedSettings } from '../utils/cabinetSettingsStorage';
import { uploadClientFile } from '../utils/filesApi';
import { apiJson as api } from '../serverSync';
import { fetchLmTypes, lmTypeFor } from '../utils/lmTypes';

export const SIGNATURE_STATUTS: Record<SignatureStatut, { label: string; cls: string }> = {
  brouillon: { label: 'Brouillon', cls: 'bg-slate-100 text-slate-700' },
  envoyee: { label: 'Envoyée', cls: 'bg-blue-100 text-blue-800' },
  en_attente: { label: 'En attente de signature', cls: 'bg-amber-100 text-amber-800' },
  signee: { label: 'Signée', cls: 'bg-emerald-100 text-emerald-800' },
  refusee: { label: 'Refusée par le signataire', cls: 'bg-rose-100 text-rose-800' },
  expiree: { label: 'Expirée', cls: 'bg-rose-100 text-rose-800' },
  erreur: { label: 'Erreur', cls: 'bg-rose-100 text-rose-800' },
};

interface Props {
  client: ProspectClient;
  /** Informations manquantes : l'envoi est bloqué tant qu'il en reste */
  missing: string[];
  onUpdate: (c: ProspectClient) => void;
  /** Appelé quand la signature est effective (Yousign « signé » ou PDF signé déposé) */
  onSigned: (signedAtIso: string, latest: ProspectClient) => void;
}


/**
 * Envoi de la lettre de mission en signature électronique.
 * Yousign : envoi, suivi du statut et récupération du document signé + preuve par l'API (côté serveur).
 * Jesignexpert : pas d'API publique, circuit manuel guidé (PDF à signer, puis dépôt du PDF signé).
 */
export const ESignaturePanel: React.FC<Props> = ({ client, missing, onUpdate, onSigned }) => {
  const team = useMemo(() => getStoredTeamList(), []);
  const st = structuresOf(client);
  const templateId = st.compta ? 'lettre-de-mission' : 'contrat-social';
  const values = useMemo(
    () => (templateId === 'contrat-social' ? buildSocialValues(client, team, getStoredAdvancedSettings().socialEmail || undefined) : buildLmValues(client, team)),
    [client, team, templateId],
  );
  const folder = templateId === 'contrat-social' ? 'S_CONTRAT' : '0_A';
  const sig: SignatureState | undefined = client.signature;
  const [yousign, setYousign] = useState<{ configured: boolean; env: string } | null>(null);
  const [provider, setProvider] = useState<'yousign' | 'manuel'>(sig?.fournisseur || 'yousign');
  const [signers, setSigners] = useState([{ firstName: client.repPrenom || '', lastName: client.repNom || '', email: client.repMail || '' }]);
  const [otp, setOtp] = useState(true);
  const [busy, setBusy] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [previewUrl, setPreviewUrl] = useState<string | null>(null);
  const fileInput = useRef<HTMLInputElement>(null);
  const latest = useRef(client);
  latest.current = client;
  const [lmTypeId, setLmTypeId] = useState<string | undefined>(client.lmType);
  useEffect(() => {
    fetchLmTypes().then((types) => setLmTypeId(lmTypeFor(client, types)?.id)).catch(() => undefined);
  }, [client.lmType, client.tva]);

  useEffect(() => {
    fetch('/api/esign/status', { credentials: 'same-origin' })
      .then((r) => r.json())
      .then((d) => {
        setYousign(d.yousign);
        if (!d.yousign?.configured && !sig) setProvider('manuel');
      })
      .catch(() => setYousign(null));
  }, []);

  const setSig = (patch: Partial<SignatureState>, log?: string) => {
    const cur = latest.current;
    const next: ProspectClient = {
      ...cur,
      signature: { ...(cur.signature || { statut: 'brouillon', fournisseur: provider }), ...patch, majAt: new Date().toISOString() },
      historique: log ? [...(cur.historique || []), { at: new Date().toLocaleString('fr-FR'), msg: log }] : cur.historique,
    };
    latest.current = next;
    onUpdate(next);
    return next;
  };

  const preview = async () => {
    setBusy('preview');
    setError(null);
    try {
      const res = await fetch(`/api/documents/${client.id}/${templateId}?format=pdf&preview=1`, {
        method: 'POST',
        credentials: 'same-origin',
        headers: { 'Content-Type': 'application/json', 'X-Q3-Request': '1' },
        body: JSON.stringify({ values, taches: client.lmTaches || {}, lmType: lmTypeId }),
      });
      if (!res.ok) throw new Error((await res.json().catch(() => ({}))).error || `Erreur ${res.status}`);
      setPreviewUrl(URL.createObjectURL(await res.blob()));
    } catch (e: any) {
      setError(`Aperçu impossible : ${e.message}`);
    } finally {
      setBusy(null);
    }
  };

  const sendYousign = async () => {
    setError(null);
    if (missing.length) return setError(`Complétez d’abord : ${missing.join(', ')}.`);
    if (signers.some((s) => !s.firstName.trim() || !s.lastName.trim() || !/^[^@\s]+@[^@\s]+\.[^@\s]+$/.test(s.email))) {
      return setError('Chaque signataire doit avoir un prénom, un nom et un e-mail valide.');
    }
    if (!window.confirm(`Envoyer la lettre de mission en signature à :\n${signers.map((s) => `- ${s.firstName} ${s.lastName} <${s.email}>`).join('\n')}\n\nYousign enverra l'e-mail de signature.`)) return;
    setBusy('send');
    try {
      const d = await api(`/api/esign/${client.id}/send`, { method: 'POST', body: JSON.stringify({ templateId, values, signers, otp, taches: client.lmTaches || {}, lmType: lmTypeId }) });
      setSig(
        {
          statut: d.statut === 'brouillon' ? 'brouillon' : 'en_attente',
          fournisseur: 'yousign',
          requestId: d.requestId,
          document: d.document,
          signataires: signers.map((s) => ({ nom: `${s.firstName} ${s.lastName}`, email: s.email })),
          envoyeeAt: new Date().toISOString(),
          erreur: undefined,
        },
        `Lettre de mission envoyée en signature (Yousign) à ${signers.map((s) => s.email).join(', ')}`,
      );
    } catch (e: any) {
      setSig({ statut: 'erreur', fournisseur: 'yousign', erreur: e.message });
      setError(e.message);
    } finally {
      setBusy(null);
    }
  };

  const refresh = async () => {
    if (!sig?.requestId) return;
    setBusy('refresh');
    setError(null);
    try {
      const d = await api(`/api/esign/${client.id}/${sig.requestId}?folder=${folder}`);
      const signed = d.statut === 'signee';
      const next = setSig(
        { statut: d.statut, signeeAt: signed ? new Date().toISOString() : sig.signeeAt, fichierSigne: d.fichierSigne || sig.fichierSigne, preuve: d.preuve || sig.preuve, erreur: undefined },
        signed && sig.statut !== 'signee' ? `Lettre de mission signée (Yousign) — document signé et preuve rangés dans la GED` : undefined,
      );
      if (signed && sig.statut !== 'signee') onSigned(new Date().toISOString(), next);
    } catch (e: any) {
      setError(e.message);
    } finally {
      setBusy(null);
    }
  };

  // Statut rafraîchi à l'ouverture tant que la signature est en cours
  useEffect(() => {
    if (sig?.fournisseur === 'yousign' && sig.requestId && (sig.statut === 'en_attente' || sig.statut === 'envoyee') && yousign?.configured) refresh();
  }, [yousign?.configured]);

  const uploadSigned = async (file: File) => {
    const ext = (file.name.match(/\.(pdf|jpe?g|png)$/i)?.[1] || '').toLowerCase();
    if (!ext) return setError('Déposez la lettre signée en PDF (ou une photo JPG / PNG du papier signé).');
    setBusy('upload');
    setError(null);
    try {
      const name = await uploadClientFile(client.id, folder, file, `Lettre de mission signée ${new Date().toISOString().slice(0, 10)}.${ext}`);
      const now = new Date().toISOString();
      const next = setSig({ statut: 'signee', fournisseur: 'manuel', fichierSigne: name, signeeAt: now }, `Lettre de mission signée déposée dans la GED : ${name}`);
      onSigned(now, next);
    } catch (e: any) {
      setError(`Dépôt impossible : ${e.message}`);
    } finally {
      setBusy(null);
    }
  };

  const meta = sig ? SIGNATURE_STATUTS[sig.statut] : SIGNATURE_STATUTS.brouillon;

  return (
    <div className="space-y-2.5">
      <div className="flex flex-wrap items-center gap-2">
        <span className={`px-2 py-0.5 rounded-full font-bold ${meta.cls}`}>{meta.label}</span>
        {sig?.envoyeeAt && <span className="text-slate-500">envoyée le {new Date(sig.envoyeeAt).toLocaleDateString('fr-FR')}</span>}
        {sig?.fichierSigne && <span className="text-emerald-700 font-semibold">Document signé : {sig.fichierSigne}</span>}
        {sig?.preuve && <span className="text-emerald-700">· Preuve : {sig.preuve}</span>}
      </div>

      {missing.length > 0 && <p className="text-amber-800 font-semibold">Envoi bloqué : informations manquantes ({missing.join(', ')}).</p>}

      <div className="flex flex-wrap items-center gap-3">
        <span className="font-semibold">Circuit :</span>
        <label className="flex items-center gap-1">
          <input type="radio" checked={provider === 'yousign'} onChange={() => setProvider('yousign')} disabled={!yousign?.configured} />
          Yousign {yousign?.configured ? `(${yousign.env === 'production' ? 'production' : 'sandbox de test'})` : '(non configuré sur le serveur)'}
        </label>
        <label className="flex items-center gap-1">
          <input type="radio" checked={provider === 'manuel'} onChange={() => setProvider('manuel')} />
          Jesignexpert (circuit manuel)
        </label>
        <button onClick={preview} disabled={busy !== null} className="px-2.5 py-1.5 border border-slate-300 rounded-lg font-bold flex items-center gap-1 disabled:opacity-50">
          {busy === 'preview' ? <Loader2 className="w-3.5 h-3.5 animate-spin" /> : <Eye className="w-3.5 h-3.5" />} Prévisualiser le document final
        </button>
      </div>

      {provider === 'yousign' && sig?.statut !== 'signee' && (
        <div className="p-3 rounded-xl border border-slate-200 bg-slate-50 space-y-2">
          {!sig?.requestId || ['erreur', 'refusee', 'expiree'].includes(sig.statut) ? (
            <>
              <div className="font-semibold">Signataires</div>
              {signers.map((s, i) => (
                <div key={i} className="flex flex-wrap gap-1.5">
                  <input value={s.firstName} onChange={(e) => setSigners(signers.map((x, j) => (j === i ? { ...x, firstName: e.target.value } : x)))} placeholder="Prénom" className="p-1.5 border border-slate-300 rounded w-32" />
                  <input value={s.lastName} onChange={(e) => setSigners(signers.map((x, j) => (j === i ? { ...x, lastName: e.target.value } : x)))} placeholder="Nom" className="p-1.5 border border-slate-300 rounded w-32" />
                  <input value={s.email} onChange={(e) => setSigners(signers.map((x, j) => (j === i ? { ...x, email: e.target.value.trim() } : x)))} placeholder="E-mail" className="p-1.5 border border-slate-300 rounded w-56" />
                  {signers.length > 1 && (
                    <button onClick={() => setSigners(signers.filter((_, j) => j !== i))} className="text-rose-600 px-1" aria-label="Retirer ce signataire">
                      ✕
                    </button>
                  )}
                </div>
              ))}
              <div className="flex flex-wrap items-center gap-3">
                {signers.length < 4 && (
                  <button onClick={() => setSigners([...signers, { firstName: '', lastName: '', email: '' }])} className="text-blue-700 underline">
                    + ajouter un signataire (associé, expert-comptable…)
                  </button>
                )}
                <label className="flex items-center gap-1">
                  <input type="checkbox" checked={otp} onChange={(e) => setOtp(e.target.checked)} /> Code de vérification par e-mail
                </label>
              </div>
              <button onClick={sendYousign} disabled={busy !== null || missing.length > 0 || !yousign?.configured} className="px-3 py-2 bg-indigo-600 text-white font-bold rounded-lg flex items-center gap-1.5 disabled:opacity-50">
                {busy === 'send' ? <Loader2 className="w-4 h-4 animate-spin" /> : <Send className="w-4 h-4" />} Envoyer en signature électronique
              </button>
            </>
          ) : (
            <div className="flex flex-wrap items-center gap-2">
              <span>Demande Yousign en cours pour {sig.signataires?.map((s) => s.email).join(', ')}.</span>
              <button onClick={refresh} disabled={busy !== null} className="px-2.5 py-1.5 border border-slate-300 rounded-lg font-bold flex items-center gap-1 disabled:opacity-50">
                {busy === 'refresh' ? <Loader2 className="w-3.5 h-3.5 animate-spin" /> : <RefreshCw className="w-3.5 h-3.5" />} Actualiser le statut
              </button>
            </div>
          )}
        </div>
      )}

      {provider === 'manuel' && sig?.statut !== 'signee' && (
        <div className="p-3 rounded-xl border border-slate-200 bg-slate-50 space-y-2">
          <ol className="list-decimal ml-5 space-y-1 text-slate-700">
            <li>Prévisualisez puis téléchargez le PDF final (bouton ci-dessus, ou « Mandats & LM › PDF »).</li>
            <li>
              Déposez-le dans <strong>Jesignexpert</strong> et lancez la signature (Jesignexpert ne propose pas d’API publique : cette étape se fait sur sa plateforme).
            </li>
            <li>Une fois signé, déposez le PDF signé avec le bouton vert ci-dessous : il est rangé dans la GED et la lettre passe au statut « signée ».</li>
          </ol>
          <div className="flex flex-wrap gap-2">
            {sig?.statut !== 'en_attente' && (
              <button onClick={() => setSig({ statut: 'en_attente', fournisseur: 'manuel', envoyeeAt: new Date().toISOString() }, 'Lettre de mission envoyée en signature via Jesignexpert')} className="px-2.5 py-1.5 border border-slate-300 rounded-lg font-bold flex items-center gap-1">
                <PenLine className="w-3.5 h-3.5" /> Noter l’envoi dans Jesignexpert
              </button>
            )}
          </div>
        </div>
      )}

      {sig?.statut !== 'signee' && (
        <div className="p-3 rounded-xl border border-emerald-200 bg-emerald-50 flex flex-wrap items-center gap-2">
          <span className="font-semibold">Lettre déjà signée (papier, e-mail, Jesignexpert…) ?</span>
          <input ref={fileInput} type="file" accept="application/pdf,.pdf,image/jpeg,image/png,.jpg,.jpeg,.png" className="hidden" onChange={(e) => e.target.files?.[0] && uploadSigned(e.target.files[0])} />
          <button onClick={() => fileInput.current?.click()} disabled={busy !== null} className="px-3 py-1.5 bg-emerald-600 text-white rounded-lg font-bold flex items-center gap-1 disabled:opacity-50">
            {busy === 'upload' ? <Loader2 className="w-3.5 h-3.5 animate-spin" /> : <FileUp className="w-3.5 h-3.5" />} Déposer la lettre signée (PDF ou photo)
          </button>
          <span className="text-slate-600">Rangée dans la GED du dossier, puis passage à l’étape suivante.</span>
        </div>
      )}

      {error && (
        <p role="alert" className="text-rose-700 font-semibold">
          {error}
        </p>
      )}

      {previewUrl && (
        <div className="fixed inset-0 z-50 bg-black/70 flex flex-col p-2 sm:p-6" role="dialog" aria-label="Aperçu du document final">
          <div className="bg-white rounded-t-xl px-4 py-2.5 flex flex-wrap items-center justify-between gap-2">
            <span className="font-bold">Document final envoyé en signature</span>
            <div className="flex gap-2">
              <a href={previewUrl} download={`Lettre de mission ${client.raisonSociale || ''}.pdf`} className="px-3 py-1.5 rounded-lg border border-slate-300 font-bold">
                Télécharger le PDF
              </a>
              <button
                onClick={() => {
                  URL.revokeObjectURL(previewUrl);
                  setPreviewUrl(null);
                }}
                className="px-3 py-1.5 rounded-lg bg-slate-800 text-white font-bold"
              >
                Fermer
              </button>
            </div>
          </div>
          <iframe title="Aperçu du document final" src={previewUrl} className="flex-1 w-full bg-slate-200 rounded-b-xl" />
        </div>
      )}
    </div>
  );
};
