/**
 * E-mails du cabinet : logo cliquable (vers www.q3expertise.fr) et signature
 * automatique au nom du collaborateur connecté.
 * Compatible Microsoft Outlook, Gmail, Apple Mail et export .eml.
 */
import { CabinetAdvancedSettings, getStoredAdvancedSettings } from './cabinetSettingsStorage';

export type Structure = 'compta' | 'social';

export interface EmailWithLogoParams {
  recipient: string;
  recipientName?: string;
  subject: string;
  body: string;
  senderName: string;
  senderTitle: string;
  senderEmail: string;
  senderPhone: string;
  /** Structure émettrice : Q3 Expertise (par défaut) ou Q3 Social */
  structure?: Structure;
}

export interface SignatureSender {
  name: string;
  title?: string;
  email?: string;
  phone?: string;
  structure?: Structure;
}

export const CABINET_WEBSITE = 'https://www.q3expertise.fr';

const escapeHtml = (v: string) =>
  (v || '').replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;');

// ─── Logos ──────────────────────────────────────────────────────────────────
/**
 * Logos servis publiquement par le serveur (les clients qui reçoivent l'e-mail doivent pouvoir
 * les charger) : /logo-q3.png (Q3 Expertise) et /logo-social.png (Q3 Social).
 * Ils se changent dans Paramètres › Logo & signature.
 */
const LOGO_PATH: Record<Structure, string> = { compta: '/logo-q3.png', social: '/logo-social.png' };
const logoState: Record<Structure, { available: boolean; version: string }> = {
  compta: { available: false, version: '1' },
  social: { available: false, version: '1' },
};

export async function detectEmailLogo() {
  await Promise.all(
    (Object.keys(LOGO_PATH) as Structure[]).map(async (k) => {
      try {
        const res = await fetch(LOGO_PATH[k], { method: 'HEAD', cache: 'no-store' });
        logoState[k] = {
          available: res.ok && (res.headers.get('content-type') || '').startsWith('image/'),
          version: encodeURIComponent(res.headers.get('last-modified') || String(Date.now())),
        };
      } catch {
        logoState[k] = { available: false, version: '1' };
      }
    }),
  );
}

export const logoUrl = (structure: Structure = 'compta') =>
  `${window.location.origin}${LOGO_PATH[structure]}?v=${logoState[structure].version}`;

