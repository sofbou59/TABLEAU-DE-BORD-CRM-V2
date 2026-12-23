import React from 'react';
import { Mail, Phone } from 'lucide-react';
import { getStoredAdvancedSettings } from '../utils/cabinetSettingsStorage';

/** Lien d'appel : application Keyyo du poste (tel:) ou adresse click-to-call Keyyo réglée dans Paramètres › 4. */
export function callHref(phone?: string): { href: string; external: boolean } | null {
  const digits = (phone || '').replace(/[^\d+]/g, '');
  if (!digits) return null;
  const adv = getStoredAdvancedSettings();
  const tpl = (adv.keyyoUrlTemplate || '').trim();
  if (adv.keyyoMode === 'url' && /^https:\/\//i.test(tpl) && /\{NUMERO(_INTL)?\}/.test(tpl)) {
    const national = digits.replace(/^\+33/, '0').replace(/^0033/, '0');
    const intl = national.startsWith('0') ? `33${national.slice(1)}` : national.replace(/^\+/, '');
    return { href: tpl.replace(/\{NUMERO_INTL\}/g, encodeURIComponent(intl)).replace(/\{NUMERO\}/g, encodeURIComponent(national)), external: true };
  }
  return { href: `tel:${digits}`, external: false };
}

/** Icônes cliquables : appel (tel:) et ouverture de la messagerie (mailto:). */
export const ContactLinks: React.FC<{ phone?: string; email?: string; size?: 'sm' | 'xs' }> = ({
  phone,
  email,
  size = 'sm',
}) => {
  const icon = size === 'sm' ? 'w-3.5 h-3.5' : 'w-3 h-3';
  const cleanPhone = (phone || '').replace(/[^\d+]/g, '');
  const call = callHref(phone);
  const cleanEmail = (email || '').trim();
  return (
    <>
      {phone !== undefined && (
        <a
          href={call?.href}
          target={call?.external ? '_blank' : undefined}
          rel={call?.external ? 'noreferrer' : undefined}
          aria-disabled={!cleanPhone}
          className={`shrink-0 p-1.5 rounded-lg transition-colors ${
            cleanPhone ? 'bg-blue-100 hover:bg-blue-200 text-blue-700' : 'bg-slate-100 text-slate-300 pointer-events-none'
          }`}
          title={cleanPhone ? `Appeler le ${phone} (Keyyo)` : 'Aucun numéro'}
        >
          <Phone className={icon} />
        </a>
      )}
      {email !== undefined && (
        <a
          href={cleanEmail ? `mailto:${cleanEmail}` : undefined}
          aria-disabled={!cleanEmail}
          className={`shrink-0 p-1.5 rounded-lg transition-colors ${
            cleanEmail ? 'bg-blue-100 hover:bg-blue-200 text-blue-700' : 'bg-slate-100 text-slate-300 pointer-events-none'
          }`}
          title={cleanEmail ? `Écrire à ${cleanEmail}` : 'Aucune adresse e-mail'}
        >
          <Mail className={icon} />
        </a>
      )}
    </>
  );
};
