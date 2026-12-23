import React, { useEffect, useState } from 'react';
import { api } from '../serverSync';
import { Phone } from 'lucide-react';
import { CabinetAdvancedSettings } from '../utils/cabinetSettingsStorage';
import { callHref } from './ContactLinks';

interface Props {
  settings: CabinetAdvancedSettings;
  onSave: (next: CabinetAdvancedSettings) => void;
}

/** Paramètres › 4 : appel d'un clic via Keyyo depuis toutes les icônes « téléphone » du site. */
export const KeyyoSettingsPanel: React.FC<Props> = ({ settings, onSave }) => {
  const [mode, setMode] = useState<'tel' | 'url'>(settings.keyyoMode || 'tel');
  const [tpl, setTpl] = useState(settings.keyyoUrlTemplate || '');
  const [msg, setMsg] = useState<string | null>(null);
  const save = () => {
    if (mode === 'url') {
      if (!/^https:\/\//i.test(tpl.trim()) || !/\{NUMERO(_INTL)?\}/.test(tpl)) return setMsg('L’adresse doit commencer par https:// et contenir {NUMERO} ou {NUMERO_INTL}.');
      if (/pass(word)?=|pwd=|mdp=|:[^/@]+@/i.test(tpl)) return setMsg('Ne mettez jamais de mot de passe dans cette adresse : elle est visible par tous les collaborateurs.');
    }
    onSave({ ...settings, keyyoMode: mode, keyyoUrlTemplate: tpl.trim() });
    setMsg('✓ Réglage Keyyo enregistré.');
  };
  return (
    <div className="bg-white border border-slate-200 rounded-2xl p-6 shadow-2xs space-y-3 text-xs">
      <h3 className="text-base font-bold text-slate-900 flex items-center gap-2">
        <Phone className="w-5 h-5 text-blue-600" /> Téléphonie Keyyo (appel d’un clic)
      </h3>
      <p className="text-slate-500">
        Chaque icône téléphone du site (prospects, tableau de suivi, contrôle documentaire, dossiers) lance l’appel avec ce réglage.
      </p>
      <label className="flex items-start gap-2">
        <input type="radio" checked={mode === 'tel'} onChange={() => setMode('tel')} className="mt-0.5" />
        <span>
          <strong>Application Keyyo du poste</strong> (recommandé) : le clic ouvre l’application d’appel par défaut de l’ordinateur. Choisissez
          l’application Keyyo comme application par défaut pour les liens « tel » (Windows : Paramètres › Applications › Applications par défaut ›
          « TEL »).
        </span>
      </label>
      <label className="flex items-start gap-2">
        <input type="radio" checked={mode === 'url'} onChange={() => setMode('url')} className="mt-0.5" />
        <span>
          <strong>Adresse « click-to-call » fournie par Keyyo</strong> : collez l’adresse donnée par Keyyo pour votre ligne, avec {'{NUMERO}'} (ex. 0320…)
          ou {'{NUMERO_INTL}'} (ex. 33320…) à la place du numéro appelé. Sans mot de passe.
        </span>
      </label>
      {mode === 'url' && (
        <input value={tpl} onChange={(e) => setTpl(e.target.value)} placeholder="https://…{NUMERO}…" className="w-full p-2 border border-slate-300 rounded-lg font-mono" />
      )}
      <div className="flex flex-wrap items-center gap-2">
        <button onClick={save} className="px-3 py-2 bg-blue-600 text-white font-bold rounded-lg">
          Enregistrer
        </button>
        <span className="text-slate-500">Aperçu pour 03 20 00 00 00 : {mode === 'url' ? (tpl ? callHref('03 20 00 00 00')?.href : '—') : 'tel:0320000000'}</span>
      </div>
      {msg && <p className="font-semibold">{msg}</p>}
      <AppelsEntrantsReglage />
    </div>
  );
};

/** Adresse à renseigner dans la téléphonie (notification d'appel entrant) pour que le CRM ouvre la bonne fiche. */
const AppelsEntrantsReglage: React.FC = () => {
  const [cle, setCle] = useState('');
  useEffect(() => {
    api('/api/appels/reglages')
      .then((r) => r.json())
      .then((d) => setCle(d.cle || ''))
      .catch(() => undefined);
  }, []);
  const url = `${window.location.origin}/public/appel?cle=${cle}&caller=_CALLER_&callee=_CALLEE_&account=_ACCOUNT_&type=_N_TYPE_`;
  return (
    <div className="mt-3 p-3 rounded-xl border border-emerald-200 bg-emerald-50 space-y-2">
      <div className="font-bold">Détection automatique des appels entrants</div>
      <ol className="list-decimal pl-5 text-slate-700 space-y-0.5">
        <li>Keyyo Manager › votre ligne › « Configurer » › « Paramètres avancés » › « CTI » › « API serveur ».</li>
        <li>Cochez « Coupler votre téléphonie à vos propres applications ».</li>
        <li>Collez l’adresse ci-dessous dans « URL de notification » (Keyyo remplace lui-même _CALLER_, _CALLEE_… par les numéros).</li>
        <li>À refaire pour chaque ligne qui doit ouvrir les fiches.</li>
      </ol>
      <p className="text-slate-700">
        À chaque sonnerie, le CRM ouvre la fiche du client, ou une nouvelle fiche prospect si le numéro est inconnu. Le site doit être joignable depuis
        Internet en https (hébergement du cabinet ; un Codespace privé ne reçoit pas les appels de Keyyo). Sans cela : saisissez le numéro dans
        « Appel entrant » (menu Clients & prospects).
      </p>
      <code className="block p-2 bg-white rounded border border-emerald-200 break-all">{cle ? url : 'Chargement…'}</code>
      <div className="flex gap-2">
        <button onClick={() => navigator.clipboard.writeText(url)} className="px-3 py-1.5 bg-[#152a4a] text-white rounded font-bold">
          Copier l’adresse
        </button>
        <button
          onClick={() =>
            window.confirm('Nouvelle clé : l’ancienne adresse ne fonctionnera plus. Continuer ?') &&
            api('/api/appels/reglages/nouvelle-cle', { method: 'POST' })
              .then((r) => r.json())
              .then((d) => setCle(d.cle))
          }
          className="px-3 py-1.5 border border-slate-300 rounded font-semibold"
        >
          Nouvelle clé
        </button>
      </div>
    </div>
  );
};
