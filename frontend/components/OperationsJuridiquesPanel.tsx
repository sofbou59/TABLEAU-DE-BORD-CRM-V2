import React, { useEffect, useState } from 'react';
import { Check, Gavel, Loader2, Plus, Search, X } from 'lucide-react';
import { OperationJuridique, ProspectClient } from '../types';
import { fetchPrestations, Prestation, saisirTemps } from '../utils/tempsApi';
import { champsDe, majFiche, nouvelleOperation, titreOperations, typesJuridiques } from '../utils/juridique';

const STATUTS: Record<OperationJuridique['statut'], { label: string; cls: string }> = {
  en_cours: { label: 'En cours', cls: 'bg-blue-100 text-blue-800' },
  termine: { label: 'Terminée', cls: 'bg-emerald-100 text-emerald-800' },
  abandonne: { label: 'Abandonnée', cls: 'bg-slate-200 text-slate-600' },
};
const fr = (iso?: string) => (iso ? new Date(iso).toLocaleDateString('fr-FR') : '');
const nomDossier = (c: ProspectClient) => [c.numClient, [c.forme, c.raisonSociale].filter(Boolean).join(' ')].filter(Boolean).join(' - ') || c.repNom || 'Sans nom';

/**
 * Opérations juridiques (mise à jour des statuts, transfert de siège, cession d'actions ou de parts, objet social,
 * dividendes, dissolution, liquidation, pacte d'associés…) : ouvertes sur un dossier, suivies étape par étape avec les
 * pièces à recueillir, puis facturées (temps saisi, validé par l'expert, facture Pennylane). Sans `client` : tous les
 * dossiers visibles (menu Juridique) ; avec `client` : ce dossier seulement.
 */
