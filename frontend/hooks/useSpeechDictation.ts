import { useEffect, useRef, useState } from 'react';

/**
 * Dictée vocale (reconnaissance vocale du navigateur, Chrome / Edge).
 * Indépendante de la transcription d'appel : chaque écran a sa propre instance.
 *
 * Attention RGPD : dans Chrome, l'audio est transmis aux serveurs de Google pour la reconnaissance ;
 * dans Edge, à ceux de Microsoft. Rien n'est enregistré par le CRM en dehors du texte obtenu.
 */
const SPEECH_MESSAGES: Record<string, string> = {
  'not-allowed': 'Micro refusé : cliquez sur le cadenas à gauche de l’adresse du site et autorisez le micro.',
  'service-not-allowed': 'Dictée bloquée par le navigateur : utilisez Google Chrome ou Microsoft Edge.',
  'audio-capture': 'Aucun micro détecté : vérifiez qu’un micro est branché et sélectionné.',
  network: 'Dictée interrompue : la reconnaissance vocale nécessite une connexion Internet.',
};

export const speechErrorMessage = (code: string) => SPEECH_MESSAGES[code] || `Dictée indisponible (${code}).`;

export function getSpeechRecognition(): any {
  return (window as any).SpeechRecognition || (window as any).webkitSpeechRecognition || null;
}

export function useSpeechDictation(onFinal: (text: string) => void) {
  const [active, setActive] = useState(false);
  const [interim, setInterim] = useState('');
  const [error, setError] = useState<string | null>(null);
  const recRef = useRef<any>(null);
  const wantedRef = useRef(false);
  const onFinalRef = useRef(onFinal);
  onFinalRef.current = onFinal;
  const supported = Boolean(getSpeechRecognition());

  const stop = () => {
    wantedRef.current = false;
    setActive(false);
    setInterim('');
    try {
      recRef.current?.stop();
    } catch {
      /* déjà arrêtée */
    }
    recRef.current = null;
  };

  const start = () => {
    const SR = getSpeechRecognition();
    if (!SR) {
      setError('Dictée vocale non disponible dans ce navigateur : utilisez Google Chrome ou Microsoft Edge.');
      return;
    }
    setError(null);
    const rec = new SR();
    rec.lang = 'fr-FR';
    rec.continuous = true;
    rec.interimResults = true;
    rec.onresult = (event: any) => {
      let partial = '';
      let final = '';
      for (let i = event.resultIndex; i < event.results.length; i++) {
        const r = event.results[i];
        if (r.isFinal) final += r[0].transcript + ' ';
        else partial += r[0].transcript;
      }
      setInterim(partial);
      if (final.trim()) onFinalRef.current(final.trim());
    };
    rec.onerror = (e: any) => {
      if (e.error === 'no-speech' || e.error === 'aborted') return;
      setError(speechErrorMessage(e.error));
      if (e.error === 'not-allowed' || e.error === 'service-not-allowed' || e.error === 'audio-capture') stop();
    };
    // Chrome coupe la reconnaissance après un silence : on la relance tant que la dictée est demandée
    rec.onend = () => {
      if (wantedRef.current) {
        setTimeout(() => {
          if (wantedRef.current) {
            try {
              rec.start();
            } catch {
              /* relance impossible */
            }
          }
        }, 250);
      } else setActive(false);
    };
    wantedRef.current = true;
    recRef.current = rec;
    try {
      rec.start();
      setActive(true);
    } catch (e: any) {
      setError(`Dictée impossible : ${e?.message || e}`);
      wantedRef.current = false;
    }
  };

  useEffect(() => () => stop(), []);

  return { supported, active, interim, error, start, stop, clearError: () => setError(null) };
}
