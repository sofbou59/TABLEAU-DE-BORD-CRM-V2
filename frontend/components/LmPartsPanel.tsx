import React, { useEffect, useState } from 'react';
import { AlertTriangle, Eye, FileDown, Loader2, RefreshCw, Send } from 'lucide-react';
import { EnvoiPartie, LmPartId, ProspectClient } from '../types';
import { checkInpiValidity } from '../utils/calculations';
import { FILES_UPDATED_EVENT } from '../utils/filesApi';
import { SIGNATURE_STATUTS } from './ESignaturePanel';

const PARTS: { id: LmPartId; label: string; hint: string }[] = [
  { id: 'lm', label: 'Lettre de mission', hint: 'avec l’annexe 1 (répartition des travaux)' },
  { id: 'cg', label: 'Conditions générales', hint: 'annexe 2' },
  { id: 'tdfc', label: 'Mandat TDFC', hint: 'annexe 3' },
  { id: 'sepa', label: 'Mandat SEPA', hint: 'annexe 4 — à renvoyer après un changement de banque' },
  { id: 'inpi', label: 'Mandat INPI', hint: 'annexe 5 — à renouveler' },
];
const ALL = PARTS.map((p) => p.id);
const labelOf = (parts: LmPartId[]) => (parts.length === ALL.length ? 'Lettre de mission complète' : parts.map((id) => PARTS.find((p) => p.id === id)!.label).join(' + '));

interface Props {
  client: ProspectClient;
  values: Record<string, string>;
  lmTypeId?: string;
  onUpdateClient?: (c: ProspectClient) => void;
}

const isoToday = () => new Date().toISOString().slice(0, 10);
const fr = (d?: string) => (!d ? '—' : d.includes('/') ? d : new Date(d.slice(0, 10) + 'T12:00:00').toLocaleDateString('fr-FR'));
const isoOf = (d?: string) => {
  if (!d) return '';
  const m = /^(\d{2})\/(\d{2})\/(\d{4})$/.exec(d);
  return m ? `${m[3]}-${m[2]}-${m[1]}` : d.slice(0, 10);
};

/**
 * Lettre de mission du cabinet (un seul fichier Word, publipostage) générée en entier ou par parties :
 * chaque mandat peut être produit et envoyé en signature seul (ex. mandat INPI à renouveler, mandat SEPA
 * après un changement de banque). Les paragraphes du Word sont repris tels quels.
 */
