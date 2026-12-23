import fs from 'fs';
import path from 'path';
import { config } from './config';

/** Petit fichier JSON de DATA_DIR, écrit de façon atomique (fichier temporaire puis renommage). */
export function jsonFile<T>(name: string, fallback: () => T) {
  const file = () => path.join(config.dataDir, name);
  let cache: T | null = null;
  return {
    read(): T {
      if (cache) return cache;
      try {
        cache = JSON.parse(fs.readFileSync(file(), 'utf8')) as T;
      } catch {
        cache = fallback();
      }
      return cache;
    },
    write(data: T) {
      fs.mkdirSync(config.dataDir, { recursive: true });
      fs.writeFileSync(file() + '.tmp', JSON.stringify(data, null, 1), { mode: 0o600 });
      fs.renameSync(file() + '.tmp', file());
      cache = data;
    },
  };
}
