/**
 * Arquivo de backup protegido por senha: AES-256-GCM, com a chave tirada da senha por scrypt.
 * Formato: marca (8 bytes), sal (16), vetor (12), conteúdo e etiqueta de autenticação (16).
 * Lê e grava em partes, porque o banco guarda as fotos e pode ser grande.
 */
import { createCipheriv, createDecipheriv, randomBytes, scrypt } from 'node:crypto';
import { closeSync, createReadStream, createWriteStream, openSync, readSync, rmSync, statSync } from 'node:fs';
import { appendFile } from 'node:fs/promises';
import { pipeline } from 'node:stream/promises';

export interface VaultKey { salt: Buffer; key: Buffer }
const MARK = Buffer.from('BANCADA1');
const [SALT, IV, TAG] = [16, 12, 16];
const HEADER = MARK.length + SALT + IV;

export const deriveKey = (password: string, salt: Buffer = randomBytes(SALT)) => new Promise<VaultKey>((resolve, reject) =>
  scrypt(password.normalize('NFKC'), salt, 32, { N: 2 ** 16, r: 8, p: 1, maxmem: 128 * 1024 * 1024 }, (error, key) => (error ? reject(error) : resolve({ salt, key }))));

function read(file: string, position: number, length: number) {
  const fd = openSync(file, 'r');
  try { const buffer = Buffer.alloc(length); return buffer.subarray(0, readSync(fd, buffer, 0, length, position)); } finally { closeSync(fd); }
}
function header(file: string) {
  const data = read(file, 0, HEADER);
  if (data.length < HEADER || !data.subarray(0, MARK.length).equals(MARK)) throw new Error('O arquivo não é uma cópia protegida do Bancada.');
  return { data, salt: data.subarray(MARK.length, MARK.length + SALT), iv: data.subarray(MARK.length + SALT) };
}
export const saltOf = (file: string) => header(file).salt;

export async function encryptFile(from: string, to: string, { salt, key }: VaultKey) {
  const iv = randomBytes(IV);
  const start = Buffer.concat([MARK, salt, iv]);
  const cipher = createCipheriv('aes-256-gcm', key, iv).setAAD(start);
  const out = createWriteStream(to);
  out.write(start);
  await pipeline(createReadStream(from), cipher, out);
  await appendFile(to, cipher.getAuthTag());
}
/** Só deixa o arquivo no destino se a senha estiver certa e nada tiver sido alterado. */
export async function decryptFile(from: string, to: string, key: Buffer) {
  const { data, iv } = header(from);
  const end = statSync(from).size - TAG;
  if (end <= HEADER) throw new Error('O arquivo está incompleto.');
  const decipher = createDecipheriv('aes-256-gcm', key, iv).setAAD(data).setAuthTag(read(from, end, TAG));
  try { await pipeline(createReadStream(from, { start: HEADER, end: end - 1 }), decipher, createWriteStream(to)); } catch (error) { rmSync(to, { force: true }); throw error; }
}
