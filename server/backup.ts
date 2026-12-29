import { copyFileSync, existsSync, mkdirSync, readdirSync, renameSync, rmdirSync, rmSync, statSync } from 'node:fs';
import { copyFile } from 'node:fs/promises';
import { basename, dirname, isAbsolute, join, resolve } from 'node:path';
import { backup, DatabaseSync } from 'node:sqlite';
import type { BackupPlace, BackupSource, BackupStatus } from '../shared/domain.ts';
import { migrate, SCHEMA_VERSION } from './db.ts';
import { fail, localDay, queries } from './http.ts';
import { decryptFile, deriveKey, encryptFile, saltOf, type VaultKey } from './vault.ts';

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
  /** Na segunda cópia, os arquivos com senha terminam em `.bancada`. */
  const daily = (folder: string) => filesIn(folder, prefix, /^\d{4}-\d{2}-\d{2}\.(db|bancada)$/);
  const isLocked = (file: string) => file.endsWith('.bancada');
  const plainName = (file: string) => file.replace(/\.bancada$/, '.db');
  const nameFor = (file: string, key: VaultKey | null) => (key ? plainName(file).replace(/\.db$/, '.bancada') : plainName(file));
  const safety = (folder: string) => filesIn(folder, safetyPrefix, /^\d{4}-\d{2}-\d{2}-\d{6}\.db$/);
  const foreignPrefix = `${prefix}ja-estava-aqui-`;
  const foreign = (folder: string) => filesIn(folder, foreignPrefix, /^\d{4}-\d{2}-\d{2}-\d{6}\.(db|bancada)$/);
  const copyDir = () => get<{ dir: string }>('SELECT backup_copy_dir dir FROM shop')!.dir;
  const copyKey = (): VaultKey | null => {
    const row = get<{ salt: string; key: string }>('SELECT backup_salt salt, backup_key key FROM shop')!;
    return row.key ? { salt: Buffer.from(row.salt, 'hex'), key: Buffer.from(row.key, 'hex') } : null;
  };
  const saveKey = (key: VaultKey | null) => exec('UPDATE shop SET backup_salt = ?, backup_key = ?', key?.salt.toString('hex') ?? '', key?.key.toString('hex') ?? '');
  const opensWith = (file: string, key: VaultKey | null) => { try { return key !== null && saltOf(file).equals(key.salt); } catch { return false; } };
  const stampNow = () => `${localDay()}-${new Date().toTimeString().slice(0, 8).replaceAll(':', '')}`;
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

  /** Grava uma cópia, com senha se houver, e tira a versão do mesmo dia no outro formato. */
  async function write(from: string, folder: string, file: string, key: VaultKey | null) {
    const target = nameFor(file, key);
    await replace(join(folder, target), (temp) => (key ? encryptFile(from, temp, key) : copyFile(from, temp)));
    const other = key ? plainName(file) : nameFor(file, { salt: Buffer.alloc(0), key: Buffer.alloc(0) });
    if (other !== target) rmSync(join(folder, other), { force: true });
  }
  /** Regrava as cópias que já existem quando a senha muda. Passa por um arquivo deste computador, nunca pelo pendrive sem senha. */
  async function rewrite(folder: string, before: VaultKey | null, after: VaultKey | null) {
    const temp = `${dbPath}.regravar`;
    for (const file of [...daily(folder), ...foreign(folder)]) {
      const path = join(folder, file);
      if (!isLocked(file)) { if (after) await write(path, folder, file, after); continue; }
      if (!opensWith(path, before)) continue;
      try { await decryptFile(path, temp, before!.key); await write(temp, folder, file, after); } finally { rmSync(temp, { force: true }); }
    }
  }
  /** Uma pasta nova pode ter a cópia de hoje de outro computador, talvez a única. Ela muda de nome para não ser substituída. */
  function keepForeign(folder: string) {
    const last = daily(dir).at(-1);
    for (const file of daily(folder).filter((f) => last && plainName(f) === last)) renameSync(join(folder, file), join(folder, `${foreignPrefix}${stampNow()}${isLocked(file) ? '.bancada' : '.db'}`));
  }
  async function copyTo(folder: string) {
    if (!existsSync(folder)) throw new Error(`A pasta ${folder} não foi encontrada. Se for um pendrive, conecte-o.`);
    const last = daily(dir).at(-1);
    if (!last) return;
    await write(join(dir, last), folder, last, copyKey());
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
    else if (copyDir() && !daily(copyDir()).includes(nameFor(today, copyKey()))) void secondCopy();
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
      return { ...place(resolve(dir), [...daily(dir), ...safety(dir)], error), copy: folder ? { ...place(folder, [...daily(folder), ...foreign(folder)], copyError), protected: copyKey() !== null,
        locked: [...daily(folder), ...foreign(folder)].filter((f) => isLocked(f) && !opensWith(join(folder, f), copyKey())) } : null };
    },
    /** Troca, liga ou desliga (vazio) a senha da segunda cópia. A senha não é guardada, só a chave tirada dela. */
    async setCopyPassword(password: string) {
      const folder = copyDir();
      if (!folder) fail(409, 'Escolha antes a pasta da segunda cópia.');
      if (!existsSync(folder)) fail(409, 'A pasta da segunda cópia não foi encontrada. Se for um pendrive, conecte-o.');
      await current?.catch(() => undefined);
      const before = copyKey();
      const after = password ? await deriveKey(password) : null;
      await rewrite(folder, before, after).catch((e: unknown) => fail(409, `Não foi possível regravar as cópias: ${messageOf(e)}`));
      saveKey(after);
      await run();
    },
    async setCopyDir(folder: string, password = '') {
      if (folder) {
        if (!isAbsolute(folder) || !existsSync(folder) || !statSync(folder).isDirectory()) fail(400, 'Esta pasta não existe neste computador.');
        const target = resolve(folder).toLowerCase();
        if ([dir, dirname(dbPath)].some((d) => resolve(d).toLowerCase() === target)) fail(400, 'Escolha uma pasta diferente da que o sistema já usa.');
        const before = copyKey();
        const key = password ? await deriveKey(password) : before;
        saveKey(key);
        // A pasta pode já ter cópias sem senha, de quando foi usada antes.
        if (daily(dir).length === 0) await run();
        await (async () => { if (target !== resolve(copyDir() || dir).toLowerCase()) keepForeign(folder); if (key) await rewrite(folder, before, key); await copyTo(folder); })()
          .catch((e: unknown) => { saveKey(before); return fail(409, `Não foi possível gravar nesta pasta: ${messageOf(e)}`); });
      }
      exec('UPDATE shop SET backup_copy_dir = ?', folder);
      copyError = '';
    },
    /** Troca os dados pelos de uma cópia. Antes guarda os atuais, para dar para voltar atrás. */
    async restore(source: BackupSource, name: string, password = '') {
      const folder = source === 'copy' ? copyDir() : dir;
      // O nome precisa estar na lista: assim nenhum outro arquivo do computador pode ser aberto por aqui.
      if (!folder || ![...daily(folder), ...(source === 'local' ? safety(folder) : foreign(folder))].includes(name)) fail(404, 'Cópia não encontrada.');
      await current?.catch(() => undefined);
      const temp = `${dbPath}.restaurar`;
      const clean = () => { for (const suffix of ['', '-wal', '-shm']) rmSync(temp + suffix, { force: true }); };
      clean();
      try {
        let opened: VaultKey | null = null;
        if (isLocked(name)) {
          const file = join(folder, name);
          const own = copyKey();
          if (!opensWith(file, own) && !password) fail(409, 'Digite a senha desta cópia.');
          let salt: Buffer;
          try { salt = saltOf(file); } catch { return fail(409, 'Esta cópia está danificada. Escolha outra.'); }
          opened = opensWith(file, own) ? own : await deriveKey(password, salt);
          await decryptFile(file, temp, opened!.key).catch(() => fail(400, 'A senha não confere, ou o arquivo está danificado.'));
        } else copyFileSync(join(folder, name), temp);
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
          // Em um computador novo, a senha que abriu a cópia continua protegendo as próximas.
          const key = copyKey() ?? opened;
          old.prepare('UPDATE shop SET lan_access = ?, backup_copy_dir = ?, backup_salt = ?, backup_key = ?').run(local.lan, local.dir, key?.salt.toString('hex') ?? '', key?.key.toString('hex') ?? '');
          old.exec('DELETE FROM sessions');
          mkdirSync(dir, { recursive: true });
          await replace(join(dir, `${safetyPrefix}${stampNow()}.db`), (file) => backup(db, file, ALL_PAGES));
          await backup(old, dbPath, ALL_PAGES);
          prune(dir, safety(dir), KEEP_SAFETY);
        } finally { old.close(); }
      } finally { clean(); }
    },
  };
}
export type Backups = ReturnType<typeof createBackups>;
