import React, { useRef, useState } from 'react';
import { Plus, Save, Trash2 } from 'lucide-react';
import { CabinetAdvancedSettings, CustomEmailTemplate } from '../utils/cabinetSettingsStorage';
import { EMAIL_VARIABLES, unknownVariables } from '../utils/emailVariables';

interface Props {
  settings: CabinetAdvancedSettings;
  onSave: (next: CabinetAdvancedSettings) => void;
  /** Entité affichée (sous-onglet Q3 Expertise / Q3 Social) ; absent = toutes */
  structure?: 'compta' | 'social';
}

const EMPTY: Omit<CustomEmailTemplate, 'id'> = {
  nom: '',
  destinataire: 'client',
  structure: 'compta',
  objet: '',
  corps: 'Bonjour {REPRESENTANT},\n\n\n\nCordialement,',
};

/** Bibliothèque des variables : un clic insère la variable à l'endroit du curseur. */
export const EmailVariablesLibrary: React.FC<{ onInsert: (token: string) => void }> = ({ onInsert }) => {
  const familles = Array.from(new Set(EMAIL_VARIABLES.map((v) => v.famille)));
  return (
    <div className="space-y-2">
      <div className="font-bold text-slate-900">Bibliothèque des variables</div>
      <p className="text-slate-500 text-[11px]">Cliquez pour insérer. Les variables sont remplies avec les données du dossier au moment de l’envoi ; la signature est ajoutée automatiquement.</p>
      {familles.map((f) => (
        <div key={f}>
          <div className="text-[10px] font-bold uppercase text-slate-400 mt-1">{f}</div>
          <div className="flex flex-wrap gap-1 mt-0.5">
            {EMAIL_VARIABLES.filter((v) => v.famille === f).map((v) => (
              <button
                key={v.token}
                type="button"
                title={v.label}
                onMouseDown={(e) => e.preventDefault()}
                onClick={() => onInsert(`{${v.token}}`)}
                className="px-1.5 py-0.5 rounded border border-blue-200 bg-blue-50 text-blue-800 font-mono text-[10px] hover:bg-blue-100"
              >
                {`{${v.token}}`}
              </button>
            ))}
          </div>
        </div>
      ))}
    </div>
  );
};

