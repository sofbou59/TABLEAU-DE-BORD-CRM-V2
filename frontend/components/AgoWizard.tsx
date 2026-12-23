import React, { useMemo, useState } from 'react';
import { ExternalLink, FileText, Loader2, Plus, Send, Trash2, Upload, X } from 'lucide-react';
import { AgoAssocie, AgoData, AgoDossier, ProspectClient, SignatureState } from '../types';
import { api } from '../serverSync';
import { formatSiren } from '../utils/calculations';
import { dernierExerciceClos, frDate, isoDate, setAgo } from '../utils/depotsComptes';
import { uploadClientFile } from '../utils/filesApi';

interface Props {
  client: ProspectClient;
  auteur: string;
  onSave: (updated: ProspectClient) => void;
  onClose: () => void;
}

const ETAPES = ['Société', 'Associés', 'Résultat', 'Dividendes & conventions', 'Assemblée', 'Confidentialité', 'Documents & signature', 'Dépôt INPI'];

const plus9mois = (iso: string) => {
  const d = new Date(`${iso}T12:00:00`);
  d.setMonth(d.getMonth() + 9);
  return isoDate(d);
};
const euros = (v: number) => `${(v || 0).toLocaleString('fr-FR', { minimumFractionDigits: 2, maximumFractionDigits: 2 })} €`;

/** Valeurs proposées d'après la fiche du dossier (tout reste modifiable). */
function initial(p: ProspectClient, exercice: string): AgoData {
  const civ = p.repCiv === 'Mme' ? 'Mme' : 'M.';
  const dirigeant = [p.repPrenom, (p.repNom || '').toUpperCase()].filter(Boolean).join(' ');
  return {
    raisonSociale: p.raisonSociale || '',
    forme: String(p.forme || ''),
    capital: Number(p.capital) || 0,
    siege: p.siegeSociale || '',
    cpVille: [p.cpSiege, (p.villeSiege || '').toUpperCase()].filter(Boolean).join(' '),
    rcs: p.siren ? `${formatSiren(p.siren)} RCS ${(p.rcs || p.villeSiege || '').toUpperCase()}`.trim() : '',
    exerciceClos: exercice,
    premierExercice: false,
    dateAg: isoDate(new Date()),
    heureAg: '10:00',
    lieuAg: '',
    dirigeantNom: dirigeant,
    dirigeantCiv: civ,
    associes: [{ nom: `${civ === 'Mme' ? 'Madame' : 'Monsieur'} ${dirigeant}`.trim(), type: 'physique', titres: 0 }],
    resultat: 0,
    reportANouveauAnterieur: 0,
    autresReserves: 0,
    reserveLegaleActuelle: 0,
    dotationReserveLegale: 0,
    dividendes: 0,
    soldeVers: 'report_a_nouveau',
    datePaiementDividendes: plus9mois(exercice),
    dividendesAnterieurs: [1, 2, 3].map((k) => {
      const d = new Date(`${exercice}T12:00:00`);
      d.setFullYear(d.getFullYear() - k);
      return { exercice: isoDate(d), montant: 0, eligibleAbattement: true };
    }),
    depensesSomptuaires: 0,
    conventions: [],
    vote: 'unanimite',
    villeSignature: p.villeSiege || '',
    confidentialite: 'aucune',
  };
}

/** Réserve légale : 5 % du bénéfice (diminué des pertes antérieures) jusqu'à 10 % du capital. */
const dotationConseillee = (a: AgoData) =>
  a.resultat > 0 ? Math.max(0, Math.min(Math.round((a.resultat + Math.min(a.reportANouveauAnterieur, 0)) * 5) / 100, Math.round(a.capital * 10) / 100 - a.reserveLegaleActuelle)) : 0;

/** Micro : au plus 1 seuil dépassé sur 3 (bilan 450 k€, CA 900 k€, 10 salariés) ; petite : 7,5 M€, 15 M€, 50 salariés. */
function confidentialiteConseillee(a: AgoData): { choix: AgoData['confidentialite']; motif: string } | null {
  if (a.totalBilan === undefined || a.chiffreAffaires === undefined || a.effectifMoyen === undefined) return null;
  const depasse = (s: [number, number, number]) => [a.totalBilan! > s[0], a.chiffreAffaires! > s[1], a.effectifMoyen! > s[2]].filter(Boolean).length;
  if (depasse([450_000, 900_000, 10]) <= 1 && !a.holding) return { choix: 'micro', motif: 'Micro-entreprise : confidentialité de l’ensemble des comptes annuels.' };
  if (depasse([7_500_000, 15_000_000, 50]) <= 1)
    return { choix: 'petite', motif: a.holding ? 'Société de participations : pas de confidentialité « micro » ; confidentialité du compte de résultat (petite entreprise).' : 'Petite entreprise : confidentialité du compte de résultat seulement.' };
  return { choix: 'aucune', motif: 'Seuils des petites entreprises dépassés : pas de confidentialité possible.' };
}

