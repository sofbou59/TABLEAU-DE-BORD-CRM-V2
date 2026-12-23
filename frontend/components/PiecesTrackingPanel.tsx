import React, { useEffect, useMemo, useRef, useState } from 'react';
import { CheckCircle2, Clock, FileUp, FolderInput, Loader2, Mail, XCircle, AlertTriangle, Eye } from 'lucide-react';
import { PieceStatut, PieceSuivi, ProspectClient } from '../types';
import { GED_RUBRIQUES, PIECES_INBOX, PieceDemandeeConfig, defaultRubrique, getStoredPiecesDemandees, piecesEntree } from '../utils/piecesConfig';
import { FILES_UPDATED_EVENT, StoredFile, clientFileUrl, listClientFiles, moveClientFile, uploadClientFile } from '../utils/filesApi';
import { structuresOf } from '../utils/lmValues';

export const PIECE_STATUTS: Record<PieceStatut, { label: string; cls: string }> = {
  a_demander: { label: 'À demander', cls: 'bg-slate-100 text-slate-700 border-slate-200' },
  demandee: { label: 'Demandée', cls: 'bg-blue-50 text-blue-800 border-blue-200' },
  recue: { label: 'Reçue', cls: 'bg-cyan-50 text-cyan-800 border-cyan-200' },
  a_controler: { label: 'À contrôler', cls: 'bg-amber-50 text-amber-800 border-amber-200' },
  validee: { label: 'Validée', cls: 'bg-emerald-50 text-emerald-800 border-emerald-200' },
  refusee: { label: 'Refusée / incomplète', cls: 'bg-rose-50 text-rose-800 border-rose-200' },
  non_applicable: { label: 'Non applicable', cls: 'bg-white text-slate-400 border-slate-200 line-through' },
};

/** Pièces du catalogue qui concernent ce dossier (compta et/ou paie). */
export function piecesForClient(client: ProspectClient, catalog = getStoredPiecesDemandees()): PieceDemandeeConfig[] {
  const st = structuresOf(client);
  return piecesEntree(catalog, { societeACreer: client.isSocieteACreer }).filter((p) =>
    p.category === 'social' ? st.social || (client.effectif || 0) > 0 || p.categoryLabel.includes('TNS') : st.compta,
  );
}

export const pieceStatut = (client: ProspectClient, id: string): PieceStatut => client.pieces?.[id]?.statut || 'a_demander';

/** Récapitulatif utilisé avant la lettre de mission et l'entrée en base. */
export function piecesSummary(client: ProspectClient) {
  const pieces = piecesForClient(client);
  const by = (s: PieceStatut[]) => pieces.filter((p) => s.includes(pieceStatut(client, p.id)));
  return {
    total: pieces.length,
    aDemander: by(['a_demander']),
    enAttente: by(['demandee']),
    aControler: by(['recue', 'a_controler']),
    validees: by(['validee']),
    refusees: by(['refusee']),
    nonApplicables: by(['non_applicable']),
    obligatoiresNonValidees: pieces.filter((p) => p.mandatory && !['validee', 'non_applicable'].includes(pieceStatut(client, p.id))),
  };
}

interface Props {
  client: ProspectClient;
  userName: string;
  onUpdate: (c: ProspectClient) => void;
  onOpenRequestEmail: () => void;
}

const today = () => new Date().toISOString();
const frDate = (iso?: string) => (iso ? new Date(iso).toLocaleDateString('fr-FR') : '—');
const FILTERS: { id: 'tout' | PieceStatut | 'attente'; label: string }[] = [
  { id: 'tout', label: 'Toutes' },
  { id: 'a_demander', label: 'À demander' },
  { id: 'attente', label: 'En attente du client' },
  { id: 'a_controler', label: 'Reçues à contrôler' },
  { id: 'validee', label: 'Validées' },
  { id: 'refusee', label: 'Refusées / incomplètes' },
];

