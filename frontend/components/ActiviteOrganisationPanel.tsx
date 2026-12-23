import React, { useEffect, useMemo, useState } from 'react';
import { Download, FileLock2, History, Landmark, Plus, Save, Trash2, Users } from 'lucide-react';
import { BanqueDossier, InterlocuteurDossier, OrganisationDossier, ProspectClient } from '../types';
import { getStoredAdvancedSettings } from '../utils/cabinetSettingsStorage';
import { fetchLmTypes, lmTypeFor, LmTypeInfo } from '../utils/lmTypes';
import { clientFolderName } from './OnboardingPanel';
import { useFillHeight } from '../hooks/useFillHeight';
import type { LmTask } from './LmTasksEditor';

interface Props {
  client: ProspectClient;
  /** Prénom et nom de la personne connectée (journal des modifications) */
  auteur: string;
  onSave: (updated: ProspectClient) => void;
}

const LABELS: Record<keyof Omit<OrganisationDossier, 'journal'>, string> = {
  particularites: 'Particularités',
  banques: 'Banques',
  logicielCaisse: 'Logiciel de caisse',
  logicielFacturation: 'Logiciel de facturation',
  piecesCanal: 'Récupération des pièces : canal',
  piecesInterlocuteur: 'Récupération des pièces : interlocuteur',
  piecesJourEcheance: 'Récupération des pièces : échéance',
  piecesCommentaire: 'Récupération des pièces : commentaire',
  pointsVigilance: 'Points de vigilance',
  interlocuteurs: 'Interlocuteurs',
};

const CANAUX = ['Pennylane (synchronisation / dépôt)', 'E-mail', 'Dépôt au cabinet', 'Courrier', 'Plateforme du client', 'Autre'];

/**
 * Fiche « Activité & organisation » du dossier. L'organisation comptable est reprise de la lettre de mission
 * (type et répartition des travaux) ; les mots de passe ne sont jamais saisis ici : ils sont dans le fichier
 * « Accès » rangé dans le dossier du client sur le NAS, dont la fiche indique seulement l'emplacement.
 */
