import React, { useEffect, useMemo, useState } from 'react';
import { Loader2, RotateCcw } from 'lucide-react';

export interface LmTask {
  key: string;
  section: string;
  label: string;
  cabinet: boolean;
  client: boolean;
  autres: boolean;
  periodicite: string;
}

export type LmTaskOverrides = Record<string, { cabinet?: boolean; client?: boolean; autres?: boolean; periodicite?: string }>;

const PERIODICITES: { id: string; label: string }[] = [
  { id: 'M', label: 'Mois' },
  { id: 'T', label: 'Trimestre' },
  { id: 'A', label: 'Année' },
  { id: 'P', label: 'Ponctuel' },
  { id: 'ND', label: 'Non défini' },
];

const apply = (t: LmTask, o?: LmTaskOverrides[string]): LmTask => ({ ...t, ...(o || {}) });

interface Props {
  /** Type de lettre de mission dont le fichier Word fournit les tâches */
  typeId: string;
  /**
   * client : on part de la répartition de base du type et on enregistre les écarts du client ;
   * type : on règle la répartition de base du type (écarts par rapport au fichier Word).
   */
  mode: 'client' | 'type';
  overrides: LmTaskOverrides;
  onChange: (overrides: LmTaskOverrides) => void;
  defaultOpen?: boolean;
}

/**
 * Tableau de répartition des travaux (annexe 1). Les tâches viennent du fichier Word du type de lettre de mission ;
 * la répartition de base est réglée une fois par type, puis adaptée d'un clic pour chaque client.
 */