/**
 * Suivi des pièces demandées : statut enregistré en base pour chaque pièce, document reçu rangé dans la GED,
 * contrôle et validation par le collaborateur, classement dans la bonne rubrique du dossier.
 * Une pièce n'est « reçue » que si un document est déposé ou si le collaborateur le confirme explicitement.
 */
export const PiecesTrackingPanel: React.FC<Props> = ({ client, userName, onUpdate, onOpenRequestEmail }) => {
  const pieces = useMemo(() => piecesForClient(client), [client.structures, client.effectif]);
  const [files, setFiles] = useState<StoredFile[]>([]);
  const [busy, setBusy] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [filter, setFilter] = useState<(typeof FILTERS)[number]['id']>('tout');
  const [targets, setTargets] = useState<Record<string, string>>({});
  const uploadFor = useRef<string | null>(null);
  const fileInput = useRef<HTMLInputElement>(null);
  const latest = useRef(client);
  latest.current = client;
  const socialOnly = !structuresOf(client).compta;

  const refreshFiles = () => listClientFiles(client.id).then(setFiles).catch(() => setFiles([]));
  useEffect(() => {
    refreshFiles();
    const onFiles = (e: Event) => (e as CustomEvent).detail?.clientId === client.id && refreshFiles();
    window.addEventListener(FILES_UPDATED_EVENT, onFiles);
    return () => window.removeEventListener(FILES_UPDATED_EVENT, onFiles);
  }, [client.id]);

  const setPiece = (id: string, patch: Partial<PieceSuivi>, log?: string) => {
    const cur = latest.current;
    const prev: PieceSuivi = cur.pieces?.[id] || { statut: 'a_demander' };
    const next: ProspectClient = {
      ...cur,
      pieces: { ...(cur.pieces || {}), [id]: { ...prev, ...patch } },
      historique: log ? [...(cur.historique || []), { at: new Date().toLocaleString('fr-FR'), msg: log }] : cur.historique,
    };
    latest.current = next;
    onUpdate(next);
  };

  const fileExists = (f?: { folder: string; name: string }) => Boolean(f && files.some((x) => x.folder === f.folder && x.name === f.name));

  const handleUpload = async (piece: PieceDemandeeConfig, file: File) => {
    setBusy(piece.id);
    setError(null);
    try {
      const ext = (/\.[a-z0-9]{1,5}$/i.exec(file.name)?.[0] || '').toLowerCase();
      const name = await uploadClientFile(client.id, PIECES_INBOX, file, `${piece.label.slice(0, 80)}${ext}`.replace(/[\\/:*?"<>|]/g, ' '));
      setPiece(piece.id, { statut: 'a_controler', recueAt: today(), fichier: { folder: PIECES_INBOX, name } }, `Pièce reçue : ${piece.label} (${userName})`);
      await refreshFiles();
    } catch (e: any) {
      setError(`Dépôt impossible : ${e.message}`);
    } finally {
      setBusy(null);
    }
  };

  const classify = async (piece: PieceDemandeeConfig) => {
    const s = latest.current.pieces?.[piece.id];
    if (!s?.fichier) return;
    const target = targets[piece.id] || (socialOnly && piece.category === 'social' ? 'S_SALARIES' : defaultRubrique(piece));
    setBusy(piece.id);
    setError(null);
    try {
      const moved = await moveClientFile(client.id, s.fichier.folder, s.fichier.name, target);
      const label = GED_RUBRIQUES.find((r) => r.id === target)?.label || target;
      setPiece(piece.id, { fichier: { folder: moved.folder, name: moved.name } }, `Pièce classée : ${piece.label} → ${label}${moved.duplicate ? ' (déjà présente, doublon évité)' : ''}`);
      await refreshFiles();
    } catch (e: any) {
      setError(`Classement impossible : ${e.message}`);
    } finally {
      setBusy(null);
    }
  };

  const markReceivedWithoutFile = (piece: PieceDemandeeConfig) => {
    if (!window.confirm(`Confirmer la réception de « ${piece.label} » sans document déposé dans le CRM ?\n(ex. information donnée par téléphone ou document rangé ailleurs)`)) return;
    setPiece(piece.id, { statut: 'a_controler', recueAt: today() }, `Réception confirmée sans document : ${piece.label} (${userName})`);
  };

  const validate = (piece: PieceDemandeeConfig) =>
    setPiece(piece.id, { statut: 'validee', valideeAt: today(), valideePar: userName }, `Pièce validée : ${piece.label} (${userName})`);

  const refuse = (piece: PieceDemandeeConfig) => {
    const reason = window.prompt(`Motif du refus de « ${piece.label} » (illisible, expirée, incomplète…) :`, latest.current.pieces?.[piece.id]?.commentaire || '');
    if (reason === null) return;
    if (!reason.trim()) return alert('Indiquez le motif du refus.');
    setPiece(piece.id, { statut: 'refusee', commentaire: reason.trim(), valideeAt: undefined }, `Pièce refusée : ${piece.label} — ${reason.trim()}`);
  };

  const sum = piecesSummary(client);
  const visible = pieces.filter((p) => {
    const st = pieceStatut(client, p.id);
    if (filter === 'tout') return true;
    if (filter === 'attente') return st === 'demandee';
    if (filter === 'a_controler') return st === 'recue' || st === 'a_controler';
    return st === filter;
  });

  const counters = [
    { label: 'À demander', n: sum.aDemander.length, cls: 'text-slate-700', f: 'a_demander' as const },
    { label: 'En attente du client', n: sum.enAttente.length, cls: 'text-blue-700', f: 'attente' as const },
    { label: 'Reçues à contrôler', n: sum.aControler.length, cls: 'text-amber-700', f: 'a_controler' as const },
    { label: 'Validées', n: sum.validees.length, cls: 'text-emerald-700', f: 'validee' as const },
    { label: 'Refusées / incomplètes', n: sum.refusees.length, cls: 'text-rose-700', f: 'refusee' as const },
  ];

  return (
    <div className="space-y-4 text-xs">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div>
          <h3 className="font-bold text-sm text-slate-900">Suivi des pièces du dossier</h3>
          <p className="text-slate-500">
            {sum.validees.length}/{sum.total - sum.nonApplicables.length} pièces validées · {sum.obligatoiresNonValidees.length} pièce(s) obligatoire(s) restant à valider
          </p>
        </div>
        <button onClick={onOpenRequestEmail} className="px-4 py-2 bg-blue-600 hover:bg-blue-700 text-white font-bold rounded-xl flex items-center gap-2">
          <Mail className="w-4 h-4" /> Demander les pièces au client (e-mail)
        </button>
      </div>

      <div className="grid grid-cols-2 sm:grid-cols-5 gap-2">
        {counters.map((c) => (
          <button
            key={c.f}
            onClick={() => setFilter(filter === c.f ? 'tout' : c.f)}
            className={`p-3 rounded-xl border text-left ${filter === c.f ? 'border-blue-500 ring-2 ring-blue-500/20 bg-white' : 'border-slate-200 bg-slate-50 hover:bg-white'}`}
          >
            <div className={`text-xl font-black ${c.cls}`}>{c.n}</div>
            <div className="text-slate-600 font-semibold">{c.label}</div>
          </button>
        ))}
      </div>

      <div className="flex flex-wrap gap-1.5">
        {FILTERS.map((f) => (
          <button key={f.id} onClick={() => setFilter(f.id)} className={`px-2.5 py-1 rounded-full border font-semibold ${filter === f.id ? 'bg-[#0b192c] text-white border-[#0b192c]' : 'bg-white border-slate-300 text-slate-600'}`}>
            {f.label}
          </button>
        ))}
      </div>

      {error && (
        <div role="alert" className="p-2.5 rounded-lg bg-rose-50 border border-rose-200 text-rose-800 font-semibold">
          {error}
        </div>
      )}

      <input
        ref={fileInput}
        type="file"
        className="hidden"
        onChange={(e) => {
          const f = e.target.files?.[0];
          const piece = pieces.find((p) => p.id === uploadFor.current);
          if (f && piece) handleUpload(piece, f);
          e.target.value = '';
        }}
      />

      <div className="overflow-x-auto border border-slate-200 rounded-xl">
        <table className="w-full min-w-[960px]">
          <thead className="bg-slate-50 text-left text-slate-500">
            <tr>
              <th className="p-2.5">Pièce</th>
              <th className="p-2.5">Statut</th>
              <th className="p-2.5">Reçue le</th>
              <th className="p-2.5">Document</th>
              <th className="p-2.5">Commentaire</th>
              <th className="p-2.5">Contrôle</th>
              <th className="p-2.5">Classement GED</th>
            </tr>
          </thead>
          <tbody>
            {visible.map((piece) => {
              const s = client.pieces?.[piece.id];
              const st = s?.statut || 'a_demander';
              const meta = PIECE_STATUTS[st];
              const hasFile = fileExists(s?.fichier);
              const classed = hasFile && s!.fichier!.folder !== PIECES_INBOX;
              const target = targets[piece.id] || (socialOnly && piece.category === 'social' ? 'S_SALARIES' : defaultRubrique(piece));
              return (
                <tr key={piece.id} className="border-t border-slate-100 align-top">
                  <td className="p-2.5 max-w-[260px]">
                    <div className="font-semibold text-slate-900">{piece.label}</div>
                    <div className="text-[10px] text-slate-500">
                      {piece.category === 'social' ? 'Social' : 'Comptable & fiscal'}
                      {piece.mandatory && <span className="ml-1 text-rose-600 font-bold">· obligatoire</span>}
                    </div>
                  </td>
                  <td className="p-2.5">
                    <span className={`inline-block px-2 py-0.5 rounded-full border font-bold ${meta.cls}`}>{meta.label}</span>
                    {s?.demandeeAt && st === 'demandee' && <div className="text-[10px] text-slate-500 mt-0.5">demandée le {frDate(s.demandeeAt)}</div>}
                    {st === 'validee' && <div className="text-[10px] text-slate-500 mt-0.5">le {frDate(s?.valideeAt)} par {s?.valideePar}</div>}
                  </td>
                  <td className="p-2.5 whitespace-nowrap">{frDate(s?.recueAt)}</td>
                  <td className="p-2.5">
                    {hasFile ? (
                      <a href={clientFileUrl(client.id, s!.fichier!.folder, s!.fichier!.name)} target="_blank" rel="noreferrer" className="text-blue-700 font-semibold hover:underline flex items-center gap-1 max-w-[200px]">
                        <Eye className="w-3.5 h-3.5 shrink-0" /> <span className="truncate">{s!.fichier!.name}</span>
                      </a>
                    ) : s?.fichier ? (
                      <span className="text-rose-700 flex items-center gap-1"><AlertTriangle className="w-3.5 h-3.5" /> fichier introuvable</span>
                    ) : null}
                    <div className="flex flex-wrap gap-1 mt-1">
                      <button
                        disabled={busy === piece.id}
                        onClick={() => {
                          uploadFor.current = piece.id;
                          fileInput.current?.click();
                        }}
                        className="px-2 py-1 border border-slate-300 rounded-lg font-semibold flex items-center gap-1 hover:bg-slate-50 disabled:opacity-50"
                      >
                        {busy === piece.id ? <Loader2 className="w-3 h-3 animate-spin" /> : <FileUp className="w-3 h-3" />} {hasFile ? 'Remplacer' : 'Déposer'}
                      </button>
                      {!s?.recueAt && (
                        <button onClick={() => markReceivedWithoutFile(piece)} className="px-2 py-1 text-slate-500 hover:text-slate-800 underline">
                          reçue sans fichier
                        </button>
                      )}
                    </div>
                  </td>
                  <td className="p-2.5">
                    <textarea
                      rows={2}
                      value={s?.commentaire || ''}
                      onChange={(e) => setPiece(piece.id, { commentaire: e.target.value })}
                      placeholder="Commentaire…"
                      className="w-44 p-1.5 border border-slate-200 rounded-lg"
                    />
                  </td>
                  <td className="p-2.5">
                    <div className="flex flex-col gap-1">
                      {st === 'a_demander' && (
                        <button onClick={() => setPiece(piece.id, { statut: 'demandee', demandeeAt: today() }, `Pièce demandée : ${piece.label}`)} className="px-2 py-1 border border-blue-300 text-blue-800 rounded-lg font-semibold flex items-center gap-1">
                          <Clock className="w-3 h-3" /> Marquer demandée
                        </button>
                      )}
                      {(st === 'a_demander' || st === 'demandee') && (
                        <button
                          onClick={() => setPiece(piece.id, { statut: 'non_applicable' }, `Pièce non applicable à ce dossier : ${piece.label}`)}
                          className="px-2 py-1 text-slate-500 underline text-left"
                          title="Pièce sans objet pour ce dossier (ex. pas de salarié, pas de bail)"
                        >
                          Non applicable
                        </button>
                      )}
                      {st === 'non_applicable' && (
                        <button onClick={() => setPiece(piece.id, { statut: 'a_demander' }, `Pièce de nouveau requise : ${piece.label}`)} className="px-2 py-1 text-blue-700 underline text-left">
                          Rétablir
                        </button>
                      )}
                      {(st === 'recue' || st === 'a_controler' || st === 'refusee') && s?.recueAt && (
                        <button onClick={() => validate(piece)} className="px-2 py-1 bg-emerald-600 text-white rounded-lg font-bold flex items-center gap-1">
                          <CheckCircle2 className="w-3 h-3" /> Valider
                        </button>
                      )}
                      {(st === 'recue' || st === 'a_controler' || st === 'validee') && (
                        <button onClick={() => refuse(piece)} className="px-2 py-1 border border-rose-300 text-rose-700 rounded-lg font-semibold flex items-center gap-1">
                          <XCircle className="w-3 h-3" /> Refuser
                        </button>
                      )}
                    </div>
                  </td>
                  <td className="p-2.5">
                    {hasFile ? (
                      <div className="flex flex-col gap-1">
                        <select
                          value={target}
                          onChange={(e) => setTargets({ ...targets, [piece.id]: e.target.value })}
                          className="p-1.5 border border-slate-300 rounded-lg max-w-[220px]"
                        >
                          {GED_RUBRIQUES.map((r) => (
                            <option key={r.id} value={r.id}>
                              {r.label}
                            </option>
                          ))}
                        </select>
                        {classed && s!.fichier!.folder === target ? (
                          <span className="text-emerald-700 font-semibold flex items-center gap-1">
                            <CheckCircle2 className="w-3 h-3" /> Classée
                          </span>
                        ) : (
                          <button
                            disabled={busy === piece.id || st !== 'validee'}
                            title={st !== 'validee' ? 'Validez la pièce avant de la classer' : ''}
                            onClick={() => classify(piece)}
                            className="px-2 py-1 bg-[#0b192c] text-white rounded-lg font-bold flex items-center gap-1 disabled:opacity-40"
                          >
                            <FolderInput className="w-3 h-3" /> {classed ? 'Déplacer' : 'Classer dans la GED'}
                          </button>
                        )}
                      </div>
                    ) : (
                      <span className="text-slate-400">—</span>
                    )}
                  </td>
                </tr>
              );
            })}
            {!visible.length && (
              <tr>
                <td colSpan={7} className="p-4 text-center text-slate-500">
                  Aucune pièce dans ce filtre.
                </td>
              </tr>
            )}
          </tbody>
        </table>
      </div>
    </div>
  );
};
