import React from 'react';
import { ContactBar } from './ContactBar';
import { OfficialDocumentsPanel } from './OfficialDocumentsPanel';
import { ProspectClient } from '../types';

interface MandatsViewerProps {
  client: ProspectClient;
  onUpdateClient?: (client: ProspectClient) => void;
}

/** Mandats & LM d'un client : en-tête de contact + documents Word officiels du cabinet (publipostage à l'identique). */
export const MandatsViewer: React.FC<MandatsViewerProps> = ({ client, onUpdateClient }) => (
  <div className="space-y-6">
    <div className="bg-white border border-slate-200 rounded-xl px-4 py-2.5 flex flex-wrap items-center justify-between gap-2">
      <span className="font-bold text-slate-900">{[client.forme, client.raisonSociale].filter(Boolean).join(' ') || client.repNom}</span>
      <ContactBar client={client} />
    </div>
    <OfficialDocumentsPanel client={client} onUpdateClient={onUpdateClient} />
  </div>
);
