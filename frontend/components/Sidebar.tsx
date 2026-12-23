import React from 'react';
import { ArrowLeftRight, Users, BarChart3, FileCheck, LogOut, Settings, Shield, Mail, Ticket, Timer, Search, CalendarDays } from 'lucide-react';
import { UserProfile, USERS_LIST } from '../utils/userSession';
import { apiJson, getEspace } from '../serverSync';

interface SidebarProps {
  currentView: 'prospects' | 'portefeuille' | 'dossier_client' | 'controle' | 'mandats' | 'settings' | 'emails' | 'ago' | 'tickets' | 'temps' | 'appel_client' | 'recherche' | 'agenda' | 'prospects_suivi' | 'juridique';
  onNavigate: (view: 'prospects' | 'portefeuille' | 'controle' | 'mandats' | 'settings' | 'emails' | 'ago' | 'tickets' | 'temps' | 'recherche' | 'agenda' | 'juridique') => void;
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
  anomaliesCount = 0,
  mailQueueCount = 0,
  ticketsCount = 0,
  currentUser = USERS_LIST[0],
  onLogout,
  isAdmin = false,
  onEnable2fa,
}) => {
  const espace = getEspace();
  // Consulting (structure en création) : seulement les prospects pour l'instant
  const complet = espace.structure !== 'conseil';
  const allerVers = async (e: { structure: string; url: string }) => {
    if (!espace.passerelle) return void (window.location.href = e.url);
    try {
      window.location.href = (await apiJson('/api/passerelle/connexion', { method: 'POST', body: JSON.stringify({ cible: e.structure }) })).url;
    } catch {
      window.location.href = e.url;
    }
  };

  return (
    <aside className="q3-nav w-64 bg-[#0d1e38] overflow-y-auto text-slate-300 flex flex-col justify-between shrink-0 h-screen sticky top-0 z-30 select-none">
      {/* Top Brand Logo */}
      <div>
        <div className="p-6 text-center border-b border-[#1c3252]/50">
          <div className="inline-flex flex-col items-center">
            <span className="text-3xl font-light text-white tracking-wider font-serif">
              Q3
            </span>
            <span className="text-[10px] tracking-[0.25em] text-cyan-400 uppercase font-semibold mt-0.5">
              {espace.structure === 'social' ? 'SOCIAL' : 'EXPERTISE'}
            </span>
          </div>
          {isAdmin && espace.autres.length > 0 && (
            <div className="mt-3 space-y-1">
              {espace.autres.map((e) => (
                <button
                  key={e.structure}
                  onClick={() => allerVers(e)}
                  className="w-full flex items-center justify-center gap-1.5 px-2 py-1 rounded-lg border border-[#1c3252] text-[11px] text-slate-300 hover:bg-[#152a47] hover:text-white"
                  title={`Ouvrir l’espace ${e.nom}`}
                >
                  <ArrowLeftRight className="w-3 h-3" /> {e.nom}
                </button>
              ))}
            </div>
          )}
        </div>

        {/* Navigation Menu */}
        <nav className="p-4 space-y-1.5 text-xs font-semibold">
          <button
            onClick={() => onNavigate('prospects')}
            className={`w-full flex items-center gap-3 px-3.5 py-2.5 rounded-xl transition-colors text-left ${
              currentView === 'prospects' || currentView === 'appel_client' || currentView === 'prospects_suivi'
                ? 'bg-[#1d3a63] text-white shadow-xs ring-1 ring-blue-500/20'
                : 'hover:bg-[#152a47] text-slate-300 hover:text-white'
            }`}
          >
            <Users className="w-4 h-4 text-blue-400" />
            <span>Clients & prospects</span>
          </button>

          <button
            onClick={() => onNavigate('recherche')}
            className={`w-full flex items-center gap-3 px-3.5 py-2.5 rounded-xl transition-colors text-left ${
              currentView === 'recherche' ? 'bg-[#1d3a63] text-white shadow-xs ring-1 ring-blue-500/20' : 'hover:bg-[#152a47] text-slate-300 hover:text-white'
            }`}
          >
            <Search className="w-4 h-4 text-yellow-300" />
            <span>Recherche</span>
          </button>

          <button
            onClick={() => onNavigate('agenda')}
            className={`w-full flex items-center gap-3 px-3.5 py-2.5 rounded-xl transition-colors text-left ${
              currentView === 'agenda' ? 'bg-[#1d3a63] text-white shadow-xs ring-1 ring-blue-500/20' : 'hover:bg-[#152a47] text-slate-300 hover:text-white'
            }`}
          >
            <CalendarDays className="w-4 h-4 text-violet-300" />
            <span>Agenda</span>
          </button>

          {complet && (
          <button
            onClick={() => onNavigate('portefeuille')}
            className={`w-full flex items-center gap-3 px-3.5 py-2.5 rounded-xl transition-colors text-left ${
              currentView === 'portefeuille' || currentView === 'dossier_client'
                ? 'bg-[#1d3a63] text-white shadow-xs ring-1 ring-blue-500/20'
                : 'hover:bg-[#152a47] text-slate-300 hover:text-white'
            }`}
          >
            <BarChart3 className="w-4 h-4 text-slate-400" />
            <span>Tableau de suivi</span>
          </button>
          )}

          <button
            onClick={() => onNavigate('tickets')}
            className={`w-full flex items-center justify-between px-3.5 py-2.5 rounded-xl transition-colors text-left ${
              currentView === 'tickets' ? 'bg-[#1d3a63] text-white shadow-xs ring-1 ring-blue-500/20' : 'hover:bg-[#152a47] text-slate-300 hover:text-white'
            }`}
          >
            <div className="flex items-center gap-3">
              <Ticket className="w-4 h-4 text-orange-300" />
              <span>Tickets</span>
            </div>
            {ticketsCount > 0 && <span className="px-1.5 py-0.2 rounded-full text-[10px] bg-orange-500 text-white font-mono font-bold">{ticketsCount}</span>}
          </button>

          {complet && (
          <button
            onClick={() => onNavigate('juridique')}
            className={`w-full flex items-center justify-between px-3.5 py-2.5 rounded-xl transition-colors text-left ${
              (currentView === 'controle' || currentView === 'ago' || currentView === 'juridique')
                ? 'bg-[#1d3a63] text-white shadow-xs ring-1 ring-blue-500/20'
                : 'hover:bg-[#152a47] text-slate-300 hover:text-white'
            }`}
          >
            <div className="flex items-center gap-3">
              <FileCheck className="w-4 h-4 text-emerald-400" />
              <span>{espace.structure === 'social' ? 'Contrats & avenants' : 'Juridique & contrôle'}</span>
            </div>
            {anomaliesCount > 0 && espace.structure !== 'social' && (
              <span className="px-1.5 py-0.2 rounded-full text-[10px] bg-red-600 text-white font-mono font-bold">
                {anomaliesCount}
              </span>
            )}
          </button>
          )}

          {complet && (
          <button
            onClick={() => onNavigate('temps')}
            className={`w-full flex items-center gap-3 px-3.5 py-2.5 rounded-xl transition-colors text-left ${
              currentView === 'temps' ? 'bg-[#1d3a63] text-white shadow-xs ring-1 ring-blue-500/20' : 'hover:bg-[#152a47] text-slate-300 hover:text-white'
            }`}
          >
            <Timer className="w-4 h-4 text-lime-300" />
            <span>Temps & facturation</span>
          </button>
          )}

          {complet && (
          <button
            onClick={() => onNavigate('emails')}
            className={`w-full flex items-center justify-between px-3.5 py-2.5 rounded-xl transition-colors text-left ${
              currentView === 'emails'
                ? 'bg-[#1d3a63] text-white shadow-xs ring-1 ring-blue-500/20'
                : 'hover:bg-[#152a47] text-slate-300 hover:text-white'
            }`}
          >
            <div className="flex items-center gap-3">
              <Mail className="w-4 h-4 text-sky-400" />
              <span>E-mails à envoyer</span>
            </div>
            {mailQueueCount > 0 && (
              <span className="px-1.5 py-0.2 rounded-full text-[10px] bg-blue-500 text-white font-mono font-bold">{mailQueueCount}</span>
            )}
          </button>
          )}


          {isAdmin && (
            <button
              onClick={() => onNavigate('settings')}
              className={`w-full flex items-center gap-3 px-3.5 py-2.5 rounded-xl transition-colors text-left ${
                currentView === 'settings'
                  ? 'bg-[#1d3a63] text-white shadow-xs ring-1 ring-blue-500/20'
                  : 'hover:bg-[#152a47] text-slate-300 hover:text-white'
              }`}
            >
              <Settings className="w-4 h-4 text-cyan-400" />
              <span>Paramètres du Cabinet</span>
            </button>
          )}

        
        <a href="/redaction.html" target="_blank" rel="noreferrer" className="block rounded-xl px-4 py-2 text-cyan-200 hover:bg-white/10">Rédaction · modèles neutres ↗</a>
        {espace.structure==='compta' && <a className="block rounded-xl px-4 py-2 text-slate-300 hover:bg-white/10" target="_blank" rel="noreferrer" href="https://www.societe.com/solutions/formalites">Formalités Societe.com ↗</a>}</nav>
      </div>

      {/* Bottom User Profile Section with Single Clean Account Switcher */}
      <div className="p-3 border-t border-[#1c3252]/50 bg-[#091527]/70 space-y-2">
        <div className="bg-[#0f223d] border border-[#1d3c63] rounded-xl p-2.5 flex items-center gap-2.5 shadow-sm">
          <div className={`w-8 h-8 shrink-0 rounded-full ${currentUser.avatarColor} text-white flex items-center justify-center font-bold text-xs border border-white/20 shadow-xs`}>
            {currentUser.initiales}
          </div>
          <div className="flex-1 min-w-0">
            <div className="text-[9px] uppercase tracking-wider text-cyan-400 font-bold mb-0.5">
              Collaborateur connecté :
            </div>
            <div className="text-white font-bold text-xs truncate" title={currentUser.email}>
              {currentUser.prenom} {currentUser.nom}
            </div>
          </div>
        </div>

        {onEnable2fa && (
          <button
            onClick={onEnable2fa}
            className="w-full flex items-center justify-center gap-2 px-3 py-2 rounded-xl text-xs font-semibold text-amber-300 bg-amber-500/10 hover:bg-amber-500/20 transition-colors"
          >
            <Shield className="w-3.5 h-3.5" />
            Activer la double authentification
          </button>
        )}

        {onLogout && (
          <button
            onClick={onLogout}
            className="w-full flex items-center justify-center gap-2 px-3 py-2 rounded-xl text-xs font-semibold text-slate-300 hover:text-white hover:bg-[#152a47] transition-colors"
          >
            <LogOut className="w-3.5 h-3.5" />
            Se déconnecter
          </button>
        )}

        <div className="flex items-center justify-between px-1 text-[11px] text-slate-400">
          <span className="flex items-center gap-1.5 text-[10px] text-emerald-400 font-medium">
            <span className="w-1.5 h-1.5 rounded-full bg-emerald-400 animate-pulse"></span>
            Session active
          </span>
          <span className="text-[10px] text-cyan-300 font-medium truncate max-w-[125px]">
            {currentUser.roleLabel}
          </span>
        </div>
      </div>
    </aside>
  );
};
