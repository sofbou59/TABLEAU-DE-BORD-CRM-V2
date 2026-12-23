import React, { useState } from 'react';
import QRCode from 'qrcode';
import { Loader2, ShieldCheck } from 'lucide-react';
import { api } from '../serverSync';

/**
 * Activation de la double authentification : scan d'un QR code avec Microsoft Authenticator
 * (ou Google Authenticator), puis saisie du code à 6 chiffres.
 */
export const TwoFactorSetup: React.FC<{ mandatory?: boolean; onDone: () => void; onCancel?: () => void }> = ({
  mandatory = false,
  onDone,
  onCancel,
}) => {
  const [password, setPassword] = useState('');
  const [qr, setQr] = useState<string | null>(null);
  const [secret, setSecret] = useState('');
  const [code, setCode] = useState('');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const start = async (e: React.FormEvent) => {
    e.preventDefault();
    setBusy(true);
    setError(null);
    try {
      const res = await api('/api/2fa/setup', { method: 'POST', body: JSON.stringify({ password }) });
      const data = await res.json();
      if (!res.ok) throw new Error(data.error || 'Erreur');
      setSecret(data.secret);
      setQr(await QRCode.toDataURL(data.uri, { width: 220, margin: 1 }));
      setPassword('');
    } catch (err: any) {
      setError(err.message);
    } finally {
      setBusy(false);
    }
  };

  const confirm = async (e: React.FormEvent) => {
    e.preventDefault();
    setBusy(true);
    setError(null);
    try {
      const res = await api('/api/2fa/enable', { method: 'POST', body: JSON.stringify({ code }) });
      const data = await res.json();
      if (!res.ok) throw new Error(data.error || 'Erreur');
      onDone();
    } catch (err: any) {
      setError(err.message);
    } finally {
      setBusy(false);
    }
  };

  return (
    <div className="fixed inset-0 z-50 bg-slate-900/70 flex items-center justify-center p-4">
      <div className="bg-white rounded-2xl shadow-2xl w-full max-w-md p-6 space-y-4 text-sm text-slate-700">
        <h2 className="text-lg font-bold text-slate-900 flex items-center gap-2">
          <ShieldCheck className="w-5 h-5 text-emerald-600" />
          Double authentification
        </h2>
        <p className="text-xs text-slate-600">
          {mandatory
            ? 'Pour protéger les données du cabinet, chaque collaborateur doit activer la double authentification. '
            : ''}
          À chaque connexion, en plus du mot de passe, un code à 6 chiffres affiché sur votre téléphone sera demandé.
        </p>

        {!qr ? (
          <form onSubmit={start} className="space-y-3">
            <p className="text-xs">
              1. Installez <strong>Microsoft Authenticator</strong> (ou Google Authenticator) sur votre téléphone.
            </p>
            <label className="block text-xs font-semibold">
              2. Confirmez votre mot de passe
              <input
                type="password"
                autoComplete="current-password"
                required
                value={password}
                onChange={(e) => setPassword(e.target.value)}
                className="mt-1 w-full p-2 border border-slate-300 rounded-lg"
              />
            </label>
            <button disabled={busy} className="w-full py-2.5 bg-[#0d1e38] text-white font-bold rounded-xl flex items-center justify-center gap-2">
              {busy && <Loader2 className="w-4 h-4 animate-spin" />} Continuer
            </button>
          </form>
        ) : (
          <form onSubmit={confirm} className="space-y-3">
            <p className="text-xs">3. Dans l’application, ajoutez un compte et scannez ce QR code :</p>
            <img src={qr} alt="QR code de double authentification" className="mx-auto border border-slate-200 rounded-lg" />
            <p className="text-[11px] text-slate-500 text-center break-all">
              Ou saisissez la clé : <code className="font-mono select-all">{secret}</code>
            </p>
            <label className="block text-xs font-semibold">
              4. Saisissez le code affiché
              <input
                inputMode="numeric"
                autoComplete="one-time-code"
                required
                maxLength={7}
                value={code}
                onChange={(e) => setCode(e.target.value)}
                placeholder="123 456"
                className="mt-1 w-full p-2 border border-slate-300 rounded-lg font-mono text-lg tracking-widest text-center"
              />
            </label>
            <button disabled={busy} className="w-full py-2.5 bg-emerald-600 text-white font-bold rounded-xl flex items-center justify-center gap-2">
              {busy && <Loader2 className="w-4 h-4 animate-spin" />} Activer
            </button>
          </form>
        )}

        {error && <div className="p-2.5 bg-rose-50 border border-rose-200 text-rose-700 rounded-lg text-xs">{error}</div>}
        {!mandatory && onCancel && (
          <button onClick={onCancel} className="w-full text-xs text-slate-500 hover:text-slate-700">
            Plus tard
          </button>
        )}
      </div>
    </div>
  );
};
