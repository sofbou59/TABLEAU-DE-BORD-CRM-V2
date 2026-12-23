import React, { useEffect, useRef, useState } from 'react';
import { Eye, EyeOff, Lock, Pencil } from 'lucide-react';
import { formatIban, isIbanValid, isMaskedIban } from '../utils/calculations';
import { revealRib } from '../serverSync';

interface Props {
  clientId: number;
  value: string;
  onChange: (iban: string) => void;
  className?: string;
}

/**
 * IBAN du client : masqué par défaut (« FR76 •••• … 123 »). « Afficher » demande le RIB complet au serveur, qui vérifie
 * le droit sur le dossier et journalise l'affichage ; il se masque de nouveau au bout de 30 secondes.
 * « Modifier » saisit un nouvel IBAN, contrôlé (clé mod 97) avant d'être chiffré par le serveur.
 */
export const RibField: React.FC<Props> = ({ clientId, value, onChange, className = '' }) => {
  // Valeur enregistrée au départ : conservée tant que le nouvel IBAN saisi n'est pas valide
  const original = useRef(value);
  const masked = isMaskedIban(original.current);
  const [clear, setClear] = useState<string | null>(null);
  const [editing, setEditing] = useState(!masked);
  const [draft, setDraft] = useState(masked ? '' : value);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    if (!clear) return;
    const t = setTimeout(() => setClear(null), 30_000);
    return () => clearTimeout(t);
  }, [clear]);

  const show = async () => {
    setError(null);
    try {
      const r = await revealRib(clientId);
      setClear(r.iban ? formatIban(r.iban) : '(aucun IBAN enregistré)');
    } catch (e: any) {
      setError(e.message);
    }
  };

  if (masked && !editing) {
    return (
      <div className={`space-y-1 ${className}`}>
        <div className="flex flex-wrap items-center gap-2">
          <span className="font-mono font-semibold text-slate-900 flex items-center gap-1.5">
            <Lock className="w-3.5 h-3.5 text-slate-400" /> {clear || value}
          </span>
          {clear ? (
            <button type="button" onClick={() => setClear(null)} className="px-2 py-0.5 border border-slate-300 rounded text-[11px] font-semibold flex items-center gap-1">
              <EyeOff className="w-3 h-3" /> Masquer
            </button>
          ) : (
            <button type="button" onClick={show} className="px-2 py-0.5 border border-slate-300 rounded text-[11px] font-semibold flex items-center gap-1" title="L’affichage est enregistré dans le journal d’audit">
              <Eye className="w-3 h-3" /> Afficher
            </button>
          )}
          <button
            type="button"
            onClick={() => {
              setClear(null);
              setEditing(true);
            }}
            className="px-2 py-0.5 border border-slate-300 rounded text-[11px] font-semibold flex items-center gap-1"
          >
            <Pencil className="w-3 h-3" /> Modifier
          </button>
        </div>
        {error && <span className="text-[10px] text-red-600 block">{error}</span>}
        <span className="text-[10px] text-slate-400 block">RIB chiffré sur le serveur ; chaque affichage est journalisé.</span>
      </div>
    );
  }

  const valid = draft.trim() ? isIbanValid(draft) : null;
  const type = (v: string) => {
    const next = v.toUpperCase();
    setDraft(next);
    if (isIbanValid(next)) onChange(formatIban(next));
    else onChange(masked ? original.current : ''); // seul un IBAN valide est enregistré
  };
  return (
    <div className={`space-y-1 ${className}`}>
      <input
        type="text"
        value={draft}
        onChange={(e) => type(e.target.value)}
        placeholder="FR76 3000 …"
        autoComplete="off"
        spellCheck={false}
        className="w-full px-3 py-1.5 border border-slate-200 rounded font-mono text-slate-900 font-semibold"
      />
      {valid === false && (
        <span className="text-[10px] text-red-600 block">
          IBAN invalide (clé de contrôle ou longueur incorrecte){masked ? ' : le RIB actuel est conservé.' : ' : il ne sera pas enregistré.'}
        </span>
      )}
      {valid === true && <span className="text-[10px] text-emerald-600 block">✓ IBAN valide — il sera chiffré à l’enregistrement</span>}
      {masked && (
        <button
          type="button"
          onClick={() => {
            setDraft('');
            onChange(original.current);
            setEditing(false);
          }}
          className="text-[11px] text-slate-500 underline"
        >
          Annuler la modification
        </button>
      )}
    </div>
  );
};
