import { copyFileSync, existsSync, mkdirSync, readdirSync, renameSync, rmdirSync, rmSync, statSync } from 'node:fs';
import { copyFile } from 'node:fs/promises';
import { basename, dirname, isAbsolute, join, resolve } from 'node:path';
import { backup, DatabaseSync } from 'node:sqlite';
import type { BackupPlace, BackupSource, BackupStatus } from '../shared/domain.ts';
import { migrate, SCHEMA_VERSION } from './db.ts';
import { fail, localDay, queries } from './http.ts';

const KEEP = 7;
const KEEP_SAFETY = 3;
/** Copia tudo de uma vez, para nenhuma gravação entrar no meio. */
const ALL_PAGES = { rate: 1_000_000_000 };
const messageOf = (e: unknown) => (e instanceof Error ? e.message : String(e));

/** Leva as cópias de uma pasta usada por versões anteriores, sem substituir nem apagar nada. */
export function moveBackups(from: string, to: string) {
  if (!existsSync(from)) return;
  mkdirSync(to, { recursive: true });
  for (const file of readdirSync(from).filter((f) => f.endsWith('.db')))
    if (!existsSync(join(to, file))) renameSync(join(from, file), join(to, file));
  if (!readdirSync(from).length) rmdirSync(from);
}

export function createBackups(db: DatabaseSync, dbPath: string, dir: string) {
  const { get, run: exec } = queries(db);
  const prefix = `${basename(dbPath, '.db')}-`;
  const safetyPrefix = `${prefix}antes-de-restaurar-`;
  const filesIn = (folder: string, start: string, rest: RegExp) => (existsSync(folder) ? readdirSync(folder) : [])
    .filter((f) => f.startsWith(start) && rest.test(f.slice(start.length))).sort();
  const daily = (folder: string) => filesIn(folder, prefix, /^\d{4}-\d{2}-\d{2}\.db$/);
  const safety = (folder: string) => filesIn(folder, safetyPrefix, /^\d{4}-\d{2}-\d{2}-\d{6}\.db$/);
  const copyDir = () => get<{ dir: string }>('SELECT backup_copy_dir dir FROM shop')!.dir;
  let current: Promise<void> | null = null;
  let error = '';
  let copyError = '';

  /** Só substitui a cópia existente depois que a nova estiver completa. */
  async function replace(file: string, write: (temp: string) => Promise<unknown>) {
    const temp = `${file}.tmp`;
    rmSync(temp, { force: true });
    await write(temp);
    renameSync(temp, file);
  }
  const prune = (folder: string, files: string[], keep: number) => { for (const old of files.slice(0, -keep)) rmSync(join(folder, old)); };

  async function copyTo(folder: string) {
    if (!existsSync(folder)) throw new Error(`A pasta ${folder} não foi encontrada. Se for um pendrive, conecte-o.`);
    const last = daily(dir).at(-1);
    if (!last) return;
    await replace(join(folder, last), (temp) => copyFile(join(dir, last), temp));
    prune(folder, daily(folder), KEEP);
  }
  /** A segunda cópia pode falhar (pendrive fora, por exemplo) sem invalidar a primeira. */
  async function secondCopy() {
    const folder = copyDir();
    if (!folder) return;
    try { await copyTo(folder); copyError = ''; } catch (e) { copyError = messageOf(e); console.error('Falha na segunda cópia do backup:', e); }
  }
  async function make() {
    mkdirSync(dir, { recursive: true });
    await replace(join(dir, `${prefix}${localDay()}.db`), (temp) => backup(db, temp));
    prune(dir, daily(dir), KEEP);
    await secondCopy();
  }
  const run = () => (current ??= make()
    .then(() => { error = ''; }, (e: unknown) => { error = messageOf(e); throw e; })
    .finally(() => { current = null; }));
  const check = () => {
    const today = `${prefix}${localDay()}.db`;
    if (!daily(dir).includes(today)) run().catch((e: unknown) => console.error('Falha no backup:', e));
    else if (copyDir() && !daily(copyDir()).includes(today)) void secondCopy();
  };
  const place = (folder: string, files: string[], problem: string): BackupPlace => {
    const last = daily(folder).at(-1);
    return { dir: folder, last: last ? statSync(join(folder, last)).mtime.toISOString() : null, error: problem, files: files.reverse() };
  };

  return {
    run,
    start: () => { check(); setInterval(check, 3_600_000).unref(); },
    status(): BackupStatus {
      const folder = copyDir();
      return { ...place(resolve(dir), [...daily(dir), ...safety(dir)], error), copy: folder ? place(folder, daily(folder), copyError) : null };
    },
    async setCopyDir(folder: string) {
      if (folder) {
        if (!isAbsolute(folder) || !existsSync(folder) || !statSync(folder).isDirectory()) fail(400, 'Esta pasta não existe neste computador.');
        const target = resolve(folder).toLowerCase();
        if ([dir, dirname(dbPath)].some((d) => resolve(d).toLowerCase() === target)) fail(400, 'Escolha uma pasta diferente da que o sistema já usa.');
        if (daily(dir).length) await copyTo(folder).catch((e: unknown) => fail(409, `Não foi possível gravar nesta pasta: ${messageOf(e)}`));
      }
      exec('UPDATE shop SET backup_copy_dir = ?', folder);
      copyError = '';
      if (folder && !daily(dir).length) await run();
    },
    /** Troca os dados pelos de uma cópia. Antes guarda os atuais, para dar para voltar atrás. */
    async restore(source: BackupSource, name: string) {
      const folder = source === 'copy' ? copyDir() : dir;
      // O nome precisa estar na lista: assim nenhum outro arquivo do computador pode ser aberto por aqui.
      if (!folder || ![...daily(folder), ...(source === 'local' ? safety(folder) : [])].includes(name)) fail(404, 'Cópia não encontrada.');
      await current?.catch(() => undefined);
      const temp = `${dbPath}.restaurar`;
      const clean = () => { for (const suffix of ['', '-wal', '-shm']) rmSync(temp + suffix, { force: true }); };
      clean();
      try {
        copyFileSync(join(folder, name), temp);
        const old = new DatabaseSync(temp);
        try {
          let valid = false;
          let version = 0;
          try {
            valid = old.prepare('PRAGMA integrity_check').get()!.integrity_check === 'ok' && old.prepare("SELECT 1 FROM sqlite_master WHERE name = 'orders'").get() !== undefined;
            version = Number(old.prepare('PRAGMA user_version').get()!.user_version);
          } catch { /* arquivo que nem é um banco */ }
          if (!valid) fail(409, 'Esta cópia está danificada. Escolha outra.');
          if (version > SCHEMA_VERSION) fail(409, 'Esta cópia é de uma versão mais nova do Bancada. Atualize o programa antes de restaurar.');
          migrate(old);
          // Estas opções são deste computador, não da cópia. Todos entram de novo.
          const local = get<{ lan: number; dir: string }>('SELECT lan_access lan, backup_copy_dir dir FROM shop')!;
          old.prepare('UPDATE shop SET lan_access = ?, backup_copy_dir = ?').run(local.lan, local.dir);
          old.exec('DELETE FROM sessions');
          const stamp = `${localDay()}-${new Date().toTimeString().slice(0, 8).replaceAll(':', '')}`;
          mkdirSync(dir, { recursive: true });
          await replace(join(dir, `${safetyPrefix}${stamp}.db`), (file) => backup(db, file, ALL_PAGES));
          await backup(old, dbPath, ALL_PAGES);
          prune(dir, safety(dir), KEEP_SAFETY);
        } finally { old.close(); }
      } finally { clean(); }
    },
  };
}
export type Backups = ReturnType<typeof createBackups>;