export const AgoWizard: React.FC<Props> = ({ client, auteur, onSave, onClose }) => {
  const exercice = dernierExerciceClos(client) || isoDate(new Date());
  const [exo, setExo] = useState(exercice);
  const existant: AgoDossier | undefined = client.agoDossiers?.[exo];
  const [a, setA] = useState<AgoData>(() => existant?.data || initial(client, exercice));
  const [etape, setEtape] = useState(0);
  const [busy, setBusy] = useState<string | null>(null);
  const [msg, setMsg] = useState<string | null>(null);
  const [alertes, setAlertes] = useState<string[]>([]);
  const [signers, setSigners] = useState<{ firstName: string; lastName: string; email: string }[]>(() => {
    const [first, ...rest] = (a.dirigeantNom || '').split(' ');
    return [{ firstName: first || '', lastName: rest.join(' '), email: client.repMail || '' }];
  });
  const set = <K extends keyof AgoData>(k: K, v: AgoData[K]) => setA((x) => ({ ...x, [k]: v }));
  const totalTitres = a.associes.reduce((s, x) => s + (Number(x.titres) || 0), 0);
  const conseil = useMemo(() => confidentialiteConseillee(a), [a.totalBilan, a.chiffreAffaires, a.effectifMoyen, a.holding]);
  const dossier: AgoDossier = { ...(client.agoDossiers?.[exo] || {}), data: a };

  /** Enregistre les réponses dans le dossier (l'assistant peut être repris plus tard). */
  const persist = (patch: Partial<AgoDossier> = {}, log?: string, base: ProspectClient = client) => {
    const next: AgoDossier = { ...(base.agoDossiers?.[exo] || {}), data: a, ...patch, majAt: new Date().toISOString() };
    const updated: ProspectClient = {
      ...base,
      agoDossiers: { ...(base.agoDossiers || {}), [exo]: next },
      historique: log ? [...(base.historique || []), { at: new Date().toLocaleString('fr-FR'), msg: log }] : base.historique,
    };
    onSave(updated);
    return updated;
  };

  const verifier = async () => {
    const r = await api(`/api/ago/${client.id}/controles`, { method: 'POST', body: JSON.stringify({ data: a }) });
    const d = await r.json().catch(() => ({}));
    setAlertes(d.alertes || []);
  };

  const generer = async (doc: 'ago' | 'dc', mode: 'apercu' | 'ged') => {
    setBusy(`${doc}-${mode}`);
    setMsg(null);
    try {
      const r = await fetch(`/api/ago/${client.id}/generer${mode === 'apercu' ? '?format=pdf' : ''}`, {
        method: 'POST',
        credentials: 'same-origin',
        headers: { 'Content-Type': 'application/json', 'X-Q3-Request': '1' },
        body: JSON.stringify({ data: a, document: doc, save: mode === 'ged' }),
      });
      if (!r.ok) throw new Error((await r.json().catch(() => ({}))).error || `Erreur ${r.status}`);
      const blob = await r.blob();
      const name = decodeURIComponent(r.headers.get('X-File-Name') || 'document');
      const url = URL.createObjectURL(blob);
      if (mode === 'apercu') window.open(url, '_blank');
      else {
        const link = document.createElement('a');
        link.href = url;
        link.download = name;
        link.click();
        persist({ documents: { ...(dossier.documents || {}), [doc]: { folder: '0_G', name, at: new Date().toISOString() } } }, `${doc === 'ago' ? 'PV d’AGO' : 'Déclaration de confidentialité'} généré(e) (exercice clos le ${frDate(exo)}) par ${auteur}`);
        setMsg(`✓ ${name} rangé dans la GED (G - Juridique) et téléchargé : relisez-le, modifiez-le dans Word si besoin.`);
      }
      setTimeout(() => URL.revokeObjectURL(url), 60_000);
    } catch (e: any) {
      setMsg(`✗ ${e.message}`);
    } finally {
      setBusy(null);
    }
  };

  /** Version corrigée dans Word : elle remplace le document dans la GED (même nom) avant la signature. */
  const remplacer = async (doc: 'ago' | 'dc', file?: File) => {
    const cur = dossier.documents?.[doc];
    if (!file || !cur) return;
    if (!/\.docx$/i.test(file.name) && !/\.pdf$/i.test(file.name)) return setMsg('✗ Déposez un fichier Word (.docx) ou PDF.');
    setBusy(`${doc}-upload`);
    try {
      const name = /\.pdf$/i.test(file.name) ? cur.name.replace(/\.docx$/i, '.pdf') : cur.name;
      await uploadClientFile(client.id, cur.folder, file, name);
      persist({ documents: { ...(dossier.documents || {}), [doc]: { ...cur, name, at: new Date().toISOString() } } }, `Version modifiée de ${name} déposée par ${auteur}`);
      setMsg(`✓ Version modifiée enregistrée : c’est elle qui sera envoyée en signature.`);
    } catch (e: any) {
      setMsg(`✗ ${e.message}`);
    } finally {
      setBusy(null);
    }
  };

  const signer = async (doc: 'ago' | 'dc') => {
    const cur = dossier.documents?.[doc];
    if (!cur) return;
    if (signers.some((s) => !s.firstName || !s.lastName || !/^[^@\s]+@[^@\s]+\.[^@\s]+$/.test(s.email))) return setMsg('✗ Chaque signataire doit avoir un prénom, un nom et un e-mail.');
    setBusy(`${doc}-sign`);
    setMsg(null);
    try {
      const r = await api(`/api/esign/${client.id}/send-file`, {
        method: 'POST',
        body: JSON.stringify({ folder: cur.folder, name: cur.name, signers, label: doc === 'ago' ? `PV AGO ${a.raisonSociale}` : `Déclaration de confidentialité ${a.raisonSociale}` }),
      });
      const d = await r.json().catch(() => ({}));
      if (!r.ok) throw new Error(d.error || `Erreur ${r.status}`);
      const sig: SignatureState = { statut: d.statut || 'envoyee', fournisseur: 'yousign', requestId: d.requestId, document: d.document, signataires: signers.map((s) => ({ nom: `${s.firstName} ${s.lastName}`, email: s.email })), envoyeeAt: new Date().toISOString() };
      persist({ signatures: { ...(dossier.signatures || {}), [doc]: sig } }, `${doc === 'ago' ? 'PV d’AGO' : 'Déclaration de confidentialité'} envoyé(e) en signature (Yousign) par ${auteur}`);
      setMsg('✓ Envoyé en signature : Yousign adresse le lien aux signataires par e-mail.');
    } catch (e: any) {
      setMsg(`✗ ${e.message}`);
    } finally {
      setBusy(null);
    }
  };

  const suivre = async (doc: 'ago' | 'dc') => {
    const sig = dossier.signatures?.[doc];
    if (!sig?.requestId) return;
    setBusy(`${doc}-status`);
    try {
      const libelle = doc === 'ago' ? 'PV AGO' : 'Déclaration de confidentialité';
      const r = await fetch(`/api/esign/${client.id}/${sig.requestId}?folder=0_G&libelle=${encodeURIComponent(libelle)}`, { credentials: 'same-origin' });
      const d = await r.json().catch(() => ({}));
      if (!r.ok) throw new Error(d.error || `Erreur ${r.status}`);
      const maj: SignatureState = { ...sig, statut: d.statut, majAt: new Date().toISOString(), ...(d.statut === 'signee' ? { signeeAt: new Date().toISOString(), fichierSigne: d.fichierSigne, preuve: d.preuve } : {}) };
      let base = client;
      // PV signé : l'AGO de l'exercice est marquée tenue (date de l'assemblée)
      if (doc === 'ago' && d.statut === 'signee' && !client.ago?.[exo]) base = setAgo(client, exo, true, auteur, a.dateAg);
      persist({ signatures: { ...(dossier.signatures || {}), [doc]: maj } }, d.statut === 'signee' ? `${libelle} signé(e) — document et preuve rangés dans la GED` : undefined, base);
      setMsg(d.statut === 'signee' ? `✓ Signé : ${d.fichierSigne || 'document signé'} rangé dans la GED.` : `Statut Yousign : ${d.statut}.`);
    } catch (e: any) {
      setMsg(`✗ ${e.message}`);
    } finally {
      setBusy(null);
    }
  };

  const input = 'w-full p-1.5 border border-slate-300 rounded';
  const nombre = (k: keyof AgoData, label: string, aide?: string) => (
    <label className="space-y-1">
      <span className="font-semibold block">{label}</span>
      <input type="number" step="0.01" value={(a[k] as number) ?? 0} onChange={(e) => set(k, Number(e.target.value) as any)} className={input} />
      {aide && <span className="text-[10px] text-slate-500 block">{aide}</span>}
    </label>
  );
  const unique = a.associes.length === 1;
  const distribuable = a.resultat + a.reportANouveauAnterieur - a.dotationReserveLegale + a.autresReserves;

  return (
    <div className="fixed inset-0 z-50 bg-black/50 flex items-center justify-center p-4" role="dialog" aria-label="Assemblée générale">
      <div className="bg-white rounded-2xl max-w-4xl w-full p-5 space-y-3 text-xs shadow-2xl max-h-[92vh] overflow-auto">
        <div className="flex items-center justify-between gap-2">
          <h3 className="font-bold text-sm text-slate-900">
            Approbation des comptes — {[client.forme, client.raisonSociale].filter(Boolean).join(' ')}
          </h3>
          <div className="flex items-center gap-2">
            <label className="flex items-center gap-1">
              Exercice clos le
              <input
                type="date"
                value={exo}
                onChange={(e) => {
                  const v = e.target.value;
                  setExo(v);
                  setA(client.agoDossiers?.[v]?.data || { ...a, exerciceClos: v, datePaiementDividendes: plus9mois(v) });
                }}
                className="p-1 border border-slate-300 rounded"
              />
            </label>
            <button onClick={onClose} aria-label="Fermer">
              <X className="w-4 h-4" />
            </button>
          </div>
        </div>
        <div className="flex flex-wrap gap-1">
          {ETAPES.map((e, i) => (
            <button key={e} onClick={() => setEtape(i)} className={`px-2.5 py-1 rounded-full border font-semibold ${etape === i ? 'bg-[#0b192c] text-white border-[#0b192c]' : 'bg-white border-slate-300 text-slate-600'}`}>
              {i + 1}. {e}
            </button>
          ))}
        </div>
        {msg && <p className={`p-2.5 rounded-lg font-semibold ${msg.startsWith('✓') ? 'bg-emerald-50 text-emerald-900' : msg.startsWith('✗') ? 'bg-rose-50 text-rose-800' : 'bg-slate-100'}`}>{msg}</p>}

        {etape === 0 && (
          <div className="grid grid-cols-1 md:grid-cols-3 gap-3">
            <label className="space-y-1 md:col-span-2">
              <span className="font-semibold block">Dénomination</span>
              <input value={a.raisonSociale} onChange={(e) => set('raisonSociale', e.target.value)} className={input} />
            </label>
            <label className="space-y-1">
              <span className="font-semibold block">Forme</span>
              <select value={a.forme} onChange={(e) => set('forme', e.target.value)} className={`${input} bg-white`}>
                {['SASU', 'SAS', 'SARL', 'EURL', 'SCI', 'SA', 'SELARL'].map((f) => (
                  <option key={f}>{f}</option>
                ))}
                {!['SASU', 'SAS', 'SARL', 'EURL', 'SCI', 'SA', 'SELARL'].includes(a.forme) && <option>{a.forme}</option>}
              </select>
            </label>
            {nombre('capital', 'Capital social (€)')}
            <label className="space-y-1 md:col-span-2">
              <span className="font-semibold block">Siège social (rue)</span>
              <input value={a.siege} onChange={(e) => set('siege', e.target.value)} className={input} />
            </label>
            <label className="space-y-1">
              <span className="font-semibold block">Code postal et ville</span>
              <input value={a.cpVille} onChange={(e) => set('cpVille', e.target.value)} className={input} />
            </label>
            <label className="space-y-1 md:col-span-2">
              <span className="font-semibold block">Immatriculation (tel qu’au RCS)</span>
              <input value={a.rcs} onChange={(e) => set('rcs', e.target.value)} placeholder="893 642 371 RCS LILLE METROPOLE" className={input} />
            </label>
            <label className="flex items-center gap-2 font-semibold">
              <input type="checkbox" checked={a.premierExercice} onChange={(e) => set('premierExercice', e.target.checked)} /> Premier exercice social
            </label>
            <label className="space-y-1">
              <span className="font-semibold block">Dirigeant</span>
              <div className="flex gap-1">
                <select value={a.dirigeantCiv} onChange={(e) => set('dirigeantCiv', e.target.value as any)} className="p-1.5 border border-slate-300 rounded bg-white">
                  <option>M.</option>
                  <option>Mme</option>
                </select>
                <input value={a.dirigeantNom} onChange={(e) => set('dirigeantNom', e.target.value)} placeholder="Prénom NOM" className={input} />
              </div>
            </label>
          </div>
        )}

        {etape === 1 && (
          <div className="space-y-2">
            <p className="text-slate-600">
              Un seul associé : « Décisions de l’associé unique ». Plusieurs : « Procès-verbal d’assemblée générale ». Total : <strong>{totalTitres}</strong> titre(s).
            </p>
            {a.associes.map((x, i) => {
              const upd = (patch: Partial<AgoAssocie>) => set('associes', a.associes.map((y, j) => (j === i ? { ...y, ...patch } : y)));
              return (
                <div key={i} className="grid grid-cols-[1fr_auto_1fr_100px_auto] gap-1.5 items-center">
                  <input value={x.nom} onChange={(e) => upd({ nom: e.target.value })} placeholder={x.type === 'morale' ? 'Dénomination de la société associée' : 'Monsieur Prénom NOM'} className={input} />
                  <select value={x.type} onChange={(e) => upd({ type: e.target.value as any })} className="p-1.5 border border-slate-300 rounded bg-white">
                    <option value="physique">Personne physique</option>
                    <option value="morale">Personne morale</option>
                  </select>
                  <input value={x.representant || ''} disabled={x.type !== 'morale'} onChange={(e) => upd({ representant: e.target.value })} placeholder="Représentée par…" className={input} />
                  <input type="number" min={0} value={x.titres} onChange={(e) => upd({ titres: Number(e.target.value) })} title="Nombre d'actions / de parts" className={input} />
                  <button onClick={() => set('associes', a.associes.filter((_, j) => j !== i))} disabled={a.associes.length === 1} className="text-rose-600 disabled:opacity-30" aria-label="Retirer l’associé">
                    <Trash2 className="w-4 h-4" />
                  </button>
                </div>
              );
            })}
            <button onClick={() => set('associes', [...a.associes, { nom: '', type: 'physique', titres: 0 }])} className="text-blue-700 font-semibold flex items-center gap-1">
              <Plus className="w-3.5 h-3.5" /> Ajouter un associé
            </button>
          </div>
        )}

        {etape === 2 && (
          <div className="space-y-3">
            <div className="flex gap-2">
              {(['benefice', 'perte'] as const).map((t) => (
                <button
                  key={t}
                  onClick={() => set('resultat', t === 'perte' ? -Math.abs(a.resultat) : Math.abs(a.resultat))}
                  className={`px-3 py-1.5 rounded-lg border font-bold ${(t === 'perte') === a.resultat < 0 ? 'bg-[#152a4a] text-white' : 'bg-white border-slate-300'}`}
                >
                  {t === 'benefice' ? 'Bénéfice' : 'Perte'}
                </button>
              ))}
            </div>
            <div className="grid grid-cols-1 md:grid-cols-3 gap-3">
              <label className="space-y-1">
                <span className="font-semibold block">Montant du résultat (€)</span>
                <input type="number" step="0.01" value={Math.abs(a.resultat)} onChange={(e) => set('resultat', (a.resultat < 0 ? -1 : 1) * Math.abs(Number(e.target.value)))} className={input} />
              </label>
              {nombre('reportANouveauAnterieur', 'Report à nouveau antérieur (€)', 'Négatif s’il est débiteur (pertes antérieures)')}
              {nombre('autresReserves', 'Autres réserves disponibles (€)')}
              {nombre('reserveLegaleActuelle', 'Réserve légale déjà constituée (€)')}
              <label className="space-y-1">
                <span className="font-semibold block">Dotation à la réserve légale (€)</span>
                <input type="number" step="0.01" value={a.dotationReserveLegale} onChange={(e) => set('dotationReserveLegale', Number(e.target.value))} className={input} />
                <button type="button" onClick={() => set('dotationReserveLegale', dotationConseillee(a))} className="text-[10px] text-blue-700 underline">
                  Calculer (5 % du bénéfice jusqu’à 10 % du capital) : {euros(dotationConseillee(a))}
                </button>
              </label>
              {nombre('depensesSomptuaires', 'Dépenses somptuaires (art. 39-4 CGI) (€)', '0 si aucune')}
            </div>
          </div>
        )}

        {etape === 3 && (
          <div className="space-y-3">
            <div className="grid grid-cols-1 md:grid-cols-3 gap-3">
              <label className="space-y-1">
                <span className="font-semibold block">Dividendes distribués (total, €)</span>
                <input type="number" step="0.01" value={a.dividendes} onChange={(e) => set('dividendes', Number(e.target.value))} className={input} />
                <span className="text-[10px] text-slate-500 block">
                  Distribuable : {euros(distribuable)}
                  {totalTitres ? ` · par titre : ${euros(Math.floor((a.dividendes / totalTitres) * 100) / 100)}` : ''}
                </span>
              </label>
              <label className="space-y-1">
                <span className="font-semibold block">Mise en paiement au plus tard le</span>
                <input type="date" value={a.datePaiementDividendes} onChange={(e) => set('datePaiementDividendes', e.target.value)} className={input} />
                <span className="text-[10px] text-slate-500 block">Délai légal : 9 mois après la clôture</span>
              </label>
              <label className="space-y-1">
                <span className="font-semibold block">Solde affecté au compte</span>
                <select value={a.soldeVers} onChange={(e) => set('soldeVers', e.target.value as any)} className={`${input} bg-white`}>
                  <option value="report_a_nouveau">Report à nouveau</option>
                  <option value="autres_reserves">Autres réserves</option>
                </select>
              </label>
            </div>
            {!a.premierExercice && (
              <div className="space-y-1">
                <div className="font-semibold">Dividendes des 3 exercices précédents (article 243 bis CGI)</div>
                {a.dividendesAnterieurs.map((x, i) => (
                  <div key={i} className="flex flex-wrap items-center gap-2">
                    <span className="w-44">Exercice clos le {frDate(x.exercice)}</span>
                    <input type="number" step="0.01" value={x.montant} onChange={(e) => set('dividendesAnterieurs', a.dividendesAnterieurs.map((y, j) => (j === i ? { ...y, montant: Number(e.target.value) } : y)))} className="w-32 p-1.5 border border-slate-300 rounded" />
                    <label className="flex items-center gap-1">
                      <input type="checkbox" checked={x.eligibleAbattement} onChange={(e) => set('dividendesAnterieurs', a.dividendesAnterieurs.map((y, j) => (j === i ? { ...y, eligibleAbattement: e.target.checked } : y)))} /> éligibles à l’abattement de 40 %
                    </label>
                  </div>
                ))}
              </div>
            )}
            {!/^SC|SCI/i.test(a.forme) && (
              <div className="space-y-1">
                <div className="flex items-center justify-between">
                  <span className="font-semibold">Conventions réglementées ({/SAS|SA\b/i.test(a.forme) ? 'art. L.227-10' : 'art. L.223-19'}) — aucune si la liste est vide</span>
                  <button onClick={() => set('conventions', [...a.conventions, ''])} className="text-blue-700 font-semibold flex items-center gap-1">
                    <Plus className="w-3.5 h-3.5" /> Ajouter
                  </button>
                </div>
                {a.conventions.map((c, i) => (
                  <div key={i} className="flex gap-1.5">
                    <input value={c} onChange={(e) => set('conventions', a.conventions.map((y, j) => (j === i ? e.target.value : y)))} placeholder="la société X et la société Y (convention de trésorerie du 26/05/2022)" className={input} />
                    <button onClick={() => set('conventions', a.conventions.filter((_, j) => j !== i))} className="text-rose-600" aria-label="Retirer">
                      <Trash2 className="w-4 h-4" />
                    </button>
                  </div>
                ))}
              </div>
            )}
          </div>
        )}

        {etape === 4 && (
          <div className="grid grid-cols-1 md:grid-cols-3 gap-3">
            <label className="space-y-1">
              <span className="font-semibold block">Date {unique ? 'des décisions' : 'de l’assemblée'}</span>
              <input type="date" value={a.dateAg} onChange={(e) => set('dateAg', e.target.value)} className={input} />
              <span className="text-[10px] text-slate-500 block">Au plus tard 6 mois après la clôture</span>
            </label>
            <label className="space-y-1">
              <span className="font-semibold block">Heure</span>
              <input type="time" value={a.heureAg} onChange={(e) => set('heureAg', e.target.value)} className={input} />
            </label>
            <label className="space-y-1">
              <span className="font-semibold block">Ville de signature</span>
              <input value={a.villeSignature} onChange={(e) => set('villeSignature', e.target.value)} className={input} />
            </label>
            {!unique && (
              <>
                <label className="space-y-1">
                  <span className="font-semibold block">Lieu de réunion</span>
                  <input value={a.lieuAg} onChange={(e) => set('lieuAg', e.target.value)} placeholder="vide = au siège social" className={input} />
                </label>
                <label className="space-y-1">
                  <span className="font-semibold block">Vote des résolutions</span>
                  <select value={a.vote} onChange={(e) => set('vote', e.target.value as any)} className={`${input} bg-white`}>
                    <option value="unanimite">À l’unanimité</option>
                    <option value="majorite">À la majorité requise</option>
                  </select>
                </label>
              </>
            )}
          </div>
        )}

        {etape === 5 && (
          <div className="space-y-3">
            <p className="text-slate-600">Répondez à ces questions : l’outil propose la déclaration adaptée (micro-entreprise ou petite entreprise).</p>
            <div className="grid grid-cols-1 md:grid-cols-4 gap-3">
              {nombre('totalBilan', 'Total du bilan (€)')}
              {nombre('chiffreAffaires', 'Chiffre d’affaires net (€)')}
              {nombre('effectifMoyen', 'Effectif salarié moyen')}
              <label className="flex items-center gap-2 font-semibold mt-5">
                <input type="checkbox" checked={Boolean(a.holding)} onChange={(e) => set('holding', e.target.checked)} /> Société de participations (holding)
              </label>
            </div>
            {conseil && (
              <div className="p-2.5 rounded-lg bg-blue-50 border border-blue-200 text-blue-900 flex flex-wrap items-center justify-between gap-2">
                <span>{conseil.motif}</span>
                <button onClick={() => set('confidentialite', conseil.choix)} className="px-2.5 py-1 bg-blue-600 text-white rounded-lg font-bold">
                  Appliquer
                </button>
              </div>
            )}
            <div className="flex flex-wrap gap-2">
              {(
                [
                  ['aucune', 'Pas de confidentialité'],
                  ['micro', 'Micro-entreprise : comptes annuels confidentiels'],
                  ['petite', 'Petite entreprise : compte de résultat confidentiel'],
                ] as const
              ).map(([v, l]) => (
                <button key={v} onClick={() => set('confidentialite', v)} className={`px-3 py-1.5 rounded-lg border font-semibold ${a.confidentialite === v ? 'bg-[#152a4a] text-white' : 'bg-white border-slate-300'}`}>
                  {l}
                </button>
              ))}
            </div>
            <p className="text-[10px] text-slate-500">Seuils (2 sur 3 à ne pas dépasser) — micro : bilan 450 000 €, CA 900 000 €, 10 salariés ; petite : 7,5 M€, 15 M€, 50 salariés. À vérifier pour chaque dossier.</p>
          </div>
        )}

        {etape === 6 && (
          <div className="space-y-3">
            <div className="flex flex-wrap gap-2">
              <button onClick={verifier} className="px-3 py-1.5 border border-slate-300 rounded-lg font-semibold">
                Vérifier la cohérence
              </button>
              <button onClick={() => persist({}, `Préparation de l’AGO (exercice clos le ${frDate(exo)}) enregistrée par ${auteur}`)} className="px-3 py-1.5 border border-slate-300 rounded-lg font-semibold">
                Enregistrer les réponses
              </button>
            </div>
            {alertes.length > 0 && (
              <ul className="p-2.5 rounded-lg bg-amber-50 border border-amber-200 text-amber-900 list-disc pl-6">
                {alertes.map((x) => (
                  <li key={x}>{x}</li>
                ))}
              </ul>
            )}
            {(['ago', ...(a.confidentialite !== 'aucune' ? ['dc'] : [])] as ('ago' | 'dc')[]).map((doc) => {
              const cur = dossier.documents?.[doc];
              const sig = dossier.signatures?.[doc];
              return (
                <div key={doc} className="p-3 rounded-xl border border-slate-200 space-y-2">
                  <div className="font-bold text-slate-900 flex items-center gap-1.5">
                    <FileText className="w-4 h-4 text-blue-600" /> {doc === 'ago' ? (unique ? 'Décisions de l’associé unique' : 'Procès-verbal d’AGO') : 'Déclaration de confidentialité'}
                  </div>
                  <div className="flex flex-wrap gap-2">
                    <button onClick={() => generer(doc, 'apercu')} disabled={!!busy} className="px-3 py-1.5 border border-slate-300 rounded-lg font-semibold disabled:opacity-50">
                      {busy === `${doc}-apercu` ? <Loader2 className="w-3.5 h-3.5 animate-spin inline" /> : null} Aperçu PDF
                    </button>
                    <button onClick={() => generer(doc, 'ged')} disabled={!!busy} className="px-3 py-1.5 bg-blue-600 text-white rounded-lg font-bold disabled:opacity-50">
                      {busy === `${doc}-ged` ? <Loader2 className="w-3.5 h-3.5 animate-spin inline" /> : null} Générer le Word et le ranger dans la GED
                    </button>
                    {cur && (
                      <label className="px-3 py-1.5 border border-slate-300 rounded-lg font-semibold cursor-pointer flex items-center gap-1">
                        <Upload className="w-3.5 h-3.5" /> Déposer ma version modifiée
                        <input type="file" accept=".docx,.pdf" className="hidden" onChange={(e) => remplacer(doc, e.target.files?.[0])} />
                      </label>
                    )}
                  </div>
                  {cur && <p className="text-slate-500">Dans la GED : {cur.name} ({new Date(cur.at).toLocaleString('fr-FR')})</p>}
                  {cur && (
                    <div className="flex flex-wrap items-center gap-2">
                      <button onClick={() => signer(doc)} disabled={!!busy} className="px-3 py-1.5 bg-indigo-600 text-white rounded-lg font-bold flex items-center gap-1 disabled:opacity-50">
                        <Send className="w-3.5 h-3.5" /> Envoyer en signature (Yousign)
                      </button>
                      {sig && (
                        <>
                          <span className="font-semibold">Statut : {sig.statut}{sig.envoyeeAt ? ` (envoyé le ${new Date(sig.envoyeeAt).toLocaleDateString('fr-FR')})` : ''}</span>
                          <button onClick={() => suivre(doc)} disabled={!!busy} className="px-2.5 py-1 border border-slate-300 rounded-lg font-semibold">
                            Actualiser le statut
                          </button>
                        </>
                      )}
                    </div>
                  )}
                </div>
              );
            })}
            <div className="space-y-1">
              <div className="font-semibold">Signataires</div>
              {signers.map((s, i) => (
                <div key={i} className="grid grid-cols-[1fr_1fr_1.5fr_auto] gap-1.5">
                  {(['firstName', 'lastName', 'email'] as const).map((k) => (
                    <input key={k} value={s[k]} onChange={(e) => setSigners(signers.map((y, j) => (j === i ? { ...y, [k]: e.target.value } : y)))} placeholder={k === 'firstName' ? 'Prénom' : k === 'lastName' ? 'Nom' : 'E-mail'} className={input} />
                  ))}
                  <button onClick={() => setSigners(signers.filter((_, j) => j !== i))} disabled={signers.length === 1} className="text-rose-600 disabled:opacity-30" aria-label="Retirer">
                    <Trash2 className="w-4 h-4" />
                  </button>
                </div>
              ))}
              <button onClick={() => setSigners([...signers, { firstName: '', lastName: '', email: '' }])} className="text-blue-700 font-semibold flex items-center gap-1">
                <Plus className="w-3.5 h-3.5" /> Ajouter un signataire
              </button>
            </div>
          </div>
        )}

        {etape === 7 && (
          <div className="space-y-3">
            <p className="text-slate-600">Dépôt des comptes au greffe par le guichet unique de l’INPI, dans le mois suivant l’approbation (deux mois en cas de dépôt électronique).</p>
            <ul className="space-y-1">
              {[
                ['Comptes annuels (bilan, compte de résultat, annexe)', true],
                [`${unique ? 'Décisions de l’associé unique' : 'Procès-verbal d’AGO'} signé`, dossier.signatures?.ago?.statut === 'signee'],
                ['Déclaration de confidentialité signée', a.confidentialite === 'aucune' ? null : dossier.signatures?.dc?.statut === 'signee'],
              ]
                .filter(([, ok]) => ok !== null)
                .map(([l, ok]) => (
                  <li key={String(l)} className={ok ? 'text-emerald-700 font-semibold' : 'text-amber-800'}>
                    {ok ? '✓' : '○'} {l as string}
                  </li>
                ))}
            </ul>
            <a href="https://procedures.inpi.fr" target="_blank" rel="noreferrer" className="inline-flex items-center gap-1.5 px-3 py-1.5 bg-[#152a4a] text-white rounded-lg font-bold">
              <ExternalLink className="w-3.5 h-3.5" /> Ouvrir le guichet unique (INPI)
            </a>
            <p className="text-[10px] text-slate-500">
              Le dépôt automatique par API demande la documentation de l’API « formalités » de l’INPI : le compte INPI se règle déjà dans Paramètres › 16 (connexion testée),
              le dépôt reste confirmé ici à la main.
            </p>
            {dossier.depot ? (
              <p className="text-emerald-700 font-semibold">
                ✓ Déposé le {frDate(dossier.depot.deposeLe)} par {dossier.depot.par}
                {dossier.depot.reference ? ` — référence ${dossier.depot.reference}` : ''}
              </p>
            ) : (
              <button
                onClick={() => {
                  const ref = window.prompt('Référence du dépôt INPI (facultatif) :', '') ?? undefined;
                  if (ref === undefined) return;
                  persist({ depot: { deposeLe: isoDate(new Date()), par: auteur, reference: ref || undefined } }, `Dépôt des comptes (exercice clos le ${frDate(exo)}) effectué au guichet unique par ${auteur}`);
                }}
                className="px-3 py-1.5 bg-emerald-600 text-white rounded-lg font-bold"
              >
                Marquer comme déposé
              </button>
            )}
          </div>
        )}

        <div className="flex justify-between pt-2 border-t border-slate-100">
          <button onClick={() => setEtape(Math.max(0, etape - 1))} disabled={etape === 0} className="px-3 py-1.5 text-slate-600 disabled:opacity-30">
            ← Précédent
          </button>
          <button
            onClick={() => {
              persist();
              setEtape(Math.min(ETAPES.length - 1, etape + 1));
            }}
            disabled={etape === ETAPES.length - 1}
            className="px-3 py-1.5 bg-[#152a4a] text-white rounded-lg font-bold disabled:opacity-30"
          >
            Suivant →
          </button>
        </div>
      </div>
    </div>
  );
};
