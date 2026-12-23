import React, { useState } from 'react';
import { apiJson } from '../serverSync';

/** Remise à zéro des clients et prospects (administrateurs) : double confirmation + phrase à taper ; copie faite avant. */
export const RemiseAZeroPanel: React.FC = () => {
  const [msg, setMsg] = useState<string | null>(null);
  const go = async () => {
    if (!window.confirm('Supprimer TOUS les clients et prospects (seul le client test reste), avec leurs tickets, temps et e-mails en attente ?')) return;
    const phrase = window.prompt('Dernière confirmation : tapez REMISE A ZERO');
    if (phrase === null) return;
    try {
      const d = await apiJson('/api/admin/remise-a-zero', { method: 'POST', body: JSON.stringify({ confirmation: phrase.trim().toUpperCase() }) });
      setMsg(`✓ Base remise à zéro. Copie de sécurité : ${d.sauvegarde}. La page va se recharger.`);
      setTimeout(() => window.location.reload(), 1500);
    } catch (e: any) {
      setMsg(`✗ ${e.message}`);
    }
  };
  return (
    <div className="p-4 rounded-xl border border-rose-200 bg-rose-50/50 space-y-2 text-xs">
      <div className="font-bold text-rose-900">Remise à zéro des clients et prospects</div>
      <p className="text-slate-700">
        Pour repartir d’une base vide (vrais tests, import de la BDD) : clients, prospects, tickets, temps et e-mails en attente sont supprimés. Comptes,
        réglages, modèles et fichiers GED sont conservés ; une copie complète est faite avant (dossier <code>backups</code> du serveur). Fermez les autres
        onglets du site avant.
      </p>
      <button onClick={go} className="px-3 py-1.5 rounded-lg bg-rose-700 text-white font-bold">
        Remettre la base à zéro
      </button>
      {msg && <p className={`p-2 rounded ${msg.startsWith('✓') ? 'bg-emerald-50 text-emerald-900' : 'bg-rose-100 text-rose-800'}`}>{msg}</p>}
    </div>
  );
};
