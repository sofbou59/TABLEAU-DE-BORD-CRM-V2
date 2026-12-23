import express, { Router } from 'express';
import { canSee } from './access';
import { getDossiers } from './dossiers';
import { listFiles } from './files';

/**
 * Recherche dans la GED (noms des fichiers rangés dans les dossiers) : seulement les dossiers que la personne voit.
 * Les fiches, échanges, notes et tickets sont cherchés dans le navigateur, sur les données déjà filtrées par le serveur.
 */
export function rechercheRouter(): Router {
  const r = express.Router();
  r.get('/fichiers', (req, res) => {
    const n = (v: string) => v.normalize('NFD').replace(/[̀-ͯ]/g, '').toLowerCase();
    const q = n(String(req.query.q || '').trim()).slice(0, 100);
    if (q.length < 2) return res.json([]);
    const seul = req.query.dossier ? String(req.query.dossier) : '';
    const out: { dossierId: number; dossierNom: string; folder: string; name: string; addedAt: string }[] = [];
    for (const p of getDossiers()) {
      if (seul && String(p.id) !== seul) continue;
      if (!canSee(req.user!, p)) continue;
      for (const f of listFiles(String(p.id))) {
        if (n(`${f.name} ${f.source || ''}`).includes(q)) out.push({ dossierId: p.id, dossierNom: [p.forme, p.raisonSociale].filter(Boolean).join(' ') || p.repNom || String(p.id), folder: f.folder, name: f.name, addedAt: f.addedAt });
        if (out.length >= 200) break;
      }
      if (out.length >= 200) break;
    }
    res.setHeader('Cache-Control', 'no-store');
    res.json(out);
  });
  return r;
}
