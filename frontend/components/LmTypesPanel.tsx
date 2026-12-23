import React, { useEffect, useState } from 'react';
import { Download, Plus, Trash2, Upload } from 'lucide-react';
import { api } from '../serverSync';
import { LmTypeInfo, fetchLmTypes } from '../utils/lmTypes';
import { LmTasksEditor, LmTaskOverrides } from './LmTasksEditor';

const CRITERES: { id: LmTypeInfo['critereTva']; label: string }[] = [
  { id: 'tous', label: 'Tous les clients' },
  { id: 'assujetti', label: 'Clients soumis à la TVA' },
  { id: 'non_assujetti', label: 'Clients non soumis à la TVA (franchise)' },
];

/**
 * Paramètres › Lettres de mission : plusieurs types de lettre (TVA / non soumis…), chacun avec son fichier Word
 * conservé tel quel (publipostage relié à BDD.xlsm) et sa répartition des travaux de base.
 */
export const LmTypesPanel: React.FC = () => {
  const [types, setTypes] = useState<LmTypeInfo[]>([]);
  const [selected, setSelected] = useState<string>('standard');
  const [message, setMessage] = useState<string | null>(null);
  const [creating, setCreating] = useState<{ nom: string; description: string; critereTva: LmTypeInfo['critereTva']; copyFrom: string } | null>(null);

  const reload = () =>
    fetchLmTypes()
      .then(setTypes)
      .catch(() => setTypes([]));
  useEffect(() => {
    reload();
  }, []);

  const current = types.find((t) => t.id === selected) || types[0];
  const [controle, setControle] = useState<{ taches: number; reglagesBase: number; orphelins: string[] } | null>(null);
  const loadControle = (id?: string) => {
    if (!id) return;
    fetch(`/api/documents/lm-types/${id}/controle`, { credentials: 'same-origin' })
      .then((r) => (r.ok ? r.json() : null))
      .then(setControle)
      .catch(() => setControle(null));
  };
  useEffect(() => {
    loadControle(current?.id);
  }, [current?.id, current?.taches]);

  const update = async (id: string, patch: Partial<LmTypeInfo>) => {
    setTypes((list) => list.map((t) => (t.id === id ? { ...t, ...patch } : t)));
    const res = await api(`/api/documents/lm-types/${id}`, { method: 'PUT', body: JSON.stringify(patch) });
    if (!res.ok) setMessage(`Échec de l’enregistrement : ${(await res.json().catch(() => ({}))).error || res.status}`);
  };

  const create = async () => {
    if (!creating?.nom.trim()) return setMessage('Donnez un nom au nouveau type.');
    const res = await api('/api/documents/lm-types', { method: 'POST', body: JSON.stringify(creating) });
    const data = await res.json().catch(() => ({}));
    if (!res.ok) return setMessage(`Échec : ${data.error || res.status}`);
    setCreating(null);
    setSelected(data.id);
    setMessage(`✓ Type « ${data.nom} » créé : copie exacte du fichier Word et de la répartition du type choisi. Déposez son propre fichier Word si besoin.`);
    reload();
  };

  const remove = async (t: LmTypeInfo) => {
    if (!window.confirm(`Supprimer le type « ${t.nom} » et son fichier Word ? Les clients qui l’utilisent repasseront sur le type proposé par défaut.`)) return;
    const res = await api(`/api/documents/lm-types/${t.id}`, { method: 'DELETE' });
    setMessage(res.ok ? 'Type supprimé.' : `Échec : ${(await res.json().catch(() => ({}))).error}`);
    setSelected('standard');
    reload();
  };

  const uploadWord = async (t: LmTypeInfo, file?: File) => {
    if (!file) return;
    const res = await fetch(`/api/documents/lm-types/${t.id}/word`, {
      method: 'PUT',
      credentials: 'same-origin',
      headers: { 'X-Q3-Request': '1', 'Content-Type': 'application/octet-stream' },
      body: file,
    });
    const data = await res.json().catch(() => ({}));
    const c = data.controle;
    setMessage(
      !res.ok
        ? `Échec : ${data.error || res.status}`
        : `✓ Fichier Word du type « ${t.nom} » remplacé par ${file.name} (utilisé tel quel). ` +
            (c
              ? c.taches === 0
                ? '⚠ Aucun tableau de répartition des travaux trouvé dans ce fichier : la répartition ne pourra pas être reportée.'
                : `Tableau de répartition trouvé : ${c.taches} tâches. ` +
                  (c.orphelins.length
                    ? `⚠ ${c.orphelins.length} réglage(s) de la répartition de base ne correspondent plus à une tâche du nouveau fichier (tâche renommée ou supprimée) : vérifiez la répartition ci-dessous.`
                    : `Les ${c.reglagesBase} réglage(s) de la répartition de base sont bien reliés au nouveau fichier.`)
              : ''),
    );
    reload();
    loadControle(t.id);
  };

  return (
    <div className="bg-white border border-slate-200 rounded-2xl p-6 shadow-2xs space-y-4 text-xs">
      <div className="flex flex-wrap items-start justify-between gap-3">
        <div>
          <h3 className="text-base font-bold text-slate-900">Types de lettres de mission</h3>
          <p className="text-slate-500 text-[11px] mt-0.5 max-w-3xl">
            Chaque type a son fichier Word, utilisé exactement tel quel : seuls les champs de fusion (RAISON_SOCIALE, HONO_HT…) sont remplis, comme un
            publipostage. Le fichier reste relié à BDD.xlsm et fonctionne aussi sans le CRM. La répartition des travaux définie ici sert de base pour
            chaque client, qui n’a plus qu’à être ajustée.
          </p>
        </div>
        <button onClick={() => setCreating({ nom: '', description: '', critereTva: 'non_assujetti', copyFrom: current?.id || 'standard' })} className="px-3 py-2 bg-blue-600 text-white font-bold rounded-lg flex items-center gap-1.5">
          <Plus className="w-4 h-4" /> Nouveau type
        </button>
      </div>

      {message && (
        <div className="p-2.5 rounded-lg bg-slate-100 text-slate-800 flex justify-between gap-2">
          <span>{message}</span>
          <button onClick={() => setMessage(null)} aria-label="Fermer">
            ✕
          </button>
        </div>
      )}

      {creating && (
        <div className="p-3 rounded-xl border border-blue-200 bg-blue-50/50 grid grid-cols-1 md:grid-cols-4 gap-2 items-end">
          <label className="space-y-1">
            <span className="font-semibold block">Nom</span>
            <input value={creating.nom} onChange={(e) => setCreating({ ...creating, nom: e.target.value })} placeholder="ex. Client non soumis à la TVA" className="w-full p-1.5 border border-slate-300 rounded" />
          </label>
          <label className="space-y-1">
            <span className="font-semibold block">Proposé pour</span>
            <select value={creating.critereTva} onChange={(e) => setCreating({ ...creating, critereTva: e.target.value as any })} className="w-full p-1.5 border border-slate-300 rounded bg-white">
              {CRITERES.map((c) => (
                <option key={c.id} value={c.id}>
                  {c.label}
                </option>
              ))}
            </select>
          </label>
          <label className="space-y-1">
            <span className="font-semibold block">Partir du type</span>
            <select value={creating.copyFrom} onChange={(e) => setCreating({ ...creating, copyFrom: e.target.value })} className="w-full p-1.5 border border-slate-300 rounded bg-white">
              {types.map((t) => (
                <option key={t.id} value={t.id}>
                  {t.nom}
                </option>
              ))}
            </select>
          </label>
          <div className="flex gap-2">
            <button onClick={create} className="px-3 py-2 bg-blue-600 text-white font-bold rounded-lg">
              Créer
            </button>
            <button onClick={() => setCreating(null)} className="px-3 py-2 text-slate-600">
              Annuler
            </button>
          </div>
        </div>
      )}

      <div className="flex flex-wrap gap-1.5">
        {types.map((t) => (
          <button
            key={t.id}
            onClick={() => setSelected(t.id)}
            className={`px-3 py-1.5 rounded-lg border font-semibold ${current?.id === t.id ? 'bg-[#0b192c] text-white border-[#0b192c]' : 'bg-white border-slate-300 text-slate-700'}`}
          >
            {t.nom}
          </button>
        ))}
      </div>

      {current && (
        <div className="space-y-3 border border-slate-200 rounded-xl p-4">
          <div className="grid grid-cols-1 md:grid-cols-3 gap-3">
            <label className="space-y-1">
              <span className="font-semibold block">Nom du type</span>
              <input defaultValue={current.nom} key={`n-${current.id}`} onBlur={(e) => e.target.value.trim() && e.target.value !== current.nom && update(current.id, { nom: e.target.value })} className="w-full p-1.5 border border-slate-300 rounded" />
            </label>
            <label className="space-y-1">
              <span className="font-semibold block">Proposé automatiquement pour</span>
              <select value={current.critereTva} onChange={(e) => update(current.id, { critereTva: e.target.value as any })} className="w-full p-1.5 border border-slate-300 rounded bg-white">
                {CRITERES.map((c) => (
                  <option key={c.id} value={c.id}>
                    {c.label}
                  </option>
                ))}
              </select>
            </label>
            <label className="space-y-1">
              <span className="font-semibold block">Description</span>
              <input defaultValue={current.description || ''} key={`d-${current.id}`} onBlur={(e) => e.target.value !== (current.description || '') && update(current.id, { description: e.target.value })} className="w-full p-1.5 border border-slate-300 rounded" />
            </label>
          </div>

          <div className="flex flex-wrap items-center gap-2">
            <a href={`/api/documents/lm-types/${current.id}/word`} className="px-3 py-2 border border-slate-300 rounded-lg font-semibold flex items-center gap-1.5">
              <Download className="w-3.5 h-3.5" /> Télécharger le fichier Word du type
            </a>
            <label className="px-3 py-2 border border-slate-300 rounded-lg font-semibold flex items-center gap-1.5 cursor-pointer">
              <Upload className="w-3.5 h-3.5" /> Déposer un autre fichier Word
              <input type="file" accept=".docx" className="hidden" onChange={(e) => uploadWord(current, e.target.files?.[0])} />
            </label>
            {!current.builtin && (
              <button onClick={() => remove(current)} className="px-3 py-2 border border-rose-300 text-rose-700 rounded-lg font-semibold flex items-center gap-1.5">
                <Trash2 className="w-3.5 h-3.5" /> Supprimer ce type
              </button>
            )}
          </div>

          {controle && (
            <div className={`p-2.5 rounded-lg border ${controle.taches === 0 || controle.orphelins.length ? 'bg-amber-50 border-amber-200 text-amber-900' : 'bg-emerald-50 border-emerald-200 text-emerald-900'}`}>
              {controle.taches === 0 ? (
                <>⚠ Aucun tableau de répartition des travaux trouvé dans le fichier Word de ce type.</>
              ) : controle.orphelins.length ? (
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <span>
                    ⚠ Lien à vérifier : {controle.orphelins.length} réglage(s) de base visent des tâches absentes du fichier Word actuel ({controle.taches} tâches trouvées).
                  </span>
                  <button
                    onClick={() => {
                      const kept = Object.fromEntries(Object.entries(current.taches || {}).filter(([k]) => !controle.orphelins.includes(k)));
                      update(current.id, { taches: kept });
                    }}
                    className="px-2.5 py-1 bg-amber-600 text-white rounded-lg font-bold"
                  >
                    Retirer ces réglages
                  </button>
                </div>
              ) : (
                <>✓ Lien vérifié : le tableau du fichier Word compte {controle.taches} tâches, et les {controle.reglagesBase} réglage(s) de base y correspondent tous.</>
              )}
            </div>
          )}

          <LmTasksEditor
            key={current.id}
            typeId={current.id}
            mode="type"
            defaultOpen
            overrides={current.taches || {}}
            onChange={(o: LmTaskOverrides) => update(current.id, { taches: o })}
          />
        </div>
      )}
    </div>
  );
};
