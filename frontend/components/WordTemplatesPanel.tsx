import React, { useEffect, useState } from 'react';
import { FileText, RotateCcw, Upload } from 'lucide-react';
import { api } from '../serverSync';

interface TemplateInfo {
  id: string;
  label: string;
  custom: boolean;
}

/** Paramètres › Modèles Word : remplacement des modèles de lettre de mission / mandats (administrateurs). */
export const WordTemplatesPanel: React.FC = () => {
  const [list, setList] = useState<TemplateInfo[]>([]);
  const [message, setMessage] = useState<string | null>(null);

  const reload = () =>
    api('/api/documents/templates')
      .then((r) => r.json())
      .then(setList)
      .catch(() => setList([]));

  useEffect(() => {
    reload();
  }, []);

  const upload = async (id: string, file?: File) => {
    if (!file) return;
    const res = await fetch(`/api/documents/templates/${id}`, {
      method: 'PUT',
      credentials: 'same-origin',
      headers: { 'X-Q3-Request': '1', 'Content-Type': 'application/octet-stream' },
      body: file,
    });
    const data = await res.json().catch(() => ({}));
    setMessage(res.ok ? `✓ Modèle remplacé : ${file.name}` : `Échec : ${data.error || res.status}`);
    reload();
  };

  const reset = async (id: string) => {
    if (!window.confirm('Revenir au modèle d’origine ?')) return;
    await api(`/api/documents/templates/${id}`, { method: 'DELETE' });
    setMessage('Modèle d’origine rétabli.');
    reload();
  };

  return (
    <div className="bg-white border border-slate-200 rounded-2xl p-6 shadow-2xs space-y-4 text-xs">
      <div>
        <h3 className="text-base font-bold text-slate-900 flex items-center gap-2">
          <FileText className="w-5 h-5 text-blue-600" />
          Modèles Word (lettre de mission, mandats, conditions générales)
        </h3>
        <p className="text-slate-500 text-[11px] mt-0.5">
          Déposez la nouvelle version de votre modèle de publipostage Word. Les champs de fusion (« RAISON_SOCIALE », « IBAN »,
          « HONO_HT »…) sont remplis automatiquement avec les données du dossier, le reste du document est conservé à
          l’identique.
        </p>
      </div>
      <div className="space-y-2">
        {list.map((t) => (
          <div key={t.id} className="flex flex-wrap items-center justify-between gap-2 p-3 bg-slate-50 border border-slate-200 rounded-xl">
            <div>
              <div className="font-bold text-slate-900">{t.label}</div>
              <div className="text-[11px] text-slate-500">{t.custom ? 'Modèle personnalisé déposé' : 'Modèle d’origine du cabinet'}</div>
            </div>
            <div className="flex gap-2">
              <label className="cursor-pointer inline-flex items-center gap-1.5 px-3 py-2 bg-blue-600 hover:bg-blue-700 text-white font-semibold rounded-lg">
                <Upload className="w-3.5 h-3.5" /> Remplacer (.docx)
                <input
                  type="file"
                  accept=".docx,application/vnd.openxmlformats-officedocument.wordprocessingml.document"
                  className="hidden"
                  onChange={(e) => {
                    upload(t.id, e.target.files?.[0]);
                    e.target.value = '';
                  }}
                />
              </label>
              {t.custom && (
                <button onClick={() => reset(t.id)} className="inline-flex items-center gap-1.5 px-3 py-2 bg-white border border-slate-300 rounded-lg font-semibold">
                  <RotateCcw className="w-3.5 h-3.5" /> Origine
                </button>
              )}
            </div>
          </div>
        ))}
      </div>
      {message && <div className="p-2.5 rounded-lg bg-slate-100">{message}</div>}
    </div>
  );
};
