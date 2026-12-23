import { structuresOf } from '../utils/lmValues';
import React, { useState } from 'react';
import { Copy, FolderOpen } from 'lucide-react';
import { ProspectClient } from '../types';
import { getStoredAdvancedSettings } from '../utils/cabinetSettingsStorage';
import { clientFolderName } from './OnboardingPanel';

const ARBO = [
  '0-Dossier général annuel (DGA)',
  'A-Urssaf - Pole Emploi',
  'B-Caisse de retraite Salarié - Cadre',
  'C-Organismes de Prévoyances',
  'D-Caisse de congés payés',
  'E-Médecine du travail',
  'F-Mutuelle collective salariés',
  'G-Taxe sur les salaires',
  "H-Taxe d'apprentissage",
  'I-Formation professionnelle continue',
  'J-Salariés',
];

/** Dossier lié à une lettre de mission paie : liens vers la BDD paie et le dossier NAS Q3 Social. */
export const PaieLinksPanel: React.FC<{ client: ProspectClient }> = ({ client }) => {
  const [copied, setCopied] = useState<string | null>(null);
  if (!structuresOf(client).social) return null;
  const adv = getStoredAdvancedSettings();
  const nom = adv.socialStructureName || 'Q3 Social';
  const folder = client.numClientSocial ? clientFolderName(client.numClientSocial, client) : '';
  const nas = folder && adv.nasAddressSocial ? `${adv.nasAddressSocial.replace(/[\\/]*$/, '')}\\${folder}` : '';
  const bdd = adv.bddExcelPathSocial || '';
  const copy = (v: string) => {
    navigator.clipboard.writeText(v).then(() => {
      setCopied(v);
      setTimeout(() => setCopied(null), 2000);
    });
  };
  const ligne = (label: string, v: string, vide: string) => (
    <div className="flex flex-wrap items-center gap-2">
      <span className="text-slate-500 w-40 shrink-0">{label}</span>
      {v ? (
        <>
          <span className="font-mono break-all select-all bg-slate-50 border border-slate-200 rounded px-2 py-0.5">{v}</span>
          <button type="button" onClick={() => copy(v)} className="px-2 py-0.5 border border-slate-300 rounded font-semibold flex items-center gap-1">
            <Copy className="w-3 h-3" /> {copied === v ? 'Copié' : 'Copier'}
          </button>
        </>
      ) : (
        <span className="text-amber-700">{vide}</span>
      )}
    </div>
  );
  return (
    <div className="bg-white border border-purple-200 rounded-xl p-4 shadow-2xs space-y-2 text-xs">
      <div className="font-bold text-purple-900 uppercase tracking-wide flex items-center gap-1.5">
        <FolderOpen className="w-4 h-4" /> {nom} — paie {client.numClientSocial ? `(N° ${client.numClientSocial})` : ''}
      </div>
      {ligne('Dossier NAS paie', nas, client.numClientSocial ? 'Chemin du NAS paie à renseigner dans Paramètres › 2 › Q3 Social.' : 'N° de dossier paie attribué à l’entrée en base (étape 6).')}
      {ligne('BDD paie', bdd, 'Chemin de la BDD paie à renseigner dans Paramètres › 2 › Q3 Social.')}
      <details>
        <summary className="cursor-pointer text-slate-600">Arborescence créée automatiquement à la création de la GED paie</summary>
        <ul className="mt-1 pl-4 list-disc text-slate-600">
          {ARBO.map((a) => (
            <li key={a}>{a}</li>
          ))}
        </ul>
      </details>
    </div>
  );
};
