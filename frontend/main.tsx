import {createRoot} from 'react-dom/client';
import App from './App.tsx';
import './index.css';
import { initServerSync } from './serverSync';
import { detectEmailLogo } from './utils/emailLogoService';
import { TwoFactorSetup } from './components/TwoFactorSetup';

const root = createRoot(document.getElementById('root')!);

initServerSync()
  .then((identity) => {
    document.documentElement.dataset.structure = identity.espace?.structure || 'compta';
    if (identity.twoFactorRequired) {
      // Accès aux données bloqué par le serveur tant que la double authentification n'est pas activée
      root.render(<TwoFactorSetup mandatory onDone={() => window.location.reload()} />);
      return;
    }
    detectEmailLogo();
    root.render(<App />);
  })
  .catch((err) => {
    console.error(err);
    root.render(
      <div className="min-h-screen flex items-center justify-center p-6 text-center text-slate-700">
        <div>
          <p className="font-semibold mb-2">Impossible de joindre le serveur du cabinet.</p>
          <button className="underline text-blue-700" onClick={() => window.location.reload()}>Réessayer</button>
        </div>
      </div>,
    );
  });
