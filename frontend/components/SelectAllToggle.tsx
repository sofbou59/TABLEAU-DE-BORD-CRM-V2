import React, { useEffect, useRef } from 'react';

interface Props {
  /** Nombre d'éléments cochés et nombre total */
  checked: number;
  total: number;
  onChange: (all: boolean) => void;
  label?: string;
  className?: string;
}

/** Case « Tout sélectionner » : cochée si tout est sélectionné, à moitié si une partie seulement. */
export const SelectAllToggle: React.FC<Props> = ({ checked, total, onChange, label = 'Tout sélectionner', className = '' }) => {
  const ref = useRef<HTMLInputElement>(null);
  const all = total > 0 && checked >= total;
  useEffect(() => {
    if (ref.current) ref.current.indeterminate = checked > 0 && checked < total;
  }, [checked, total]);
  return (
    <label className={`inline-flex items-center gap-1.5 font-semibold text-slate-700 cursor-pointer select-none ${className}`}>
      <input ref={ref} type="checkbox" checked={all} disabled={!total} onChange={() => onChange(!all)} className="rounded text-blue-600" />
      {all ? 'Tout désélectionner' : label} ({checked}/{total})
    </label>
  );
};