export const LmTasksEditor: React.FC<Props> = ({ typeId, mode, overrides, onChange, defaultOpen = false }) => {
  const [data, setData] = useState<{ tasks: LmTask[]; base: LmTaskOverrides } | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [open, setOpen] = useState(defaultOpen);

  useEffect(() => {
    setData(null);
    fetch(`/api/documents/lm-tasks?type=${encodeURIComponent(typeId)}`, { credentials: 'same-origin' })
      .then(async (r) => (r.ok ? r.json() : Promise.reject(new Error((await r.json().catch(() => ({}))).error || `Erreur ${r.status}`))))
      .then((d) => setData({ tasks: d.tasks, base: d.base || {} }))
      .catch((e) => setError(e.message));
  }, [typeId]);

  // Point de départ : le Word (mode type) ou la répartition de base du type (mode client)
  const start = useMemo(() => (data ? data.tasks.map((t) => (mode === 'client' ? apply(t, data.base[t.key]) : t)) : []), [data, mode]);
  const changed = start.filter((t) => overrides[t.key]).length;
  // Réglages qui ne correspondent plus à une tâche (fichier Word remplacé, tâche renommée)
  const orphans = data ? Object.keys(overrides).filter((k) => !data.tasks.some((t) => t.key === k)) : [];

  const set = (t: LmTask, patch: Partial<LmTask>) => {
    const next = { ...apply(t, overrides[t.key]), ...patch };
    const o: Record<string, any> = {};
    // Seuls les écarts par rapport au point de départ sont enregistrés
    for (const f of ['cabinet', 'client', 'autres', 'periodicite'] as const) if (next[f] !== t[f]) o[f] = next[f];
    const all = { ...overrides };
    if (Object.keys(o).length) all[t.key] = o;
    else delete all[t.key];
    onChange(all);
  };

  if (error) return <p className="text-rose-700 font-semibold">Tableau de répartition indisponible : {error}</p>;

  let section = '';
  return (
    <div className="border border-slate-200 rounded-xl bg-white text-xs">
      <button type="button" onClick={() => setOpen((v) => !v)} className="w-full flex flex-wrap items-center justify-between gap-2 p-3 text-left">
        <span className="font-bold text-slate-900">
          Tableau de répartition des travaux (annexe 1)
          <span className="ml-2 font-normal text-slate-500">
            {data
              ? `${data.tasks.length} tâches · ${
                  changed ? `${changed} adaptée(s) ${mode === 'client' ? 'pour ce client' : 'par rapport au Word'}` : mode === 'client' ? 'répartition de base du type' : 'identique au fichier Word'
                }`
              : 'chargement…'}
          </span>
        </span>
        <span className="text-blue-700 font-semibold">{open ? 'Masquer' : mode === 'client' ? 'Adapter au client' : 'Régler la répartition de base'}</span>
      </button>
      {orphans.length > 0 && (
        <div className="mx-3 mb-2 p-2 rounded-lg bg-amber-50 border border-amber-200 text-amber-900 flex flex-wrap items-center justify-between gap-2">
          <span>⚠ {orphans.length} adaptation(s) enregistrée(s) visent des tâches absentes du modèle Word actuel (modèle remplacé ?).</span>
          <button
            type="button"
            onClick={() => onChange(Object.fromEntries(Object.entries(overrides).filter(([k]) => !orphans.includes(k))))}
            className="px-2 py-1 bg-amber-600 text-white rounded font-bold"
          >
            Retirer
          </button>
        </div>
      )}
      {open && (
        <div className="border-t border-slate-200 p-3 space-y-2">
          {!data ? (
            <Loader2 className="w-4 h-4 animate-spin" />
          ) : (
            <>
              <div className="flex flex-wrap items-center justify-between gap-2 text-slate-600">
                <span>
                  {mode === 'client'
                    ? 'Pré-rempli avec la répartition de base du type de lettre : ne modifiez que ce qui change pour ce client.'
                    : 'Répartition proposée par défaut pour tous les clients de ce type de lettre.'}
                </span>
                {changed > 0 && (
                  <button type="button" onClick={() => onChange({})} className="flex items-center gap-1 text-slate-700 underline">
                    <RotateCcw className="w-3.5 h-3.5" /> {mode === 'client' ? 'Revenir à la répartition de base' : 'Revenir au fichier Word'}
                  </button>
                )}
              </div>
              <div className="overflow-x-auto">
                <table className="w-full min-w-[640px]">
                  <thead className="text-left text-slate-500 bg-slate-50">
                    <tr>
                      <th className="p-2">Tâche</th>
                      <th className="p-2 text-center w-20">Cabinet</th>
                      <th className="p-2 text-center w-20">Client</th>
                      <th className="p-2 text-center w-24">Autres intervenants</th>
                      <th className="p-2 w-32">Périodicité</th>
                    </tr>
                  </thead>
                  <tbody>
                    {start.map((t) => {
                      const e = apply(t, overrides[t.key]);
                      const head = t.section !== section ? (section = t.section) : null;
                      return (
                        <React.Fragment key={t.key}>
                          {head && (
                            <tr>
                              <td colSpan={5} className="pt-3 pb-1 px-2 font-bold text-[#1f497d] uppercase text-[11px]">
                                {head}
                              </td>
                            </tr>
                          )}
                          <tr className={`border-t border-slate-100 ${overrides[t.key] ? 'bg-amber-50/60' : ''}`}>
                            <td className="p-2">{t.label}</td>
                            {(['cabinet', 'client', 'autres'] as const).map((f) => (
                              <td key={f} className="p-2 text-center">
                                <input
                                  type="checkbox"
                                  aria-label={`${t.label} — ${f}`}
                                  checked={e[f]}
                                  onChange={(ev) => set(t, { [f]: ev.target.checked })}
                                  className="w-4 h-4 accent-blue-600 cursor-pointer"
                                />
                              </td>
                            ))}
                            <td className="p-2">
                              <select value={e.periodicite} onChange={(ev) => set(t, { periodicite: ev.target.value })} className="p-1 border border-slate-300 rounded bg-white">
                                {PERIODICITES.map((p) => (
                                  <option key={p.id} value={p.id}>
                                    {p.id} — {p.label}
                                  </option>
                                ))}
                              </select>
                            </td>
                          </tr>
                        </React.Fragment>
                      );
                    })}
                  </tbody>
                </table>
              </div>
            </>
          )}
        </div>
      )}
    </div>
  );
};
