import { createHash, randomBytes, randomInt, scrypt, timingSafeEqual } from 'node:crypto';

const OPTIONS = { N: 32768, r: 8, p: 1, maxmem: 64 * 1024 * 1024 };

const derive = (password: string, salt: Buffer) =>
  new Promise<Buffer>((resolve, reject) =>
    scrypt(password, salt, 32, OPTIONS, (error, key) => (error ? reject(error) : resolve(key))));

export async function hashPassword(password: string) {
  const salt = randomBytes(16);
  return `${salt.toString('hex')}:${(await derive(password, salt)).toString('hex')}`;
}

export async function verifyPassword(password: string, stored: string) {
  const [salt, key] = stored.split(':');
  return timingSafeEqual(await derive(password, Buffer.from(salt!, 'hex')), Buffer.from(key!, 'hex'));
}

export const newToken = (bytes = 32) => randomBytes(bytes).toString('base64url');

/** Código para imprimir: sem letras e números que se confundem no papel. */
const CODE_LETTERS = 'ABCDEFGHJKMNPQRSTUVWXYZ23456789';
export const newRecoveryCode = () => Array.from({ length: 5 }, () => Array.from({ length: 4 }, () => CODE_LETTERS[randomInt(CODE_LETTERS.length)]).join('')).join('-');
/** Quem digita pode esquecer os traços ou usar minúsculas. */
export const hashRecoveryCode = (code: string) => hashToken(code.toUpperCase().replace(/[^A-Z0-9]/g, ''));
export const hashToken = (token: string) => createHash('sha256').update(token).digest('hex');