export const OperationsJuridiquesPanel: React.FC<{
  prospects: ProspectClient[];
  client?: ProspectClient;
  auteur: string;
  onUpdate: (c: ProspectClient) => void;
}> = ({ prospects, client, auteur, onUpdate }) => {
  const [prestations, setPrestations] = useState<Prestation[]>([]);
  const [msg, setMsg] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const [creation, setCreation] = useState<{ dossierId: string; prestationId: string } | null>(null);
  const [ouverte, setOuverte] = useState<{ dossierId: number; opId: string } | null>(null);
  const [fStatut, setFStatut] = useState<'' | OperationJuridique['statut']>('en_cours');
  const [fType, setFType] = useState('');
  const [search, setSearch] = useState('');
  useEffect(() => {
    fetchPrestations().then(setPrestations).catch((e) => setMsg(`✗ ${e.message}`));
  }, []);
  const types = typesJuridiques(prestations);
  const dossiers = client ? [client] : prospects.filter((p) => p.statut === 'ACTIF' || p.isTestClient);
  const toutes = dossiers.flatMap((c) => (c.operationsJuridiques || []).map((op) => ({ c, op })));
  const n = (v: string) => v.normalize('NFD').replace(/[̀-ͯ]/g, '').toLowerCase();
  const liste = toutes
    .filter(({ op }) => !fStatut || op.statut === fStatut)
    .filter(({ op }) => !fType || op.prestationId === fType)
    .filter(({ c, op }) => !search.trim() || n(`${nomDossier(c)} ${op.libelle} ${Object.values(op.donnees || {}).join(' ')}`).includes(n(search.trim())))
    .sort((a, b) => b.op.ouvertLe.localeCompare(a.op.ouvertLe));

  const majOp = (c: ProspectClient, op: OperationJuridique, extra: Partial<ProspectClient> = {}) =>
    onUpdate({ ...c, ...extra, operationsJuridiques: (c.operationsJuridiques || []).map((x) => (x.id === op.id ? op : x)) });

  const creer = () => {
    const c = dossiers.find((d) => String(d.id) === creation?.dossierId);
    const t = types.find((x) => x.prestation.id === creation?.prestationId);
    if (!c || !t) return setMsg('Choisissez le dossier et l’opération.');
    const op = nouvelleOperation(t, auteur);
    onUpdate({ ...c, operationsJuridiques: [...(c.operationsJuridiques || []), op] });
    setCreation(null);
    setOuverte({ dossierId: c.id, opId: op.id });
  };

  const sel = ouverte ? toutes.find(({ c, op }) => c.id === ouverte.dossierId && op.id === ouverte.opId) : undefined;

  const facturer = async (c: ProspectClient, op: OperationJuridique) => {
    setBusy(true);
    setMsg(null);
    try {
      const [t] = await saisirTemps(c.id, new Date().toISOString().slice(0, 10), [{ prestationId: op.prestationId, quantite: 1, commentaire: op.libelle }]);
      majOp(c, { ...op, tempsId: t?.id });
      setMsg('✓ Temps saisi : à envoyer en validation dans « Temps & facturation » (facture Pennylane après validation de l’expert).');
    } catch (e: any) {
      setMsg(`✗ ${e.message}`);
    } finally {
      setBusy(false);
    }
  };

  const input = 'p-1.5 border border-slate-300 rounded';
  return (
    <div className="space-y-3 text-xs">
      <div className="flex flex-wrap items-center gap-2">
        <h3 className="text-sm font-bold text-slate-900 flex items-center gap-1.5 mr-2">
          <Gavel className="w-4 h-4 text-violet-600" /> {titreOperations()}
        </h3>
        <button onClick={() => setCreation({ dossierId: client ? String(client.id) : '', prestationId: '' })} className="px-3 py-1.5 bg-violet-600 text-white rounded-lg font-bold flex items-center gap-1">
          <Plus className="w-3.5 h-3.5" /> Nouvelle opération
        </button>
        <select value={fStatut} onChange={(e) => setFStatut(e.target.value as any)} className={input}>
          <option value="">Tous les statuts</option>
          {Object.entries(STATUTS).map(([k, v]) => (
            <option key={k} value={k}>
              {v.label}
            </option>
          ))}
        </select>
        <select value={fType} onChange={(e) => setFType(e.target.value)} className={`${input} max-w-[260px]`}>
          <option value="">Toutes les opérations</option>
          {types.map((t) => (
            <option key={t.prestation.id} value={t.prestation.id}>
              {t.prestation.libelle}
            </option>
          ))}
        </select>
        {!client && (
          <div className="relative">
            <Search className="w-3.5 h-3.5 text-slate-400 absolute left-2 top-1/2 -translate-y-1/2" />
            <input value={search} onChange={(e) => setSearch(e.target.value)} placeholder="Client, opération…" className={`${input} pl-7 w-48`} />
          </div>
        )}
        <span className="text-slate-500">{liste.length} opération(s)</span>
      </div>
      {msg && <p className={`p-2 rounded ${msg.startsWith('✓') ? 'bg-emerald-50 text-emerald-900' : 'bg-rose-50 text-rose-800'}`}>{msg}</p>}
      {/* Lien avec la grille : une prestation de ce pôle cochée dans la mission du client propose d'ouvrir son opération */}
      {client &&
        types
          .filter((t) => (client.missionsSelectionnees || []).includes(t.prestation.id) && !(client.operationsJuridiques || []).some((o) => o.prestationId === t.prestation.id))
          .map((t) => (
            <div key={t.prestation.id} className="p-2 rounded-lg bg-violet-50 border border-violet-200 flex items-center gap-2">
              <span>
                Prévu dans la mission du client : <strong>{t.prestation.libelle}</strong>
              </span>
              <button
                onClick={() => {
                  const op = nouvelleOperation(t, auteur);
                  onUpdate({ ...client, operationsJuridiques: [...(client.operationsJuridiques || []), op] });
                  setOuverte({ dossierId: client.id, opId: op.id });
                }}
                className="ml-auto px-2 py-1 bg-violet-600 text-white rounded font-bold"
              >
                Ouvrir l’opération
              </button>
            </div>
          ))}
      {!types.length && prestations.length > 0 && <p className="p-2 rounded bg-amber-50 text-amber-900">{titreOperations() === 'Contrats & avenants' ? 'Aucune prestation de contrat, avenant ou rupture dans le pôle social' : 'Aucune prestation du pôle juridique'} : ajoutez-en dans Paramètres › Grille des prestations (prix HT à l’acte).</p>}

      {creation && (
        <div className="p-3 rounded-xl border border-violet-200 bg-violet-50 flex flex-wrap items-center gap-2">
          {!client && (
            <select value={creation.dossierId} onChange={(e) => setCreation({ ...creation, dossierId: e.target.value })} className={`${input} max-w-[280px]`}>
              <option value="">Dossier client…</option>
              {dossiers
                .slice()
                .sort((a, b) => nomDossier(a).localeCompare(nomDossier(b)))
                .map((d) => (
                  <option key={d.id} value={d.id}>
                    {nomDossier(d)}
                  </option>
                ))}
            </select>
          )}
          <select value={creation.prestationId} onChange={(e) => setCreation({ ...creation, prestationId: e.target.value })} className={`${input} max-w-[420px]`}>
            <option value="">Opération…</option>
            {types.map((t) => (
              <option key={t.prestation.id} value={t.prestation.id}>
                {t.prestation.libelle}
                {t.prestation.prixHT ? ` — ${t.prestation.prixHT} € HT` : ''}
              </option>
            ))}
          </select>
          <button onClick={creer} className="px-3 py-1.5 bg-violet-600 text-white rounded-lg font-bold">
            Ouvrir l’opération
          </button>
          <button onClick={() => setCreation(null)} className="px-3 py-1.5 border border-slate-300 rounded-lg">
            Annuler
          </button>
        </div>
      )}

      <table className="w-full bg-white border border-slate-200 rounded-xl overflow-hidden">
        <thead className="text-[10px] uppercase text-slate-500 text-left bg-slate-50">
          <tr>
            <th className="p-1.5">Ouverte le</th>
            {!client && <th className="p-1.5">Dossier</th>}
            <th className="p-1.5">Opération</th>
            <th className="p-1.5">Avancement</th>
            <th className="p-1.5">Pièces</th>
            <th className="p-1.5">Échéance</th>
            <th className="p-1.5">Statut</th>
          </tr>
        </thead>
        <tbody>
          {liste.map(({ c, op }) => (
            <tr key={op.id} onClick={() => setOuverte({ dossierId: c.id, opId: op.id })} className="border-t border-slate-100 hover:bg-violet-50 cursor-pointer">
              <td className="p-1.5">{fr(op.ouvertLe)}</td>
              {!client && <td className="p-1.5 font-semibold">{nomDossier(c)}</td>}
              <td className="p-1.5">{op.libelle}</td>
              <td className="p-1.5">
                {op.etapes.filter((e) => e.faitLe).length}/{op.etapes.length}
              </td>
              <td className="p-1.5">
                {op.pieces.filter((p) => p.recueLe).length}/{op.pieces.length}
              </td>
              <td className="p-1.5">{op.echeance ? op.echeance.split('-').reverse().join('/') : ''}</td>
              <td className="p-1.5">
                <span className={`px-1.5 rounded ${STATUTS[op.statut].cls}`}>{STATUTS[op.statut].label}</span>
              </td>
            </tr>
          ))}
          {!liste.length && (
            <tr>
              <td colSpan={7} className="p-3 text-slate-500">
                Aucune opération.
              </td>
            </tr>
          )}
        </tbody>
      </table>

      {sel && (
        <div className="fixed inset-0 z-50 bg-black/40 flex items-center justify-center p-4">
          <div className="bg-white rounded-2xl p-5 w-full max-w-4xl max-h-[92vh] overflow-auto space-y-3">
            <div className="flex items-start justify-between gap-2">
              <div>
                <div className="text-slate-500">
                  {nomDossier(sel.c)} · ouverte le {fr(sel.op.ouvertLe)} par {sel.op.par}
                </div>
                <div className="text-base font-bold">{sel.op.libelle}</div>
              </div>
              <button onClick={() => setOuverte(null)} aria-label="Fermer">
                <X className="w-4 h-4" />
              </button>
            </div>
            <div className="flex flex-wrap items-center gap-2">
              <select value={sel.op.statut} onChange={(e) => majOp(sel.c, { ...sel.op, statut: e.target.value as any, termineLe: e.target.value === 'termine' ? new Date().toISOString() : sel.op.termineLe })} className={input}>
                {Object.entries(STATUTS).map(([k, v]) => (
                  <option key={k} value={k}>
                    {v.label}
                  </option>
                ))}
              </select>
              <label>
                Échéance <input type="date" value={sel.op.echeance || ''} onChange={(e) => majOp(sel.c, { ...sel.op, echeance: e.target.value || undefined })} className={input} />
              </label>
              <span className="text-slate-600">Honoraires : {sel.op.prixHT} € HT (prix de la prestation, modifiable dans Paramètres › Prestations des temps)</span>
            </div>

            <div className="grid grid-cols-1 md:grid-cols-3 gap-3">
              <div className="space-y-1">
                <div className="font-semibold">Étapes</div>
                {sel.op.etapes.map((e, i) => (
                  <label key={i} className="flex items-start gap-1.5">
                    <input
                      type="checkbox"
                      checked={Boolean(e.faitLe)}
                      onChange={(ev) => majOp(sel.c, { ...sel.op, etapes: sel.op.etapes.map((x, k) => (k === i ? { ...x, faitLe: ev.target.checked ? new Date().toISOString() : undefined, par: ev.target.checked ? auteur : undefined } : x)) })}
                    />
                    <span className={e.faitLe ? 'line-through text-slate-400' : ''}>
                      {e.label}
                      {e.faitLe && <span className="no-underline text-slate-400"> — {fr(e.faitLe)}</span>}
                    </span>
                  </label>
                ))}
              </div>
              <div className="space-y-1">
                <div className="font-semibold">Pièces à recueillir</div>
                {!sel.op.pieces.length && <div className="text-slate-500">Aucune.</div>}
                {sel.op.pieces.map((p, i) => (
                  <label key={i} className="flex items-start gap-1.5">
                    <input
                      type="checkbox"
                      checked={Boolean(p.recueLe)}
                      onChange={(ev) => majOp(sel.c, { ...sel.op, pieces: sel.op.pieces.map((x, k) => (k === i ? { ...x, recueLe: ev.target.checked ? new Date().toISOString() : undefined } : x)) })}
                    />
                    <span className={p.recueLe ? 'text-emerald-700' : ''}>{p.label}</span>
                  </label>
                ))}
              </div>
              <div className="space-y-1">
                <div className="font-semibold">Informations de l’opération</div>
                {champsDe(sel.op.libelle).map(([k, label]) => (
                  <label key={k} className="block">
                    <span className="text-slate-600">{label}</span>
                    <input
                      type={k === 'dateEffet' ? 'date' : 'text'}
                      value={sel.op.donnees?.[k] || ''}
                      onChange={(e) => majOp(sel.c, { ...sel.op, donnees: { ...(sel.op.donnees || {}), [k]: e.target.value } })}
                      className={`${input} w-full`}
                    />
                  </label>
                ))}
              </div>
            </div>
            <label className="block">
              <span className="font-semibold">Notes</span>
              <textarea rows={3} value={sel.op.notes || ''} onChange={(e) => majOp(sel.c, { ...sel.op, notes: e.target.value })} className={`${input} w-full`} />
            </label>

            <div className="flex flex-wrap items-center gap-2 pt-1 border-t border-slate-100">
              {(() => {
                const maj = majFiche(sel.c, sel.op);
                return (
                  maj &&
                  sel.op.statut === 'termine' && (
                    <button
                      onClick={() => window.confirm('Reporter ces informations sur la fiche du dossier (identité) ?') && majOp(sel.c, { ...sel.op, ficheMajLe: new Date().toISOString() }, maj)}
                      className="px-3 py-1.5 border border-violet-300 text-violet-800 rounded-lg font-semibold flex items-center gap-1"
                    >
                      <Check className="w-3.5 h-3.5" /> {sel.op.ficheMajLe ? `Fiche mise à jour le ${fr(sel.op.ficheMajLe)} (refaire)` : 'Mettre à jour la fiche du dossier'}
                    </button>
                  )
                );
              })()}
              {sel.op.tempsId ? (
                <span className="text-emerald-700 font-semibold">✓ Temps saisi pour la facturation</span>
              ) : (
                <button onClick={() => facturer(sel.c, sel.op)} disabled={busy} className="px-3 py-1.5 bg-[#152a4a] text-white rounded-lg font-bold flex items-center gap-1">
                  {busy && <Loader2 className="w-3.5 h-3.5 animate-spin" />} Saisir le temps pour facturer ({sel.op.prixHT} € HT)
                </button>
              )}
              <span className="text-slate-500">Modèles Word des actes : déposez-les dans la GED du dossier ; signature électronique depuis la GED.</span>
            </div>
          </div>
        </div>
      )}
    </div>
  );
};