/** Paramètres › 6 : modèles d'e-mail créés par l'administrateur. */
export const CustomEmailTemplatesPanel: React.FC<Props> = ({ settings, onSave, structure }) => {
  const all = settings.customEmailTemplates || [];
  const list = structure ? all.filter((t) => (t.structure || 'compta') === structure) : all;
  const [editing, setEditing] = useState<CustomEmailTemplate | null>(null);
  const [focus, setFocus] = useState<'objet' | 'corps'>('corps');
  const objetRef = useRef<HTMLInputElement>(null);
  const corpsRef = useRef<HTMLTextAreaElement>(null);

  const insert = (token: string) => {
    if (!editing) return;
    const el = focus === 'objet' ? objetRef.current : corpsRef.current;
    const value = editing[focus];
    const start = el?.selectionStart ?? value.length;
    const end = el?.selectionEnd ?? value.length;
    const next = value.slice(0, start) + token + value.slice(end);
    setEditing({ ...editing, [focus]: next });
    requestAnimationFrame(() => {
      el?.focus();
      el?.setSelectionRange(start + token.length, start + token.length);
    });
  };

  const save = () => {
    if (!editing) return;
    if (!editing.nom.trim() || !editing.objet.trim() || !editing.corps.trim()) return alert('Renseignez le nom, l’objet et le texte du modèle.');
    const exists = all.some((t) => t.id === editing.id);
    onSave({ ...settings, customEmailTemplates: exists ? all.map((t) => (t.id === editing.id ? editing : t)) : [...all, editing] });
    setEditing(null);
  };

  const remove = (t: CustomEmailTemplate) => {
    if (!window.confirm(`Supprimer le modèle « ${t.nom} » ?`)) return;
    onSave({ ...settings, customEmailTemplates: all.filter((x) => x.id !== t.id) });
    if (editing?.id === t.id) setEditing(null);
  };

  const unknown = editing ? unknownVariables(`${editing.objet} ${editing.corps}`) : [];

  return (
    <div className="p-5 bg-white border border-blue-200 rounded-2xl space-y-3">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div>
          <div className="font-bold text-slate-900 text-sm">Mes modèles d’e-mail</div>
          <p className="text-slate-500 text-[11px]">Créez vos propres modèles ; ils sont proposés dans chaque dossier (bouton « E-mail »).</p>
        </div>
        <button onClick={() => setEditing({ id: `tpl_${Date.now()}`, ...EMPTY, structure: structure || 'compta' })} className="px-3 py-2 bg-blue-600 text-white font-bold rounded-lg flex items-center gap-1.5">
          <Plus className="w-4 h-4" /> Nouveau modèle
        </button>
      </div>

      {list.length > 0 && (
        <div className="divide-y divide-slate-100 border border-slate-200 rounded-xl">
          {list.map((t) => (
            <div key={t.id} className="p-2.5 flex flex-wrap items-center justify-between gap-2">
              <div>
                <div className="font-semibold text-slate-900">{t.nom}</div>
                <div className="text-[11px] text-slate-500">
                  {t.destinataire === 'client' ? 'Au dirigeant' : t.destinataire === 'expert' ? 'À l’expert-comptable' : 'Destinataire à saisir'} · {t.structure === 'social' ? 'Q3 Social' : 'Q3 Expertise'} · {t.objet}
                </div>
              </div>
              <div className="flex gap-2">
                <button onClick={() => setEditing(t)} className="px-2.5 py-1 border border-slate-300 rounded-lg font-semibold">
                  Modifier
                </button>
                <button onClick={() => remove(t)} className="px-2 py-1 text-rose-600" aria-label={`Supprimer ${t.nom}`}>
                  <Trash2 className="w-4 h-4" />
                </button>
              </div>
            </div>
          ))}
        </div>
      )}

      {editing && (
        <div className="grid grid-cols-1 lg:grid-cols-3 gap-4 border-t border-slate-200 pt-3">
          <div className="lg:col-span-2 space-y-2">
            <div className="grid grid-cols-1 sm:grid-cols-3 gap-2">
              <label className="space-y-1">
                <span className="font-semibold block">Nom du modèle</span>
                <input value={editing.nom} onChange={(e) => setEditing({ ...editing, nom: e.target.value })} placeholder="ex. Relance honoraires" className="w-full p-2 border border-slate-300 rounded-lg" />
              </label>
              <label className="space-y-1">
                <span className="font-semibold block">Destinataire</span>
                <select value={editing.destinataire} onChange={(e) => setEditing({ ...editing, destinataire: e.target.value as any })} className="w-full p-2 border border-slate-300 rounded-lg bg-white">
                  <option value="client">Dirigeant du dossier</option>
                  <option value="expert">Expert-comptable</option>
                  <option value="libre">À saisir</option>
                </select>
              </label>
              <label className="space-y-1">
                <span className="font-semibold block">Envoyé au nom de</span>
                <select value={editing.structure} onChange={(e) => setEditing({ ...editing, structure: e.target.value as any })} className="w-full p-2 border border-slate-300 rounded-lg bg-white">
                  <option value="compta">Q3 Expertise</option>
                  <option value="social">Q3 Social</option>
                </select>
              </label>
            </div>
            <label className="space-y-1 block">
              <span className="font-semibold block">Objet</span>
              <input ref={objetRef} onFocus={() => setFocus('objet')} value={editing.objet} onChange={(e) => setEditing({ ...editing, objet: e.target.value })} className="w-full p-2 border border-slate-300 rounded-lg" />
            </label>
            <label className="space-y-1 block">
              <span className="font-semibold block">Texte (la signature est ajoutée automatiquement)</span>
              <textarea ref={corpsRef} onFocus={() => setFocus('corps')} rows={12} value={editing.corps} onChange={(e) => setEditing({ ...editing, corps: e.target.value })} className="w-full p-2 border border-slate-300 rounded-lg" />
            </label>
            {unknown.length > 0 && <p className="text-amber-800 font-semibold">Variables inconnues (vérifiez l’orthographe) : {unknown.map((u) => `{${u}}`).join(', ')}</p>}
            <div className="flex gap-2">
              <button onClick={save} className="px-3 py-2 bg-[#152a4a] text-white font-bold rounded-lg flex items-center gap-1.5">
                <Save className="w-4 h-4" /> Enregistrer le modèle
              </button>
              <button onClick={() => setEditing(null)} className="px-3 py-2 text-slate-600">
                Annuler
              </button>
            </div>
          </div>
          <div className="bg-slate-50 border border-slate-200 rounded-xl p-3">
            <EmailVariablesLibrary onInsert={insert} />
          </div>
        </div>
      )}
    </div>
  );
};
