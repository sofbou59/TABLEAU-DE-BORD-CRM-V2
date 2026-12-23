import { createRequire } from 'module';

/**
 * Une erreur dans une seule action ne doit jamais arrêter tout le site (erreur 502 pour tout le monde).
 * - Express 4 ne récupère pas les erreurs des routes « async » : on les renvoie au gestionnaire d'erreurs
 *   (réponse 500 avec message), comme pour les routes classiques.
 * - Une erreur restée sans gestionnaire est écrite dans le journal du serveur au lieu de l'arrêter.
 */
export function installSafety() {
  const require = createRequire(import.meta.url);
  const Layer = require('express/lib/router/layer.js');
  Layer.prototype.handle_request = function handle(req: unknown, res: unknown, next: (err?: unknown) => void) {
    const fn = this.handle;
    if (fn.length > 3) return next();
    try {
      const out = fn(req, res, next);
      if (out && typeof out.catch === 'function') out.catch((err: unknown) => next(err || new Error('Erreur')));
    } catch (err) {
      next(err);
    }
  };
  process.on('unhandledRejection', (err) => console.error('[server] erreur non gérée (le site continue)', err));
  process.on('uncaughtException', (err) => console.error('[server] exception non gérée (le site continue)', err));
}
