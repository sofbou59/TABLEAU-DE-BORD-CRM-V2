import React from 'react';
import {Navigation,type Page} from './Workspace';
import { UserProfile, USERS_LIST } from '../utils/userSession';
import { apiJson, getEspace } from '../serverSync';

interface SidebarProps {
  currentView: 'today' | 'prospects' | 'portefeuille' | 'dossier_client' | 'controle' | 'mandats' | 'settings' | 'emails' | 'ago' | 'tickets' | 'temps' | 'appel_client' | 'recherche' | 'agenda' | 'prospects_suivi' | 'juridique';
  onNavigate: (view:Page)=>void;
  /** Relances à envoyer par la personne connectée */
  mailQueueCount?: number;
  /** Tickets ouverts attribués à la personne connectée */
  ticketsCount?: number;
  anomaliesCount?: number;
  currentUser?: UserProfile;
  onLogout?: () => void;
  /** Seuls les administrateurs voient et ouvrent les paramètres du cabinet. */
  isAdmin?: boolean;
  /** Double authentification non activée : affiche un bouton pour l'activer */
  onEnable2fa?: () => void;
}

export const Sidebar: React.FC<SidebarProps> = ({
  currentView,
  onNavigate,

  mailQueueCount = 0,
  ticketsCount = 0,
  currentUser = USERS_LIST[0],
  onLogout,
  isAdmin = false,
  onEnable2fa,
}) => {
  const espace = getEspace();
  const allerVers = async (e: { structure: string; url: string }) => {
    if (!espace.passerelle) return void (window.location.href = e.url);
    try {
      window.location.href = (await apiJson('/api/passerelle/connexion', { method: 'POST', body: JSON.stringify({ cible: e.structure }) })).url;
    } catch {
      window.location.href = e.url;
    }
  };

  return <Navigation page={currentView} go={onNavigate} social={espace.structure==='social'} admin={isAdmin} profile={currentUser} emailCount={mailQueueCount} tickets={ticketsCount} change={isAdmin&&espace.autres[0]?()=>void allerVers(espace.autres[0]):undefined} logout={()=>onLogout?.()} secure={onEnable2fa} neutral={()=>window.open('/redaction.html','_blank','noopener,noreferrer')} formalities={()=>window.open('https://www.societe.com/solutions/formalites','_blank','noopener,noreferrer')}/>
}
