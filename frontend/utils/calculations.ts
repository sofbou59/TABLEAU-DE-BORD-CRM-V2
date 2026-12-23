/**
 * Utilitaires de calcul financier et de validation pour Q3 Expertise
 */

export const calculateTtcMensuel = (honoAnnuelHT: number): number => {
  if (!honoAnnuelHT || isNaN(honoAnnuelHT)) return 0;
  // 12 mensualités avec TVA à 20%
  const mensuel = (honoAnnuelHT * 1.2) / 12;
  return Math.round(mensuel * 100) / 100;
};

export const calculateHonoAnnuelFromTtc = (ttcMensuel: number): number => {
  if (!ttcMensuel || isNaN(ttcMensuel)) return 0;
  const annuelHT = (ttcMensuel * 12) / 1.2;
  return Math.round(annuelHT);
};

export const formatEuro = (amount: number): string => {
  return new Intl.NumberFormat('fr-FR', {
    style: 'currency',
    currency: 'EUR',
    maximumFractionDigits: 2,
  }).format(amount || 0);
};

export const formatSiren = (siretOrSiren: string): string => {
  const clean = (siretOrSiren || '').replace(/\D/g, '').slice(0, 9);
  return clean.replace(/(\d{3})(\d{3})(\d{3})/, '$1 $2 $3');
};

/** IBAN masqué renvoyé par le serveur (« FR76 •••• … 123 ») : le RIB complet n'est jamais envoyé au navigateur sans demande. */
export const isMaskedIban = (iban?: string) => Boolean(iban && iban.includes('•'));

export const formatIban = (iban: string): string => {
  if (isMaskedIban(iban)) return iban;
  const clean = (iban || '').replace(/[^A-Za-z0-9]/g, '').toUpperCase();
  return clean.replace(/(.{4})/g, '$1 ').trim();
};

export const isIbanValid = (iban: string): boolean => {
  const s = (iban || '').replace(/[^A-Za-z0-9]/g, '').toUpperCase();
  if (!/^[A-Z]{2}\d{2}[A-Z0-9]{10,30}$/.test(s)) return false;

  const lengths: Record<string, number> = {
    FR: 27, MC: 27, BE: 16, DE: 22, ES: 24, IT: 27, CH: 21, GB: 22, LU: 20, NL: 18
  };
  const country = s.slice(0, 2);
  if (lengths[country] && lengths[country] !== s.length) return false;

  const rearranged = (s.slice(4) + s.slice(0, 4)).replace(/[A-Z]/g, (c) =>
    (c.charCodeAt(0) - 55).toString()
  );

  let remainder = 0;
  for (const digit of rearranged) {
    remainder = (remainder * 10 + parseInt(digit, 10)) % 97;
  }
  return remainder === 1;
};

export const isBicValid = (bic: string): boolean => {
  const s = (bic || '').replace(/[^A-Za-z0-9]/g, '').toUpperCase();
  return /^[A-Z]{4}[A-Z]{2}[A-Z0-9]{2}([A-Z0-9]{3})?$/.test(s);
};

export const getDaysUntilClosing = (exerciceStr: string): number | null => {
  if (!exerciceStr) return null;
  const match = /^(\d{1,2})\/(\d{1,2})/.exec(exerciceStr.trim());
  if (!match) return null;

  const day = parseInt(match[1], 10);
  const month = parseInt(match[2], 10) - 1;

  const now = new Date();
  now.setHours(0, 0, 0, 0);

  let closingDate = new Date(now.getFullYear(), month, day);
  if (closingDate < now) {
    closingDate = new Date(now.getFullYear() + 1, month, day);
  }

  const diffTime = closingDate.getTime() - now.getTime();
  return Math.ceil(diffTime / (1000 * 60 * 60 * 24));
};

export interface InpiStatus {
  daysLeft: number;
  isExpired: boolean;
  needsAlert11Mois: boolean;
  dateExpiration: string;
}

export const checkInpiValidity = (dateMandatInpi?: string, validiteMois: number = 12): InpiStatus | null => {
  if (!dateMandatInpi) return null;

  let issueDate: Date;
  if (dateMandatInpi.includes('/')) {
    const [d, m, y] = dateMandatInpi.split('/').map(Number);
    issueDate = new Date(y, m - 1, d);
  } else {
    issueDate = new Date(dateMandatInpi);
  }

  if (isNaN(issueDate.getTime())) return null;

  // Validité de 12 mois par défaut (3 mois si le greffe exige un pouvoir récent)
  const expirationDate = new Date(issueDate);
  expirationDate.setMonth(expirationDate.getMonth() + validiteMois);

  const now = new Date();
  now.setHours(0, 0, 0, 0);

  const diffDays = Math.ceil((expirationDate.getTime() - now.getTime()) / (1000 * 60 * 60 * 24));
  
  return {
    daysLeft: diffDays,
    isExpired: diffDays <= 0,
    needsAlert11Mois: diffDays > 0 && diffDays <= (validiteMois >= 12 ? 31 : 15), // dans le dernier mois (15 jours pour 3 mois)
    dateExpiration: expirationDate.toLocaleDateString('fr-FR'),
  };
};

export const getTodayFr = (): string => {
  return new Date().toLocaleDateString('fr-FR');
};
