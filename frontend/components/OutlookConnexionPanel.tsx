import React, { useEffect, useState } from 'react';
import { connectOutlookAccount, getConnectedOutlookAccount, getOutlookAccountFor } from '../utils/outlookMail';
import { CabinetAdvancedSettings } from '../utils/cabinetSettingsStorage';

interface Props {
  settings: CabinetAdvancedSettings;
  onChange: (s: CabinetAdvancedSettings) => void;
  onSave: () => void;
  email: string;
  entite: 'compta' | 'social';
}

/**
 * Envoi direct par Outlook / Microsoft 365, mêmes réglages pour chaque structure : application Microsoft Entra (Centrale
 * Paye peut reprendre celle de Q3) et boîte connectée (Q3 : boîte du collaborateur ; Q3 Social : sa boîte, toujours).
 */
export const OutlookConnexionPanel: React.FC<Props> = ({ settings, onChange, onSave, email, entite }) => {
  const social = entite === 'social';
  const boite = social ? settings.socialEmail || '' : email;
  const [outlookAccount, setOutlookAccount] = useState<string | null>(null);
  const [message, setMessage] = useState<string | null>(null);
  useEffect(() => {
    (social ? getOutlookAccountFor(boite) : getConnectedOutlookAccount()).then(setOutlookAccount);
  }, [social, boite]);
  const field = (key: keyof CabinetAdvancedSettings, label: string, placeholder = '') => (
    <label className="block">
      <span className="text-[11px] font-semibold text-slate-600 block mb-1">{label}</span>
      <input
        type="text"
        value={String(settings[key] ?? '')}
        placeholder={placeholder}
        onChange={(e) => onChange({ ...settings, [key]: e.target.value })}
        className="w-full p-2 bg-white border border-slate-200 rounded-lg text-slate-900"
      />
    </label>
  );
  return (
    <div className="space-y-2 text-xs">
      <div className="p-4 bg-blue-50/60 border border-blue-200 rounded-xl space-y-3">
        <div>
          <span className="font-bold text-slate-900 block">Envoi en un clic par Outlook / Microsoft 365</span>
          <p className="text-[11px] text-slate-600 mt-0.5">
            {social
              ? `Les e-mails de ${settings.socialStructureName || 'Q3 Social'} partent toujours de la boîte ${boite || '(à renseigner ci-dessus)'}.`
              : 'Les e-mails de Q3 Expertise partent de la boîte Outlook du collaborateur connecté (« Éléments envoyés »).'}
          </p>
        </div>
        <div className="grid grid-cols-1 md:grid-cols-2 gap-3">
          {social
            ? field('msGraphClientIdSocial', 'ID d’application (client) Microsoft Entra', settings.msGraphClientId ? `vide = celui de Q3 (${settings.msGraphClientId})` : 'ex : 1a2b3c4d-…')
            : field('msGraphClientId', 'ID d’application (client) Microsoft Entra', 'ex : 1a2b3c4d-…')}
          {social ? field('msGraphTenantSocial', 'Annuaire (tenant)', settings.msGraphTenant || 'common') : field('msGraphTenant', 'Annuaire (tenant)', 'common')}
        </div>
        <div className="text-[11px] text-slate-600 space-y-1">
          <div>
            URI de redirection à déclarer (type « Application monopage / SPA ») :{' '}
            <code className="bg-white border border-slate-200 rounded px-1.5 py-0.5 select-all">{`${window.location.origin}/msal-redirect.html`}</code>
          </div>
          <div>Autorisations déléguées Microsoft Graph : <strong>Mail.Send</strong>, <strong>User.Read</strong> et <strong>Calendars.ReadWrite</strong> (agenda). Procédure détaillée dans le README.</div>
        </div>
        <div className="flex flex-wrap items-center gap-3">
          <button
            type="button"
            onClick={async () => {
              onSave();
              try {
                const account = await connectOutlookAccount(boite);
                setOutlookAccount(account);
                setMessage(`✓ Compte Outlook connecté : ${account}`);
              } catch (err: any) {
                setMessage(`Connexion impossible : ${err.message}`);
              }
            }}
            disabled={!String((social && settings.msGraphClientIdSocial) || settings.msGraphClientId || '').trim() || !boite}
            className="inline-flex items-center gap-1.5 px-3 py-2 bg-blue-600 hover:bg-blue-700 text-white font-semibold rounded-lg disabled:opacity-50"
          >
            Enregistrer & connecter {social ? `la boîte ${settings.socialStructureName || 'Q3 Social'}` : 'mon compte Outlook'}
          </button>
          <span className="text-[11px] text-slate-600">{outlookAccount ? `Connecté : ${outlookAccount}` : 'Non connecté sur ce navigateur'}</span>
        </div>
      </div>
      {message && <p className="text-[11px] font-semibold text-slate-700">{message}</p>}
    </div>
  );
};
