import React, { useState } from 'react';
import { Check, Copy } from 'lucide-react';

/** Petit bouton « copier » (SIREN, SIRET…) : copie la valeur sans espaces dans le presse-papiers. */
export const CopyButton: React.FC<{ value?: string; label?: string }> = ({ value, label = 'Copier' }) => {
  const [ok, setOk] = useState(false);
  if (!value) return null;
  return (
    <button
      type="button"
      title={`${label} : ${value}`}
      aria-label={label}
      onClick={(e) => {
        e.stopPropagation();
        navigator.clipboard.writeText(value.replace(/\s/g, '')).then(() => {
          setOk(true);
          setTimeout(() => setOk(false), 1500);
        });
      }}
      className="inline-flex align-middle ml-1 p-0.5 rounded hover:bg-slate-200 text-slate-500"
    >
      {ok ? <Check className="w-3.5 h-3.5 text-emerald-600" /> : <Copy className="w-3.5 h-3.5" />}
    </button>
  );
};