export const LmPartsPanel: React.FC<Props> = ({ client, values, lmTypeId, onUpdateClient }) => {
  const [parts, setParts] = useState<LmPartId[]>(ALL);
  const [present, setPresent] = useState<Record<string, boolean> | null>(null);
  const [busy, setBusy] = useState<string | null>(null);
  const [msg, setMsg] = useState<string | null>(null);
  const [yousign, setYousign] = useState<boolean>(false);
  const [signer, setSigner] = useState({ firstName: client.repPrenom || '', lastName: client.repNom || '', email: client.repMail || '' });
  const [otp, setOtp] = useState(true);

  useEffect(() => {
    fetch(`/api/documents/lm-parts?type=${encodeURIComponent(lmTypeId || 'standard')}`, { credentials: 'same-origin' })
      .then((r) => r.json())
      .then((d) => setPresent(Object.fromEntries((d.parts || []).map((p: any) => [p.id, p.present]))))
      .catch(() => setPresent(null));
  }, [lmTypeId]);
  useEffect(() => {
    fetch('/api/esign/status', { credentials: 'same-origin' })
      .then((r) => r.json())
      .then((d) => setYousign(Boolean(d.yousign?.configured)))
      .catch(() => setYousign(false));
  }, []);

  const update = (patch: Partial<ProspectClient>) => onUpdateClient?.({ ...client, ...patch });
  const toggle = (id: LmPartId) => setParts((cur) => (cur.includes(id) ? cur.filter((x) => x !== id) : ALL.filter((x) => x === id || cur.includes(x))));
  const seule = parts.length > 0 && !parts.includes('lm');

  const request = async (format: 'pdf' | 'docx', preview: boolean) => {
    const q = [format === 'pdf' ? 'format=pdf' : '', preview ? 'preview=1' : ''].filter(Boolean).join('&');
    const res = await fetch(`/api/documents/${client.id}/lettre-de-mission${q ? `?${q}` : ''}`, {
      method: 'POST',
      credentials: 'same-origin',
      headers: { 'Content-Type': 'application/json', 'X-Q3-Request': '1' },
      body: JSON.stringify({ values, taches: client.lmTaches || {}, lmType: lmTypeId, parties: parts }),
    });
    if (!res.ok) throw new Error((await res.json().catch(() => ({}))).error || `Erreur ${res.status}`);
    return res;
  };

  const run = async (key: string, fn: () => Promise<void>) => {
    if (!parts.length) return setMsg('✗ Cochez au moins une partie.');
    setBusy(key);
    setMsg(null);
    try {
      await fn();
    } catch (e: any) {
      setMsg(`✗ ${e.message}`);
    } finally {
      setBusy(null);
    }
  };

  const preview = () =>
    run('preview', async () => {
      const res = await request('pdf', true);
      const url = URL.createObjectURL(await res.blob());
      window.open(url, '_blank', 'noopener');
      setTimeout(() => URL.revokeObjectURL(url), 60_000);
    });

  const download = (format: 'pdf' | 'docx') =>
    run(format, async () => {
      const res = await request(format, false);
      const name = decodeURIComponent(res.headers.get('x-file-name') || `${labelOf(parts)}.${format}`);
      const url = URL.createObjectURL(await res.blob());
      const a = document.createElement('a');
      a.href = url;
      a.download = name;
      document.body.appendChild(a);
      a.click();
      a.remove();
      URL.revokeObjectURL(url);
      window.dispatchEvent(new CustomEvent(FILES_UPDATED_EVENT, { detail: { clientId: client.id } }));
      const empty = (res.headers.get('x-missing-fields') || '').split(',').filter(Boolean);
      setMsg(`✓ ${name} généré et rangé dans le dossier client (A - Définition, organisation et suivi de la mission).${empty.length ? ` Champs restés vides : ${empty.join(', ')}.` : ''}`);
    });

  const send = () =>
    run('send', async () => {
      if (!signer.firstName.trim() || !signer.lastName.trim() || !/^[^@\s]+@[^@\s]+\.[^@\s]+$/.test(signer.email)) throw new Error('Signataire : prénom, nom et e-mail valide obligatoires.');
      const label = labelOf(parts);
      if (!window.confirm(`Envoyer « ${label} » en signature (Yousign) à ${signer.firstName} ${signer.lastName} <${signer.email}> ?`)) return;
      const res = await fetch(`/api/esign/${client.id}/send`, {
        method: 'POST',
        credentials: 'same-origin',
        headers: { 'Content-Type': 'application/json', 'X-Q3-Request': '1' },
        body: JSON.stringify({ templateId: 'lettre-de-mission', values, signers: [signer], otp, taches: client.lmTaches || {}, lmType: lmTypeId, parties: parts }),
      });
      const d = await res.json().catch(() => ({}));
      if (!res.ok) throw new Error(d.error || `Erreur ${res.status}`);
      const envoi: EnvoiPartie = {
        requestId: d.requestId,
        parts: [...parts],
        libelle: label,
        document: d.document,
        envoyeAt: new Date().toISOString(),
        par: '',
        statut: d.statut === 'brouillon' ? 'brouillon' : 'en_attente',
      };
      update({
        envoisParties: [envoi, ...(client.envoisParties || [])].slice(0, 30),
        historique: [...(client.historique || []), { at: new Date().toLocaleString('fr-FR'), msg: `${label} envoyé en signature (Yousign) à ${signer.email}` }],
      });
      window.dispatchEvent(new CustomEvent(FILES_UPDATED_EVENT, { detail: { clientId: client.id } }));
      setMsg(`✓ « ${label} » envoyé à Yousign (demande ${d.requestId}). Yousign envoie l’e-mail de signature.`);
    });

  /** Statut réel chez Yousign ; une fois signé, le document est rangé dans la GED et les dates des mandats sont mises à jour. */
  const refresh = (e: EnvoiPartie) =>
    run(`refresh-${e.requestId}`, async () => {
      const res = await fetch(`/api/esign/${client.id}/${e.requestId}?folder=0_A&libelle=${encodeURIComponent(e.libelle)}`, { credentials: 'same-origin' });
      const d = await res.json().catch(() => ({}));
      if (!res.ok) throw new Error(d.error || `Erreur ${res.status}`);
      const signed = d.statut === 'signee' && e.statut !== 'signee';
      const today = isoToday();
      const next: EnvoiPartie = { ...e, statut: d.statut, fichierSigne: d.fichierSigne || e.fichierSigne, signeAt: signed ? new Date().toISOString() : e.signeAt };
      const patch: Partial<ProspectClient> = { envoisParties: (client.envoisParties || []).map((x) => (x.requestId === e.requestId ? next : x)) };
      if (signed) {
        if (e.parts.includes('inpi')) patch.dateMandatInpi = today;
        if (e.parts.includes('tdfc')) patch.dateMandatTdfc = today;
        if (e.parts.includes('sepa')) {
          patch.dateMandatSepa = today;
          patch.lastIbanSepa = client.iban;
          patch.sepaRegeneratedCount = (client.sepaRegeneratedCount || 0) + (client.lastIbanSepa ? 1 : 0);
        }
        patch.historique = [...(client.historique || []), { at: new Date().toLocaleString('fr-FR'), msg: `${e.libelle} signé (Yousign) — document rangé dans la GED` }];
        window.dispatchEvent(new CustomEvent(FILES_UPDATED_EVENT, { detail: { clientId: client.id } }));
      }
      update(patch);
      setMsg(`${d.statut === 'signee' ? '✓' : 'ℹ'} ${e.libelle} : ${SIGNATURE_STATUTS[d.statut as keyof typeof SIGNATURE_STATUTS]?.label || d.statut}${d.fichierSigne ? ` — ${d.fichierSigne}` : ''}`);
    });

  const inpi = checkInpiValidity(client.dateMandatInpi, client.inpiValiditeMois);
  const ribChange = Boolean(client.lastIbanSepa && client.iban && client.lastIbanSepa.replace(/\s/g, '').toUpperCase() !== client.iban.replace(/\s/g, '').toUpperCase());

  return (
    <div className="p-3 rounded-xl border border-blue-200 bg-blue-50 space-y-3">
      <div>
        <div className="font-bold text-blue-900">Lettre de mission, conditions générales et mandats (un seul modèle Word, publipostage BDD)</div>
        <div className="text-[11px] text-blue-800/80">Cochez ce qu’il faut produire : tout, ou une seule partie. Les pages sont reprises telles quelles du fichier Word du cabinet.</div>
      </div>

      <div className="flex flex-wrap gap-x-4 gap-y-1.5">
        <label className="flex items-center gap-1.5 font-bold">
          <input type="checkbox" checked={parts.length === ALL.length} onChange={(e) => setParts(e.target.checked ? ALL : [])} /> Tout
        </label>
        {PARTS.map((p) => (
          <label key={p.id} className={`flex items-center gap-1.5 ${present && present[p.id] === false ? 'text-rose-700' : ''}`} title={p.hint}>
            <input type="checkbox" checked={parts.includes(p.id)} onChange={() => toggle(p.id)} disabled={present?.[p.id] === false} />
            {p.label}
            {present && present[p.id] === false && ' (absent du modèle)'}
          </label>
        ))}
      </div>
      <div className="flex flex-wrap gap-1.5">
        <button onClick={() => setParts(['inpi'])} className="px-2 py-1 rounded-lg border border-blue-300 bg-white text-blue-900 font-semibold">Mandat INPI seul</button>
        <button onClick={() => setParts(['sepa'])} className="px-2 py-1 rounded-lg border border-blue-300 bg-white text-blue-900 font-semibold">Mandat SEPA seul</button>
        <button onClick={() => setParts(['tdfc'])} className="px-2 py-1 rounded-lg border border-blue-300 bg-white text-blue-900 font-semibold">Mandat TDFC seul</button>
        <button onClick={() => setParts(['tdfc', 'sepa', 'inpi'])} className="px-2 py-1 rounded-lg border border-blue-300 bg-white text-blue-900 font-semibold">Les 3 mandats</button>
      </div>
      {seule && <p className="text-[11px] text-blue-900">Envoyé sans la lettre : les mandats sont datés du jour ({new Date().toLocaleDateString('fr-FR')}).</p>}

      <div className="flex flex-wrap gap-1.5">
        <button onClick={preview} disabled={busy !== null} className="px-2.5 py-1.5 rounded-lg bg-blue-700 text-white font-bold flex items-center gap-1 disabled:opacity-60">
          {busy === 'preview' ? <Loader2 className="w-3.5 h-3.5 animate-spin" /> : <Eye className="w-3.5 h-3.5" />} Aperçu PDF
        </button>
        <button onClick={() => download('pdf')} disabled={busy !== null} className="px-2.5 py-1.5 rounded-lg bg-white border border-blue-300 text-blue-900 font-bold flex items-center gap-1 disabled:opacity-60">
          {busy === 'pdf' ? <Loader2 className="w-3.5 h-3.5 animate-spin" /> : <FileDown className="w-3.5 h-3.5" />} PDF
        </button>
        <button onClick={() => download('docx')} disabled={busy !== null} className="px-2.5 py-1.5 rounded-lg bg-white border border-blue-300 text-blue-900 font-semibold flex items-center gap-1 disabled:opacity-60">
          {busy === 'docx' ? <Loader2 className="w-3.5 h-3.5 animate-spin" /> : <FileDown className="w-3.5 h-3.5" />} Word
        </button>
      </div>

      {/* Envoi en signature de la sélection */}
      <div className="p-2.5 rounded-lg bg-white border border-blue-200 space-y-2">
        <div className="font-semibold text-slate-800">Envoyer la sélection en signature électronique (Yousign)</div>
        {!yousign && <p className="text-amber-800">Yousign n’est pas configuré sur le serveur (YOUSIGN_API_KEY) : téléchargez le PDF et faites-le signer, puis renseignez la date de signature ci-dessous.</p>}
        <div className="flex flex-wrap gap-2 items-center">
          <input value={signer.firstName} onChange={(e) => setSigner({ ...signer, firstName: e.target.value })} placeholder="Prénom" className="p-1.5 border border-slate-300 rounded w-28" />
          <input value={signer.lastName} onChange={(e) => setSigner({ ...signer, lastName: e.target.value })} placeholder="Nom" className="p-1.5 border border-slate-300 rounded w-32" />
          <input value={signer.email} onChange={(e) => setSigner({ ...signer, email: e.target.value })} placeholder="E-mail" className="p-1.5 border border-slate-300 rounded w-56" />
          <label className="flex items-center gap-1">
            <input type="checkbox" checked={otp} onChange={(e) => setOtp(e.target.checked)} /> Code par e-mail
          </label>
          <button onClick={send} disabled={busy !== null || !yousign} className="px-2.5 py-1.5 rounded-lg bg-emerald-700 text-white font-bold flex items-center gap-1 disabled:opacity-50">
            {busy === 'send' ? <Loader2 className="w-3.5 h-3.5 animate-spin" /> : <Send className="w-3.5 h-3.5" />} Envoyer « {parts.length ? labelOf(parts) : '…'} »
          </button>
        </div>
        {(client.envoisParties || []).length > 0 && (
          <table className="w-full text-left">
            <thead className="text-[10px] uppercase text-slate-500">
              <tr>
                <th className="p-1">Document</th>
                <th className="p-1">Envoyé le</th>
                <th className="p-1">Statut</th>
                <th className="p-1"></th>
              </tr>
            </thead>
            <tbody>
              {(client.envoisParties || []).map((e) => (
                <tr key={e.requestId} className="border-t border-slate-100">
                  <td className="p-1 font-semibold">{e.libelle}</td>
                  <td className="p-1">{fr(e.envoyeAt)}</td>
                  <td className="p-1">
                    <span className={`px-2 py-0.5 rounded-full font-bold ${SIGNATURE_STATUTS[e.statut]?.cls || ''}`}>{SIGNATURE_STATUTS[e.statut]?.label || e.statut}</span>
                    {e.fichierSigne && <span className="ml-1 text-emerald-700">{e.fichierSigne}</span>}
                  </td>
                  <td className="p-1 text-right">
                    {e.statut !== 'signee' && (
                      <button onClick={() => refresh(e)} disabled={busy !== null || !yousign} className="px-2 py-1 border border-slate-300 rounded font-semibold inline-flex items-center gap-1 disabled:opacity-50">
                        {busy === `refresh-${e.requestId}` ? <Loader2 className="w-3 h-3 animate-spin" /> : <RefreshCw className="w-3 h-3" />} Vérifier
                      </button>
                    )}
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        )}
      </div>

      {/* Suivi des mandats : renouvellement INPI, SEPA après changement de banque */}
      <div className="grid grid-cols-1 md:grid-cols-3 gap-2">
        <div className={`p-2.5 rounded-lg border ${inpi?.isExpired || !client.dateMandatInpi ? 'bg-rose-50 border-rose-200' : inpi?.needsAlert11Mois ? 'bg-amber-50 border-amber-200' : 'bg-white border-slate-200'}`}>
          <div className="font-bold">Mandat INPI</div>
          <label className="block mt-1">
            Signé le{' '}
            <input type="date" value={isoOf(client.dateMandatInpi)} onChange={(e) => update({ dateMandatInpi: e.target.value || undefined })} className="p-1 border border-slate-300 rounded" />
          </label>
          <label className="block mt-1">
            Validité exigée{' '}
            <select value={client.inpiValiditeMois || 12} onChange={(e) => update({ inpiValiditeMois: Number(e.target.value) as 3 | 12 })} className="p-1 border border-slate-300 rounded">
              <option value={12}>12 mois</option>
              <option value={3}>3 mois (pouvoir récent)</option>
            </select>
          </label>
          <div className="mt-1 font-semibold">
            {!client.dateMandatInpi
              ? 'Aucun mandat signé enregistré'
              : inpi?.isExpired
                ? `Expiré depuis le ${inpi.dateExpiration} : à renouveler`
                : `Valable jusqu’au ${inpi?.dateExpiration} (${inpi?.daysLeft} j)`}
          </div>
          {(inpi?.isExpired || inpi?.needsAlert11Mois || !client.dateMandatInpi) && (
            <button onClick={() => setParts(['inpi'])} className="mt-1 px-2 py-1 rounded bg-rose-700 text-white font-bold">
              Préparer le renouvellement
            </button>
          )}
        </div>
        <div className={`p-2.5 rounded-lg border ${ribChange ? 'bg-amber-50 border-amber-200' : 'bg-white border-slate-200'}`}>
          <div className="font-bold">Mandat SEPA</div>
          <label className="block mt-1">
            Signé le{' '}
            <input type="date" value={isoOf(client.dateMandatSepa)} onChange={(e) => update({ dateMandatSepa: e.target.value || undefined, ...(e.target.value ? { lastIbanSepa: client.iban } : {}) })} className="p-1 border border-slate-300 rounded" />
          </label>
          {ribChange ? (
            <div className="mt-1 text-amber-900 font-semibold flex gap-1">
              <AlertTriangle className="w-4 h-4 shrink-0" /> Le RIB a changé depuis le dernier mandat : renvoyez le mandat SEPA.
              <button onClick={() => setParts(['sepa'])} className="ml-1 px-2 py-0.5 rounded bg-amber-700 text-white font-bold">
                Préparer
              </button>
            </div>
          ) : (
            <div className="mt-1 text-slate-600">RIB du mandat : {client.lastIbanSepa || '—'}</div>
          )}
        </div>
        <div className="p-2.5 rounded-lg border bg-white border-slate-200">
          <div className="font-bold">Mandat TDFC</div>
          <label className="block mt-1">
            Signé le{' '}
            <input type="date" value={isoOf(client.dateMandatTdfc)} onChange={(e) => update({ dateMandatTdfc: e.target.value || undefined })} className="p-1 border border-slate-300 rounded" />
          </label>
        </div>
      </div>

      {msg && <div className={`p-2.5 rounded-lg ${msg.startsWith('✓') ? 'bg-emerald-50 text-emerald-900' : msg.startsWith('✗') ? 'bg-rose-50 text-rose-800' : 'bg-slate-100 text-slate-800'}`}>{msg}</div>}
    </div>
  );
};