export const ActiviteOrganisationPanel: React.FC<Props> = ({ client, auteur, onSave }) => {
  const saved: OrganisationDossier = client.organisation || {};
  const [draft, setDraft] = useState<OrganisationDossier>({ piecesJourEcheance: 5, ...saved });
  const [types, setTypes] = useState<LmTypeInfo[]>([]);
  const [tasks, setTasks] = useState<LmTask[] | null>(null);
  const [showJournal, setShowJournal] = useState(false);
  // La fiche occupe toute la hauteur restante de l'écran ; les zones de texte libre s'agrandissent
  const zoneRef = useFillHeight<HTMLDivElement>(16, 420);

  // Recharge la fiche si elle a changé sur le serveur (autre collaborateur) ; les modifications d'autres dossiers n'effacent pas la saisie
  const savedJson = JSON.stringify(client.organisation || {});
  useEffect(() => setDraft({ piecesJourEcheance: 5, ...(client.organisation || {}) }), [client.id, savedJson]);
  useEffect(() => {
    fetchLmTypes().then(setTypes).catch(() => setTypes([]));
  }, []);
  const lmType = lmTypeFor(client, types);
  useEffect(() => {
    if (!lmType) return;
    fetch(`/api/documents/lm-tasks?type=${encodeURIComponent(lmType.id)}`, { credentials: 'same-origin' })
      .then((r) => (r.ok ? r.json() : null))
      .then((d) => setTasks(d?.tasks || null))
      .catch(() => setTasks(null));
  }, [lmType?.id]);

  // Répartition effective de la LM : fichier Word du type, réglages de base du type, puis adaptations du client
  const parClient = useMemo(() => {
    if (!tasks || !lmType) return null;
    return tasks
      .map((t) => ({ ...t, ...(lmType.taches?.[t.key] || {}), ...(client.lmTaches?.[t.key] || {}) }))
      .filter((t) => t.client && !t.cabinet);
  }, [tasks, lmType, client.lmTaches]);

  const set = <K extends keyof OrganisationDossier>(k: K, v: OrganisationDossier[K]) => setDraft((d) => ({ ...d, [k]: v }));
  const banques = draft.banques || [];
  const interlocuteurs = draft.interlocuteurs || [];

  const changed = (Object.keys(LABELS) as (keyof typeof LABELS)[]).filter(
    (k) => JSON.stringify(draft[k] ?? null) !== JSON.stringify((k === 'piecesJourEcheance' ? saved[k] ?? 5 : saved[k]) ?? null),
  );

  const save = () => {
    if (!changed.length) return;
    const at = new Date().toISOString();
    const journal = [...(saved.journal || []), ...changed.map((k) => ({ at, par: auteur, champ: LABELS[k] }))].slice(-200);
    onSave({
      ...client,
      organisation: { ...draft, journal },
      historique: [...(client.historique || []), { at: new Date().toLocaleString('fr-FR'), msg: `Fiche Activité & organisation modifiée (${changed.map((k) => LABELS[k]).join(', ')}) par ${auteur}` }],
    });
  };

  const folder = clientFolderName(client.numClient, client);
  const nas = getStoredAdvancedSettings().nasAddress || '';
  const accesPath = client.numClient ? `${nas.replace(/[\\/]*$/, '')}\\${folder}\\${folder} - Accès.xlsx` : null;

  const input = 'w-full p-1.5 border border-slate-300 rounded';
  return (
    <div className="bg-white border border-slate-200 rounded-xl px-4 py-3 shadow-2xs space-y-2 text-xs">
      <div className="flex flex-wrap items-center justify-between gap-2 border-b border-slate-200 pb-2">
        <span className="font-bold text-slate-900 uppercase tracking-wide flex items-center gap-1.5">
          <Landmark className="w-4 h-4 text-blue-600" /> Activité & organisation
        </span>
        <div className="flex gap-2">
          <button onClick={() => setShowJournal((v) => !v)} className="px-2.5 py-1 border border-slate-300 rounded-lg font-semibold flex items-center gap-1">
            <History className="w-3.5 h-3.5" /> Journal ({saved.journal?.length || 0})
          </button>
          <button
            onClick={save}
            disabled={!changed.length}
            className="px-3 py-1 bg-blue-600 text-white rounded-lg font-bold flex items-center gap-1 disabled:opacity-40"
          >
            <Save className="w-3.5 h-3.5" /> Enregistrer{changed.length ? ` (${changed.length})` : ''}
          </button>
        </div>
      </div>

      {showJournal && (
        <div className="max-h-40 overflow-auto border border-slate-200 rounded-lg divide-y divide-slate-100">
          {(saved.journal || []).length === 0 && <p className="p-2 text-slate-500">Aucune modification enregistrée.</p>}
          {[...(saved.journal || [])].reverse().map((j, i) => (
            <div key={i} className="p-1.5 flex gap-3">
              <span className="text-slate-500 w-32 shrink-0">{new Date(j.at).toLocaleString('fr-FR')}</span>
              <span className="font-semibold w-40 shrink-0">{j.par}</span>
              <span>{j.champ}</span>
            </div>
          ))}
        </div>
      )}

      <div ref={zoneRef} className="grid grid-cols-1 lg:grid-cols-2 gap-3 overflow-auto">
        <div className="flex flex-col gap-2 min-h-0">
          <div className="p-2 rounded-lg bg-slate-50 border border-slate-200 space-y-1">
            <div className="font-semibold text-slate-900">Organisation comptable (reprise de la lettre de mission)</div>
            {!lmType ? (
              <p className="text-slate-500">Type de lettre de mission non déterminé.</p>
            ) : (
              <>
                <p>
                  Tenue comptable et présentation des comptes — lettre de mission « <strong>{lmType.nom}</strong> »
                  {client.onboarding?.lmSigneeAt ? `, signée le ${new Date(client.onboarding.lmSigneeAt).toLocaleDateString('fr-FR')}` : ' (pas encore signée)'}.
                </p>
                {parClient === null ? (
                  <p className="text-slate-500">Répartition des travaux en cours de lecture…</p>
                ) : parClient.length ? (
                  <div>
                    <span className="font-semibold">Travaux réalisés par le client selon la LM :</span>
                    <ul className="list-disc pl-4 max-h-16 overflow-auto">
                      {parClient.slice(0, 10).map((t) => (
                        <li key={t.key}>{t.label}</li>
                      ))}
                      {parClient.length > 10 && <li>… et {parClient.length - 10} autre(s)</li>}
                    </ul>
                  </div>
                ) : (
                  <p>Tous les travaux du tableau de répartition sont réalisés par le cabinet.</p>
                )}
                <p className="text-[10px] text-slate-500">Pour modifier : onglet de la lettre de mission (répartition des travaux du client).</p>
              </>
            )}
          </div>

          <label className="flex-1 flex flex-col gap-1 min-h-[80px]">
            <span className="font-semibold">Particularités de l’activité</span>
            <textarea value={draft.particularites || ''} onChange={(e) => set('particularites', e.target.value)} className={`${input} flex-1 resize-none`} />
          </label>

          <div className="grid grid-cols-2 gap-2">
            <label className="space-y-1">
              <span className="font-semibold block">Logiciel de caisse</span>
              <input value={draft.logicielCaisse || ''} onChange={(e) => set('logicielCaisse', e.target.value)} placeholder="Aucun / nom du logiciel" className={input} />
            </label>
            <label className="space-y-1">
              <span className="font-semibold block">Logiciel de facturation</span>
              <input value={draft.logicielFacturation || ''} onChange={(e) => set('logicielFacturation', e.target.value)} placeholder="Aucun / nom du logiciel" className={input} />
            </label>
          </div>

          <div className="space-y-1">
            <div className="flex items-center justify-between">
              <span className="font-semibold">Banques ({banques.length})</span>
              <button onClick={() => set('banques', [...banques, { nom: '', synchroPennylane: false }])} className="text-blue-700 font-semibold flex items-center gap-1">
                <Plus className="w-3.5 h-3.5" /> Ajouter
              </button>
            </div>
            {banques.map((b, i) => {
              const upd = (patch: Partial<BanqueDossier>) => set('banques', banques.map((x, j) => (j === i ? { ...x, ...patch } : x)));
              return (
                <div key={i} className="flex items-center gap-2">
                  <input value={b.nom} onChange={(e) => upd({ nom: e.target.value })} placeholder="Banque (ex. Crédit Agricole compte pro)" className={input} />
                  <label className="flex items-center gap-1 whitespace-nowrap">
                    <input type="checkbox" checked={b.synchroPennylane} onChange={(e) => upd({ synchroPennylane: e.target.checked })} /> Synchro Pennylane
                  </label>
                  <button onClick={() => set('banques', banques.filter((_, j) => j !== i))} aria-label="Retirer la banque" className="text-rose-600">
                    <Trash2 className="w-3.5 h-3.5" />
                  </button>
                </div>
              );
            })}
          </div>
        </div>

        <div className="flex flex-col gap-2 min-h-0">
          <div className="p-2 rounded-lg border border-slate-200 space-y-1">
            <div className="font-semibold text-slate-900">Récupération des pièces</div>
            <div className="grid grid-cols-2 gap-2">
              <label className="space-y-1">
                <span className="block">Canal</span>
                <select value={draft.piecesCanal || ''} onChange={(e) => set('piecesCanal', e.target.value)} className={`${input} bg-white`}>
                  <option value="">—</option>
                  {CANAUX.map((c) => (
                    <option key={c}>{c}</option>
                  ))}
                </select>
              </label>
              <label className="space-y-1">
                <span className="block">Échéance (jour du mois suivant)</span>
                <input
                  type="number"
                  min={1}
                  max={31}
                  value={draft.piecesJourEcheance ?? 5}
                  onChange={(e) => set('piecesJourEcheance', Math.min(31, Math.max(1, Number(e.target.value) || 5)))}
                  className={input}
                />
              </label>
              <label className="space-y-1">
                <span className="block">Interlocuteur (pièces)</span>
                <input value={draft.piecesInterlocuteur || ''} onChange={(e) => set('piecesInterlocuteur', e.target.value)} className={input} />
              </label>
              <label className="space-y-1">
                <span className="block">Commentaire</span>
                <input value={draft.piecesCommentaire || ''} onChange={(e) => set('piecesCommentaire', e.target.value)} className={input} />
              </label>
            </div>
          </div>

          <label className="flex-1 flex flex-col gap-1 min-h-[80px]">
            <span className="font-semibold">Points de vigilance</span>
            <textarea value={draft.pointsVigilance || ''} onChange={(e) => set('pointsVigilance', e.target.value)} className={`${input} flex-1 resize-none`} />
          </label>

          <div className="space-y-1">
            <div className="flex items-center justify-between">
              <span className="font-semibold flex items-center gap-1">
                <Users className="w-3.5 h-3.5" /> Interlocuteurs
              </span>
              <button onClick={() => set('interlocuteurs', [...interlocuteurs, { nom: '' }])} className="text-blue-700 font-semibold flex items-center gap-1">
                <Plus className="w-3.5 h-3.5" /> Ajouter
              </button>
            </div>
            {interlocuteurs.map((it, i) => {
              const upd = (patch: Partial<InterlocuteurDossier>) => set('interlocuteurs', interlocuteurs.map((x, j) => (j === i ? { ...x, ...patch } : x)));
              return (
                <div key={i} className="grid grid-cols-[1fr_1fr_1fr_1fr_auto] gap-1.5">
                  <input value={it.nom} onChange={(e) => upd({ nom: e.target.value })} placeholder="Nom" className={input} />
                  <input value={it.fonction || ''} onChange={(e) => upd({ fonction: e.target.value })} placeholder="Fonction" className={input} />
                  <input value={it.tel || ''} onChange={(e) => upd({ tel: e.target.value })} placeholder="Téléphone" className={input} />
                  <input value={it.mail || ''} onChange={(e) => upd({ mail: e.target.value })} placeholder="E-mail" className={input} />
                  <button onClick={() => set('interlocuteurs', interlocuteurs.filter((_, j) => j !== i))} aria-label="Retirer l’interlocuteur" className="text-rose-600">
                    <Trash2 className="w-3.5 h-3.5" />
                  </button>
                </div>
              );
            })}
          </div>

          <div className="p-3 rounded-lg bg-amber-50 border border-amber-200 space-y-1.5">
            <div className="font-semibold text-amber-900 flex items-center gap-1.5">
              <FileLock2 className="w-4 h-4" /> Accès aux plateformes (identifiants, mots de passe)
            </div>
            <p className="text-amber-900">Jamais enregistrés dans le CRM : ils sont dans le fichier Excel « Accès » du dossier client sur le NAS.</p>
            {accesPath ? (
              <p className="font-mono break-all select-all bg-white border border-amber-200 rounded px-2 py-1">{accesPath}</p>
            ) : (
              <p className="text-amber-900">Le fichier sera déposé dans le dossier du client lors de la création de sa GED (après le N° de dossier).</p>
            )}
            <a
              href={`/api/onboarding/acces-modele${client.numClient ? `?dossier=${encodeURIComponent(folder)}` : ''}`}
              className="inline-flex items-center gap-1.5 px-2.5 py-1 border border-amber-300 bg-white rounded-lg font-semibold text-amber-900"
            >
              <Download className="w-3.5 h-3.5" /> Télécharger le modèle « Accès »
            </a>
          </div>
        </div>
      </div>
    </div>
  );
};
