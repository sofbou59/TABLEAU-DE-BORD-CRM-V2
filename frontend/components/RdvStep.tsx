import React from 'react';
import { ProspectClient } from '../types';
import { HOUR_SLOTS, formatHour, parseHour, sameHour, slotLabel } from '../utils/rdv';
import { isOutlookSendConfigured } from '../utils/outlookMail';
import { NotesTab } from './DossierNotesWorkspace';
import { ExternalLink, ChevronLeft, ArrowRight, Mic, Video } from 'lucide-react';

interface Props {
  /** Étape 2 : rendez-vous découverte (date, créneau, réunion Teams, notes de l'expert). */
  selectedProspect: ProspectClient;
  selectedProspectRef: React.RefObject<ProspectClient>;
  setActiveStep: (n: number) => void;
  setNotesWorkspace: (t: NotesTab | null) => void;
  updateLatestField: (field: keyof ProspectClient, value: any) => void;
  formatDateFrench: (d?: string) => string;
  handleOpenClientEmailPreview: () => void;
  teamsSync: { busy: boolean; error: string | null };
  syncTeamsMeeting: (date?: string, hour?: string) => Promise<void>;
}

export const RdvStep: React.FC<Props> = ({ selectedProspect, selectedProspectRef, setActiveStep, setNotesWorkspace, updateLatestField, formatDateFrench, handleOpenClientEmailPreview, teamsSync, syncTeamsMeeting }) => (
    <div className="space-y-3 text-xs">
      <div className="bg-slate-50/70 p-4 rounded-2xl border border-slate-200 space-y-3 max-w-4xl mx-auto">
        <div className="flex items-center justify-between border-b border-slate-200 pb-2">
          <div>
            <h3 className="font-bold text-sm text-[#0b192c]">
              Fixation du Rendez-vous Découverte par l'Expert-Comptable
            </h3>
            <p className="text-slate-500 text-[11px]">
              Choisissez la date, puis le créneau d’une heure.
            </p>
          </div>
          <span className="font-bold text-blue-700 bg-blue-100 px-2.5 py-1 rounded-full text-xs">
            {selectedProspect.expertComptable}
          </span>
        </div>

        <div className="space-y-3">
          {/* Date avec Calendrier */}
          <div>
            <label className="text-slate-800 font-bold block mb-1">
              Date retenue (Calendrier)
            </label>
            <div className="flex items-center gap-2">
              <input
                type="date"
                value={selectedProspect.rdvDate || ''}
                onChange={(e) => {
                  updateLatestField('rdvDate', e.target.value);
                  syncTeamsMeeting(e.target.value, selectedProspectRef.current.rdvHour);
                }}
                className="w-full p-1.5 bg-white border border-slate-300 rounded-xl font-mono font-bold text-slate-900"
              />
              {selectedProspect.rdvDate && (
                <span className="px-3 py-2 bg-blue-100 text-blue-900 font-bold rounded-xl whitespace-nowrap">
                  {formatDateFrench(selectedProspect.rdvDate)}
                </span>
              )}
            </div>
          </div>

          {/* Plage horaire en tranches de 1 heure de 9 h à 17 h */}
          <div>
            <div className="flex items-center justify-between mb-1.5">
              <label className="text-slate-800 font-bold block">
                Créneau d’une heure, entre 9 h et 17 h :
              </label>
              <span className="text-[11px] font-bold text-blue-700">
                {parseHour(selectedProspect.rdvHour) ? `Créneau retenu : ${slotLabel(selectedProspect.rdvHour)}` : 'Aucun créneau choisi'}
              </span>
            </div>

            <div className="grid grid-cols-4 lg:grid-cols-8 gap-1.5">
              {HOUR_SLOTS.map((slot) => {
                const isSelected = sameHour(selectedProspect.rdvHour, slot.id);
                return (
                  <button
                    key={slot.id}
                    type="button"
                    onClick={() => {
                      updateLatestField('rdvHour', slot.id);
                      syncTeamsMeeting(selectedProspectRef.current.rdvDate, slot.id);
                    }}
                    className={`p-1.5 rounded-lg border text-center font-bold text-xs transition-all ${
                      isSelected
                        ? 'bg-[#152a4a] text-white border-[#152a4a] shadow-xs ring-2 ring-blue-500/20'
                        : 'bg-white text-slate-700 border-slate-300 hover:border-blue-400 hover:bg-blue-50/50'
                    }`}
                  >
                    {slotLabel(slot.id)}
                  </button>
                );
              })}
            </div>
          </div>

          {/* Lien Teams : réel uniquement */}
          <div className="space-y-1.5">
            <label className="text-slate-800 font-bold block">Réunion Teams</label>
            {teamsSync.busy && <p className="text-blue-800 font-semibold">Création de la réunion Teams…</p>}
            {teamsSync.error && (
              <p className="p-2.5 bg-rose-50 border border-rose-200 rounded-xl text-[11px] text-rose-800">
                Réunion Teams non créée : {teamsSync.error}{' '}
                <button type="button" className="underline font-semibold" onClick={() => syncTeamsMeeting(selectedProspect.rdvDate, selectedProspect.rdvHour)}>
                  Réessayer
                </button>
              </p>
            )}
            {selectedProspect.rdvEventId && selectedProspect.rdvTeamsLink && (
              <p className="text-emerald-700 font-semibold">✓ Réunion Teams créée automatiquement dans votre calendrier (lien unique ci-dessous)</p>
            )}
            {isOutlookSendConfigured() && !selectedProspect.rdvTeamsLink ? (
              <p className="p-2.5 bg-blue-50/70 border border-blue-200 rounded-xl text-[11px] text-blue-900">
                Choisissez la date et le créneau : la réunion Teams est créée automatiquement dans votre calendrier Outlook, avec son lien unique.
              </p>
            ) : !selectedProspect.rdvTeamsLink ? (
              <p className="p-2.5 bg-amber-50 border border-amber-200 rounded-xl text-[11px] text-amber-900">
                Créez la réunion dans Teams ou dans votre calendrier Outlook, puis collez son lien ici. (Une fois Outlook relié dans les paramètres, la réunion est créée automatiquement.)
              </p>
            ) : null}
            <div className="flex gap-2">
              <input
                type="url"
                value={selectedProspect.rdvTeamsLink || ''}
                onChange={(e) => {
                  // Lien saisi à la main : il remplace la réunion automatique (qui n'est plus suivie)
                  updateLatestField('rdvTeamsLink', e.target.value.trim());
                  if (selectedProspectRef.current.rdvEventId) {
                    updateLatestField('rdvEventId', undefined);
                    updateLatestField('rdvEventSlot', undefined);
                  }
                }}
                placeholder="https://teams.microsoft.com/l/meetup-join/…"
                className="flex-1 p-2 bg-white border border-slate-300 rounded-xl font-mono text-blue-700 text-xs"
              />
              {selectedProspect.rdvTeamsLink && (
                <a href={selectedProspect.rdvTeamsLink} target="_blank" rel="noreferrer" className="px-3 py-2 bg-slate-200 hover:bg-slate-300 rounded-xl font-bold flex items-center gap-1">
                  <ExternalLink className="w-3.5 h-3.5" />
                  <span>Ouvrir</span>
                </a>
              )}
            </div>
            {selectedProspect.rdvInvitationSentAt && (
              <p className="text-emerald-700 font-semibold">✓ Invitation envoyée le {new Date(selectedProspect.rdvInvitationSentAt).toLocaleString('fr-FR', { dateStyle: 'short', timeStyle: 'short' })}</p>
            )}
          </div>

          {/* Notes et synthèse du rendez-vous : espace plein écran, conservé à toutes les étapes */}
          <div className="space-y-2">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <label className="text-slate-800 font-bold">Notes et synthèse de l’expert (rendez-vous)</label>
              <button
                type="button"
                onClick={() => setNotesWorkspace('rdv')}
                className="px-3 py-1.5 bg-indigo-600 hover:bg-indigo-700 text-white font-bold rounded-lg flex items-center gap-1.5"
              >
                <Mic className="w-3.5 h-3.5" /> Ouvrir les notes en plein écran (dictée, synthèse IA)
              </button>
            </div>
            <div className="p-3 bg-white border border-slate-200 rounded-xl text-[12px] text-slate-700 whitespace-pre-line max-h-40 overflow-auto">
              {selectedProspect.rdvSynthese || selectedProspect.rdvCompteRendu || 'Aucune note pour l’instant.'}
            </div>
            {selectedProspect.rdvSyntheseValideeAt && <p className="text-emerald-700 font-semibold">✓ Synthèse du rendez-vous validée</p>}
          </div>
        </div>

        {/* BOUTON EN UN CLIC : TEAMS + OUTLOOK + MAIL CLIENT (avec date 15/10/2026) */}
        <button
          onClick={handleOpenClientEmailPreview}
          className="w-full py-2 bg-gradient-to-r from-blue-700 to-indigo-700 hover:from-blue-800 hover:to-indigo-800 text-white font-bold rounded-xl shadow-lg transition-all text-xs flex items-center justify-center gap-2 cursor-pointer"
        >
          <Video className="w-4 h-4" />
          <span>
            {selectedProspect.rdvDate && parseHour(selectedProspect.rdvHour)
              ? `Prévisualiser et valider le RDV Teams du ${formatDateFrench(selectedProspect.rdvDate)} à ${formatHour(selectedProspect.rdvHour)} (invitation et mail au client)`
              : 'Choisissez la date et le créneau du rendez-vous'}
          </span>
        </button>
      </div>

      <div className="flex justify-between items-center pt-2 border-t border-slate-100">
        <button
          onClick={() => setActiveStep(1)}
          className="flex items-center gap-1.5 px-4 py-2 text-slate-600 hover:bg-slate-100 rounded-xl font-semibold"
        >
          <ChevronLeft className="w-4 h-4" />
          <span>Retour Appel & Fiche</span>
        </button>

        <button
          onClick={() => setActiveStep(3)}
          className="flex items-center gap-2 px-5 py-2.5 bg-blue-600 hover:bg-blue-700 text-white font-bold rounded-xl shadow-sm"
        >
          <span>Passer à l’acceptation du client</span>
          <ArrowRight className="w-4 h-4" />
        </button>
      </div>
    </div>
);
