import { execFile } from 'child_process';
import fs from 'fs';
import os from 'os';
import path from 'path';

/**
 * Conversion Word → PDF par LibreOffice (sans interface), à partir du document rempli :
 * le PDF reprend exactement la mise en page du modèle Word (A4, marges, sauts de page, tableaux).
 */

const SOFFICE_CANDIDATES = [process.env.SOFFICE_PATH, '/usr/bin/soffice', '/usr/lib/libreoffice/program/soffice', '/opt/libreoffice/program/soffice', '/Applications/LibreOffice.app/Contents/MacOS/soffice'];

export function sofficePath(): string | null {
  for (const c of SOFFICE_CANDIDATES) if (c && fs.existsSync(c)) return c;
  return null;
}

// Une conversion à la fois (LibreOffice n'accepte pas deux instances sur le même profil)
let queue: Promise<unknown> = Promise.resolve();

export function docxToPdf(docx: Buffer): Promise<Buffer> {
  const bin = sofficePath();
  if (!bin) return Promise.reject(new Error('LibreOffice absent du serveur : conversion PDF impossible.'));
  const run = queue.then(
    () =>
      new Promise<Buffer>((resolve, reject) => {
        const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'q3-pdf-'));
        const input = path.join(dir, 'document.docx');
        fs.writeFileSync(input, docx);
        const profile = `file://${path.join(os.tmpdir(), 'q3-lo-profile')}`;
        execFile(
          bin,
          [`-env:UserInstallation=${profile}`, '--headless', '--norestore', '--nologo', '--convert-to', 'pdf:writer_pdf_Export', '--outdir', dir, input],
          { timeout: 90_000, env: { PATH: process.env.PATH || '/usr/bin:/bin', HOME: dir, LANG: process.env.LANG || 'C.UTF-8' } },
          (err) => {
            try {
              const out = path.join(dir, 'document.pdf');
              if (err || !fs.existsSync(out)) return reject(new Error(`Conversion PDF échouée${err ? ` (${err.message.slice(0, 120)})` : ''}`));
              resolve(fs.readFileSync(out));
            } finally {
              fs.rmSync(dir, { recursive: true, force: true });
            }
          },
        );
      }),
  );
  queue = run.catch(() => undefined);
  return run;
}
