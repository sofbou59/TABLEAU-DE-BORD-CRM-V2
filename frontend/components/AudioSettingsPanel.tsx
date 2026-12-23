import React, { useState, useRef } from 'react';
import { Mic, Square, Play } from 'lucide-react';
import { saveStoredAdvancedSettings } from '../utils/cabinetSettingsStorage';
import { purgeOldCallNotes } from '../utils/rgpd';
/** Paramètres › Micro & transcription (test du micro, enregistrement d'essai) ; le flux micro reste partagé avec la page parente. */
export const AudioSettingsPanel: React.FC<any> = ({ audioContextRef, isTestingMic, mediaStreamRef, micVolume, recognitionRef, setIsTestingMic, setMicVolume, setSettings, settings, showSaveSuccess, stopMicTest }) => {
  const [micTranscript, setMicTranscript] = useState<string>('');
  const [isRecordingSample, setIsRecordingSample] = useState(false);
  const [audioBlobUrl, setAudioBlobUrl] = useState<string | null>(null);
  const mediaRecorderRef = useRef<MediaRecorder | null>(null);
  const audioChunksRef = useRef<Blob[]>([]);

  // Nettoyage audio au démontage
  const startMicTest = async () => {
    try {
      if (!navigator.mediaDevices || !navigator.mediaDevices.getUserMedia) {
        throw new Error('getUserMedia non supporté dans cet environnement');
      }

      const stream = await navigator.mediaDevices.getUserMedia({ audio: true });
      mediaStreamRef.current = stream;
      setIsTestingMic(true);

      const AudioContextClass = window.AudioContext || (window as any).webkitAudioContext;
      const ctx = new AudioContextClass();
      audioContextRef.current = ctx;

      const analyser = ctx.createAnalyser();
      analyser.fftSize = 256;
      const source = ctx.createMediaStreamSource(stream);
      source.connect(analyser);

      const dataArray = new Uint8Array(analyser.frequencyBinCount);

      const checkVolume = () => {
        if (!mediaStreamRef.current) return;
        analyser.getByteFrequencyData(dataArray);
        let sum = 0;
        for (let i = 0; i < dataArray.length; i++) {
          sum += dataArray[i];
        }
        const avg = sum / dataArray.length;
        setMicVolume(Math.min(100, Math.round((avg / 128) * 100)));
        requestAnimationFrame(checkVolume);
      };
      checkVolume();

      const SpeechRecognition = (window as any).SpeechRecognition || (window as any).webkitSpeechRecognition;
      if (SpeechRecognition) {
        try {
          const rec = new SpeechRecognition();
          rec.lang = 'fr-FR';
          rec.continuous = true;
          rec.interimResults = true;
          rec.onresult = (event: any) => {
            let transcriptText = '';
            for (let i = 0; i < event.results.length; i++) {
              transcriptText += event.results[i][0].transcript + ' ';
            }
            setMicTranscript(transcriptText);
          };
          rec.start();
          recognitionRef.current = rec;
        } catch (e) {
          console.warn("SpeechRecognition indisponible", e);
        }
      }
    } catch (err: any) {
      // Aucun test simulé : on affiche la vraie raison de l'échec
      setIsTestingMic(false);
      setMicVolume(0);
      setMicTranscript(
        `✗ Micro inaccessible : ${
          err?.name === 'NotAllowedError'
            ? 'autorisation refusée (cliquez sur le cadenas de la barre d’adresse pour autoriser le micro).'
            : err?.name === 'NotFoundError'
              ? 'aucun micro détecté sur cet ordinateur.'
              : err?.message || 'erreur inconnue.'
        }`,
      );
    }
  };

  const startSampleRecording = () => {
    setIsRecordingSample(true);
    if (mediaStreamRef.current) {
      try {
        const mediaRecorder = new MediaRecorder(mediaStreamRef.current);
        mediaRecorderRef.current = mediaRecorder;
        audioChunksRef.current = [];

        mediaRecorder.ondataavailable = (event) => {
          if (event.data.size > 0) {
            audioChunksRef.current.push(event.data);
          }
        };

        mediaRecorder.onstop = () => {
          const audioBlob = new Blob(audioChunksRef.current, { type: 'audio/webm' });
          const audioUrl = URL.createObjectURL(audioBlob);
          setAudioBlobUrl(audioUrl);
          setIsRecordingSample(false);
        };

        mediaRecorder.start();

        setTimeout(() => {
          if (mediaRecorder.state === 'recording') {
            mediaRecorder.stop();
          }
        }, 5000);
        return;
      } catch (e) {}
    }

    // Pas de micro actif : aucun faux enregistrement
    setIsRecordingSample(false);
    setMicTranscript('✗ Lancez d’abord le test du micro (autorisation du navigateur) avant d’enregistrer un échantillon.');
  };

  const stopSampleRecording = () => {
    if (mediaRecorderRef.current && mediaRecorderRef.current.state === 'recording') {
      mediaRecorderRef.current.stop();
    }
  };

  // 6. Gestion des Tarifs & Pôles

  return (
    <div className="bg-white border border-slate-200 rounded-2xl p-6 shadow-2xs space-y-6 text-xs">
      {/* RGPD : transcription et dictée */}
      <div className="p-4 rounded-2xl border border-amber-200 bg-amber-50/60 space-y-3">
        <h3 className="text-sm font-bold text-slate-900">Transcription des appels et dictée — confidentialité (RGPD)</h3>
        <ul className="list-disc ml-5 space-y-1 text-slate-700">
          <li>
            La reconnaissance vocale est celle du navigateur : avec <strong>Google Chrome</strong>, l’audio est transmis à Google ; avec <strong>Microsoft Edge</strong>, à
            Microsoft. Le CRM n’enregistre jamais l’audio, seulement le texte obtenu. Le CRM ne peut pas garantir la suppression de l’audio chez ces prestataires.
          </li>
          <li>
            La synthèse par IA (si la clé est configurée sur le serveur) transmet les notes et la fiche à Anthropic (Claude). Voir le registre dans le fichier
            <code> RGPD.md</code>.
          </li>
          <li>Informez votre interlocuteur en début d’appel que la conversation est transcrite pour la prise de notes ; s’il refuse, arrêtez la transcription.</li>
        </ul>
        <label className="flex items-center gap-2 font-bold text-slate-900">
          <input
            type="checkbox"
            checked={settings.transcriptionEnabled !== false}
            onChange={(e) => setSettings({ ...settings, transcriptionEnabled: e.target.checked })}
          />
          Autoriser la transcription des appels et la dictée des notes
        </label>
        <label className="flex flex-wrap items-center gap-2 text-slate-700">
          Conserver les notes brutes d’appel (transcriptions)
          <input
            type="number"
            min={1}
            max={60}
            value={settings.transcriptionRetentionMonths || 6}
            onChange={(e) => setSettings({ ...settings, transcriptionRetentionMonths: Math.max(1, Math.min(60, Number(e.target.value) || 6)) })}
            className="w-16 p-1.5 border border-slate-300 rounded"
          />
          mois après l’appel (la synthèse validée est conservée avec le dossier).
        </label>
        <div className="flex flex-wrap gap-2">
          <button
            type="button"
            onClick={() => {
              saveStoredAdvancedSettings(settings);
              showSaveSuccess('Paramètres de transcription enregistrés.');
            }}
            className="px-3 py-2 bg-[#152a4a] text-white font-bold rounded-lg"
          >
            Enregistrer
          </button>
          <button
            type="button"
            onClick={() => {
              const months = settings.transcriptionRetentionMonths || 6;
              const preview = purgeOldCallNotes(months, true);
              if (!preview) return showSaveSuccess(`Aucune note brute d’appel de plus de ${months} mois.`);
              if (!window.confirm(`Effacer définitivement les notes brutes d’appel de ${preview} dossier(s) (appels de plus de ${months} mois) ? Les synthèses sont conservées.`)) return;
              const n = purgeOldCallNotes(months, false);
              showSaveSuccess(`${n} dossier(s) purgé(s) : notes brutes effacées, synthèses conservées.`);
            }}
            className="px-3 py-2 border border-rose-300 text-rose-700 font-bold rounded-lg"
          >
            Purger les notes brutes trop anciennes
          </button>
        </div>
      </div>

      <div>
        <h3 className="text-base font-bold text-slate-900 flex items-center gap-2">
          <Mic className="w-5 h-5 text-rose-600" />
          Banc d'Essai Microphone & Enregistrement Audio
        </h3>
        <p className="text-slate-500 text-[11px] mt-0.5">
          Testez votre micro en direct, vérifiez la détection sonore et la transcription automatique de vos paroles.
        </p>
      </div>

      <div className="grid grid-cols-1 md:grid-cols-2 gap-6">
        {/* Colonne 1 : Test Direct */}
        <div className="space-y-4 bg-slate-50 p-5 rounded-2xl border border-slate-200">
          <div className="flex items-center justify-between">
            <span className="font-bold text-slate-900 uppercase">
              Niveau d'entrée du Microphone
            </span>
            <span
              className={`px-2 py-0.5 rounded font-bold text-xs ${
                isTestingMic ? 'bg-emerald-100 text-emerald-800 animate-pulse' : 'bg-slate-200 text-slate-600'
              }`}
            >
              {isTestingMic ? 'Micro Actif' : 'Micro Inactif'}
            </span>
          </div>

          {/* Vu-mètre audio */}
          <div className="space-y-1.5">
            <div className="h-4 bg-slate-200 rounded-full overflow-hidden p-0.5 border border-slate-300">
              <div
                className="h-full bg-gradient-to-r from-emerald-500 via-yellow-400 to-rose-500 rounded-full transition-all duration-75"
                style={{ width: `${micVolume}%` }}
              />
            </div>
            <div className="flex justify-between text-[10px] text-slate-400 font-mono">
              <span>0%</span>
              <span>Volume : {micVolume}%</span>
              <span>100%</span>
            </div>
          </div>

          {/* Commandes test */}
          <div className="flex gap-2">
            {!isTestingMic ? (
              <button
                onClick={startMicTest}
                className="flex-1 py-2.5 bg-blue-600 hover:bg-blue-700 text-white font-bold rounded-xl flex items-center justify-center gap-2"
              >
                <Mic className="w-4 h-4" />
                <span>Démarrer le test du micro</span>
              </button>
            ) : (
              <button
                onClick={stopMicTest}
                className="flex-1 py-2.5 bg-rose-600 hover:bg-rose-700 text-white font-bold rounded-xl flex items-center justify-center gap-2"
              >
                <Square className="w-4 h-4" />
                <span>Arrêter le test</span>
              </button>
            )}
          </div>

          {/* Test d'enregistrement échantillon */}
          {isTestingMic && (
            <div className="pt-3 border-t border-slate-200 space-y-2">
              <span className="text-[11px] font-bold text-slate-700 block">
                Enregistrer un extrait vocal de test :
              </span>
              {!isRecordingSample ? (
                <button
                  onClick={startSampleRecording}
                  className="px-3 py-1.5 bg-slate-800 hover:bg-slate-900 text-white rounded-lg font-bold text-xs flex items-center gap-1.5"
                >
                  <Play className="w-3.5 h-3.5" />
                  <span>Enregistrer 5 secondes</span>
                </button>
              ) : (
                <button
                  onClick={stopSampleRecording}
                  className="px-3 py-1.5 bg-rose-600 text-white rounded-lg font-bold text-xs flex items-center gap-1.5 animate-pulse"
                >
                  <Square className="w-3.5 h-3.5" />
                  <span>Arrêter l'enregistrement</span>
                </button>
              )}

              {audioBlobUrl && (
                <div className="pt-2">
                  <audio controls src={audioBlobUrl} className="w-full h-8" />
                </div>
              )}
            </div>
          )}
        </div>

        {/* Colonne 2 : Transcription en direct */}
        <div className="bg-slate-50 p-5 rounded-2xl border border-slate-200 space-y-3 flex flex-col justify-between">
          <div>
            <span className="font-bold text-slate-900 uppercase block mb-1">
              Transcription textuelle en direct (Speech-to-Text) :
            </span>
            <p className="text-[11px] text-slate-500">
              Les mots prononcés dans votre micro sont transcrits ici en direct :
            </p>
            <div className="mt-3 p-3 bg-white border border-slate-200 rounded-xl min-h-[140px] text-slate-800 text-xs leading-relaxed font-sans whitespace-pre-wrap">
              {micTranscript ||
                (isTestingMic
                  ? "Parlez dans votre micro, vos paroles s'affichent ici..."
                  : "Cliquez sur « Démarrer le test » pour activer l'écoute.")}
            </div>
          </div>

          <div className="text-[10px] text-slate-400">
            Moteur : Reconnaissance vocale Web Speech API native compatible Chrome & Edge.
          </div>
        </div>
      </div>
    </div>
  );
};