/** Réglages propres à chaque structure (site, couleur, coordonnées, logo texte de secours). */
function brand(structure: Structure, s: CabinetAdvancedSettings) {
  if (structure === 'social') {
    return {
      name: s.socialStructureName || 'Q3 Social',
      subtitle: s.socialSubtitle || 'Gestion Ressources Humaines',
      site: (s.socialWebsite || 'www.q3expertise.fr/social').replace(/^https?:\/\//, ''),
      phone: s.socialPhone || s.signatureCabinetPhone,
      email: s.socialEmail || 'centralepaye@outlook.fr',
      accent: '#c00000',
      nameColor: '#7f1d1d',
      fallback: `<div style="font-family:Arial,sans-serif;font-size:20px;font-weight:800;color:#c00000;letter-spacing:1px;">CW</div><div style="font-family:Arial,sans-serif;font-size:13px;font-weight:700;color:#111827;letter-spacing:1px;">Q3 SOCIAL</div>`,
    };
  }
  return {
    name: 'Q3 Expertise',
    subtitle: s.signatureSubtitle || "Cabinet d'Expertise Comptable",
    site: (s.signatureWebsite || 'www.q3expertise.fr').replace(/^https?:\/\//, ''),
    phone: s.signatureCabinetPhone,
    email: s.signatureCabinetEmail,
    accent: '#5b9bd5',
    nameColor: '#1f3864',
    fallback: '',
  };
}

/** Logo cliquable vers le site de la structure, à insérer dans tout e-mail HTML. */
export function emailLogoHtml(height = 56, structure: Structure = 'compta'): string {
  const b = brand(structure, getStoredAdvancedSettings());
  const siteUrl = structure === 'social' ? `https://${b.site}` : CABINET_WEBSITE;
  const inner = logoState[structure].available
    ? `<img src="${logoUrl(structure)}" alt="${escapeHtml(b.name)}" height="${height}" style="display:block;height:${height}px;width:auto;border:0;outline:none;text-decoration:none;" />`
    : structure === 'social'
      ? `<div style="text-align:center;">${b.fallback}</div>`
      : `<table cellpadding="0" cellspacing="0" border="0"><tr><td style="width:${height}px;height:${height}px;background:#0d1e38;border:1.5px solid #00989a;border-radius:12px;text-align:center;vertical-align:middle;">` +
        `<div style="font-family:Georgia,'Times New Roman',serif;font-size:${Math.round(height * 0.4)}px;font-weight:300;color:#ffffff;line-height:1;letter-spacing:1px;">Q3</div>` +
        `<div style="font-family:Arial,sans-serif;font-size:7px;font-weight:800;color:#38bdf8;text-transform:uppercase;letter-spacing:2px;margin-top:2px;">EXPERTISE</div>` +
        `</td></tr></table>`;
  return `<a href="${escapeHtml(siteUrl)}" target="_blank" rel="noopener" title="${escapeHtml(b.name)} — ${escapeHtml(b.site)}" style="text-decoration:none;display:inline-block;">${inner}</a>`;
}

// ─── Signature ──────────────────────────────────────────────────────────────
function signatureContacts(sender: SignatureSender, override?: CabinetAdvancedSettings) {
  const s = override || getStoredAdvancedSettings();
  const structure = sender.structure || 'compta';
  const b = brand(structure, s);
  const social = structure === 'social';
  const useCollab = social ? Boolean(s.socialUseCollabContact) : s.signatureUseCollabContact;
  return {
    s,
    // Adresse et mentions propres à chaque structure (Q3 Social reprend Q3 si non renseigné)
    addr1: social ? s.socialAddressLine1 ?? s.signatureAddressLine1 : s.signatureAddressLine1,
    addr2: social ? s.socialAddressLine2 ?? s.signatureAddressLine2 : s.signatureAddressLine2,
    confid: social ? s.socialConfidentiality ?? s.signatureConfidentiality : s.signatureConfidentiality,
    eco: social ? s.socialEcoEnabled ?? s.signatureEcoEnabled : s.signatureEcoEnabled,
    b,
    structure,
    phone: (useCollab && sender.phone) || b.phone,
    email: (useCollab && sender.email) || b.email,
    site: b.site,
    siteUrl: `https://${b.site}`,
  };
}

/** Signature HTML (logo cliquable à gauche, coordonnées à droite), au nom du collaborateur connecté. */
export function buildSignatureHtml(sender: SignatureSender, override?: CabinetAdvancedSettings): string {
  const { b, structure, phone, email, site, siteUrl, addr1, addr2, confid, eco } = signatureContacts(sender, override);
  const row = (icon: string, content: string) =>
    `<tr><td style="padding:2px 10px 2px 0;font-size:14px;line-height:18px;vertical-align:top;color:#111827;">${icon}</td>` +
    `<td style="padding:2px 0;font-family:Calibri,Arial,sans-serif;font-size:13px;line-height:18px;color:#111827;">${content}</td></tr>`;
  const rows = [
    phone ? row('&#9742;', escapeHtml(phone)) : '',
    email ? row('&#9993;', `<a href="mailto:${escapeHtml(email)}" style="color:#111827;text-decoration:none;">${escapeHtml(email)}</a>`) : '',
    row('&#128279;', `<a href="${escapeHtml(siteUrl)}" target="_blank" style="color:#1d4ed8;text-decoration:underline;">${escapeHtml(site)}</a>`),
    addr1 || addr2 ? row('&#128205;', `${escapeHtml(addr1 || '')}${addr2 ? `<br/>${escapeHtml(addr2)}` : ''}`) : '',
  ].join('');

  return `<table cellpadding="0" cellspacing="0" border="0" style="margin-top:16px;font-family:Calibri,Arial,sans-serif;border-collapse:collapse;">
  <tr><td colspan="2" style="padding-bottom:8px;font-family:Calibri,Arial,sans-serif;">
    <div style="font-size:15px;font-weight:bold;color:${b.nameColor};">${escapeHtml(sender.name)}</div>
    ${sender.title ? `<div style="font-size:12px;color:#4b5563;">${escapeHtml(structure === 'social' ? `${b.name} — ${b.subtitle}` : sender.title)}</div>` : ''}
  </td></tr>
  <tr>
    <td style="vertical-align:middle;padding-right:18px;border-right:2px solid ${b.accent};">
      ${emailLogoHtml(110, structure)}
      ${!logoState[structure].available && structure === 'compta' && b.subtitle ? `<div style="font-size:11px;color:#2e74b5;margin-top:4px;">${escapeHtml(b.subtitle)}</div>` : ''}
    </td>
    <td style="vertical-align:middle;padding-left:18px;">
      <table cellpadding="0" cellspacing="0" border="0">${rows}</table>
    </td>
  </tr>
  <tr><td colspan="2" style="padding-top:10px;border-bottom:1px solid ${structure === 'social' ? '#111827' : b.accent};"></td></tr>
  ${confid ? `<tr><td colspan="2" style="padding-top:8px;font-size:11px;color:#111827;">${escapeHtml(confid)}</td></tr>` : ''}
  ${eco ? `<tr><td colspan="2" style="padding-top:6px;"><div style="font-size:13px;font-weight:bold;color:#22a34a;">&#127807; Adoptez l'éco-attitude.</div><div style="font-size:10px;font-weight:bold;color:#22a34a;">N'imprimez ce mail que si c'est vraiment nécessaire</div></td></tr>` : ''}
</table>`;
}

/** Version texte de la signature (liens mailto:, qui ne peuvent pas contenir d'image). */
export function buildSignatureText(sender: SignatureSender): string {
  const { b, phone, email, site, addr1, addr2, confid } = signatureContacts(sender);
  const lines = [
    '--',
    sender.name,
    sender.structure === 'social' ? '' : sender.title,
    `${b.name} — ${b.subtitle}`,
    phone ? `Tél : ${phone}` : '',
    email ? `E-mail : ${email}` : '',
    site,
    [addr1, addr2].filter(Boolean).join(', '),
  ].filter(Boolean);
  return confid ? `${lines.join('\n')}\n\n${confid}` : lines.join('\n');
}

/** Signataire = collaborateur connecté. */
export const senderFromParams = (p: EmailWithLogoParams): SignatureSender => ({
  name: p.senderName,
  title: p.senderTitle,
  email: p.senderEmail,
  phone: p.senderPhone,
  structure: p.structure,
});

/**
 * Les anciens modèles se terminaient par une signature écrite à la main
 * ({EXPERT_COMPTABLE}, adresse, téléphone…). Elle est retirée : la signature
 * est désormais ajoutée automatiquement au nom du collaborateur connecté.
 */
export function stripLegacySignature(template: string): string {
  return template.replace(
    /\n[ \t]*\{(?:EXPERT_COMPTABLE|COLLABORATEUR|COLLABORATEUR_SIGNATURE)\}[ \t]*(?:\n[ \t]*(?:SAS Q3 EXPERTISE|Q3 Expertise|2 ?bis[^\n]*|Tél[^\n]*)[ \t]*)*\s*$/i,
    '',
  ).trimEnd();
}

// ─── E-mails complets ───────────────────────────────────────────────────────
export function generatePlainTextWithLogo(params: EmailWithLogoParams): string {
  return `${params.body}\n\n${buildSignatureText(senderFromParams(params))}`;
}

/** Charte des e-mails du cabinet : Calibri 12 pt, paragraphes espacés de façon homogène. */
export const EMAIL_FONT = 'Calibri,Carlito,Arial,sans-serif';
const P_STYLE = `margin:0 0 12pt 0;font-family:${EMAIL_FONT};font-size:12pt;line-height:1.35;color:#000000;`;

/** Corps du message en HTML : un paragraphe par bloc de texte, retours à la ligne conservés. */
export function emailBodyHtml(text: string): string {
  return String(text || '')
    .replace(/\r\n/g, '\n')
    .split(/\n[ \t]*\n+/)
    .map((block) => block.replace(/^\n+|\n+$/g, ''))
    .filter((block) => block.trim())
    .map((block) => `<p style="${P_STYLE}">${escapeHtml(block).replace(/\n/g, '<br/>')}</p>`)
    .join('\n');
}

/** Document HTML complet de l'e-mail (style écrit dans le HTML : rendu identique dans Outlook, Gmail, Apple Mail). */
export function wrapEmailHtml(subject: string, bodyHtml: string, signatureHtml: string): string {
  return `<!DOCTYPE html>
<html>
<head>
  <meta charset="utf-8">
  <meta name="viewport" content="width=device-width, initial-scale=1.0">
  <title>${escapeHtml(subject)}</title>
  <style>body,p,td,div{font-family:${EMAIL_FONT};font-size:12pt;}</style>
</head>
<body style="margin:0;padding:16px;font-family:${EMAIL_FONT};font-size:12pt;line-height:1.35;color:#000000;">
  <div style="font-family:${EMAIL_FONT};font-size:12pt;">${bodyHtml}</div>
  ${signatureHtml}
</body>
</html>`;
}

export function generateHtmlWithLogo(params: EmailWithLogoParams): string {
  return wrapEmailHtml(params.subject, emailBodyHtml(params.body), buildSignatureHtml(senderFromParams(params)));
}

/**
 * Copie simultanément l'e-mail au format HTML enrichi (avec Logo) et en texte brut dans le presse-papier
 */
export async function copyEmailWithLogoToClipboard(params: EmailWithLogoParams): Promise<boolean> {
  const html = generateHtmlWithLogo(params);
  const plain = generatePlainTextWithLogo(params);

  try {
    if (navigator.clipboard && window.ClipboardItem) {
      const htmlBlob = new Blob([html], { type: 'text/html' });
      const textBlob = new Blob([plain], { type: 'text/plain' });
      const item = new ClipboardItem({
        'text/html': htmlBlob,
        'text/plain': textBlob,
      });
      await navigator.clipboard.write([item]);
      return true;
    } else {
      await navigator.clipboard.writeText(plain);
      return true;
    }
  } catch (err) {
    console.warn('Clipboard write failed, fallback to plain text', err);
    try {
      await navigator.clipboard.writeText(plain);
      return true;
    } catch (e) {
      return false;
    }
  }
}

/**
 * Télécharge un fichier .eml prêt pour Microsoft Outlook avec le logo complet
 */
export function downloadEmlEmail(params: EmailWithLogoParams, filename?: string) {
  const html = generateHtmlWithLogo(params);
  const emlLines = [
    `From: ${params.senderName} <${params.senderEmail}>`,
    `To: ${params.recipient}`,
    `Subject: =?utf-8?B?${btoa(unescape(encodeURIComponent(params.subject)))}?=`,
    `MIME-Version: 1.0`,
    `Content-Type: text/html; charset=utf-8`,
    `Content-Transfer-Encoding: 8bit`,
    ``,
    html,
  ];

  const blob = new Blob([emlLines.join('\r\n')], { type: 'message/rfc822' });
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url;
  a.download = filename || `Email_${params.subject.replace(/[^a-zA-Z0-9]/g, '_').substring(0, 30)}.eml`;
  document.body.appendChild(a);
  a.click();
  document.body.removeChild(a);
  URL.revokeObjectURL(url);
}
