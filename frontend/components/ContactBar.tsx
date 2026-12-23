import React, { useState } from 'react';
import { TeamsMeetingModal } from './TeamsMeetingModal';
import { ProspectClient } from '../types';
import { ContactLinks } from './ContactLinks';

/** Coordonnées du dirigeant avec appel (Keyyo), e-mail et réunion Teams d'un clic, en tête de chaque écran de dossier. */
export const ContactBar: React.FC<{ client: ProspectClient; onEmail?: () => void; className?: string }> = ({ client, onEmail, className = '' }) => {
  const [teams, setTeams] = useState(false);
  const nom = [client.repCiv, client.repPrenom, (client.repNom || '').toUpperCase()].filter(Boolean).join(' ');
  if (!client.repTel && !client.repMail && !nom) return null;
  return (
    <div className={`inline-flex flex-wrap items-center gap-2 text-xs ${className}`} onClick={(e) => (e.target as HTMLElement).closest('a,button,input') && e.stopPropagation()}>
      {nom && <span className="font-semibold text-slate-700">{nom}</span>}
      {client.repTel && <span className="font-mono text-slate-500">{client.repTel}</span>}
      <ContactLinks phone={client.repTel || ''} />
      {onEmail ? (
        <button
          type="button"
          onClick={onEmail}
          disabled={!client.repMail}
          title={client.repMail ? `Écrire à ${client.repMail} (modèles du cabinet)` : 'Aucune adresse e-mail'}
          className="px-2 py-1 rounded-lg bg-blue-100 hover:bg-blue-200 text-blue-700 font-semibold disabled:bg-slate-100 disabled:text-slate-300"
        >
          ✉ E-mail
        </button>
      ) : (
        <ContactLinks email={client.repMail || ''} />
      )}
      <button
        type="button"
        onClick={() => setTeams(true)}
        title="Planifier une réunion Teams avec le client (calendrier Outlook)"
        className="px-2 py-1 rounded-lg bg-indigo-100 hover:bg-indigo-200 text-indigo-700 font-semibold"
      >
        ▶ Teams
      </button>
      {client.statut === 'ACTIF' && (
        <button
          type="button"
          onClick={() => window.dispatchEvent(new CustomEvent('q3:appel-client', { detail: { id: client.id } }))}
          title="Noter un appel / un échange (registre du dossier)"
          className="px-2 py-1 rounded-lg bg-emerald-100 hover:bg-emerald-200 text-emerald-800 font-semibold"
        >
          ✎ Note d’appel
        </button>
      )}
      {teams && <TeamsMeetingModal client={client} onClose={() => setTeams(false)} />}
    </div>
  );
};
