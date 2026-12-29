import { dirname, join, resolve } from 'node:path';
import { serveStatic } from '@hono/node-server/serve-static';
import { createApp } from './app.ts';
import { createBackups, moveBackups } from './backup.ts';
import { openDb } from './db.ts';
import { dataDir, embeddedFiles, install, installedBackups, isInstalled, logToFile, openProgram, packaged, showMessage, uninstall } from './desktop.ts';
import { createNetwork } from './network.ts';

const demo = process.argv.includes('--demo');
const port = Number(process.env.PORT ?? (demo ? 4181 : 4180));
const url = `http://localhost:${port}`;

/** Diz se quem responde na porta é o próprio Bancada, e não outro programa. */
const alreadyOpen = () => fetch(`http://127.0.0.1:${port}/api/session`, { signal: AbortSignal.timeout(3000) })
  .then((res) => res.json()).then((data) => typeof (data as { needsSetup?: unknown }).needsSetup === 'boolean', () => false);

async function main() {
  if (packaged) {
    logToFile();
    if (process.argv.includes('--desinstalar')) return uninstall(await alreadyOpen());
    if (!isInstalled()) return install(await alreadyOpen());
    if (!process.argv.includes('--servir')) return openProgram();
  }

  const dbPath = resolve(demo ? 'data/demo.db' : (process.env.DB_PATH ?? join(dataDir, 'bancada.db')));
  const db = openDb(dbPath);
  const besideData = join(dirname(dbPath), 'backups');
  const withProgram = packaged && !process.env.DB_PATH;
  if (withProgram && !process.env.BACKUP_DIR) {
    // Uma falha aqui não pode impedir a loja de abrir o sistema.
    try { moveBackups(besideData, installedBackups); } catch (error) { console.error('Falha ao mover os backups antigos:', error); }
  }
  const backups = demo ? undefined : createBackups(db, dbPath, process.env.BACKUP_DIR ?? (withProgram ? installedBackups : besideData));
  const network = createNetwork(db, port, demo ? '127.0.0.1' : process.env.HOST);
  const app = createApp(db, backups, demo ? undefined : network);
  if (packaged) app.get('*', embeddedFiles());
  else {
    app.use('*', serveStatic({ root: './dist' }));
    app.get('*', serveStatic({ path: './dist/index.html' }));
  }

  try {
    await network.start(app.fetch);
  } catch (error) {
    db.close();
    if ((error as NodeJS.ErrnoException).code !== 'EADDRINUSE') throw error;
    const message = `A porta ${port} já está em uso por outro programa, ou o Bancada já está aberto.`;
    process.exitCode = 1;
    return packaged ? showMessage(message) : console.log(message);
  }
  console.log(`Bancada em ${url}`);
  backups?.start();
  if (packaged) {
    // A janela segura a entrada deste processo aberta. Quando ela fecha, ou cai, é hora de guardar o dia e sair.
    process.stdin.resume().once('close', () => {
      network.close();
      void backups?.run().catch((error: unknown) => console.error('Falha no backup ao fechar:', error)).finally(() => { db.close(); process.exit(); });
    }).on('error', () => undefined);
  }
}

main().catch((error: unknown) => {
  console.error(error);
  if (packaged) showMessage(`Não foi possível abrir o Bancada. Os detalhes estão em ${join(dataDir, 'bancada.log')}.`);
  process.exit(1);
});
