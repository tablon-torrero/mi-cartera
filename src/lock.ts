/**
 * Seguridad de la app:
 * - PIN de 6 dígitos: se guarda solo su hash (PBKDF2-SHA256 con sal) en el dispositivo.
 * - Datos iniciales: se publican cifrados (AES-256-GCM) en seed.enc. La clave va en el
 *   enlace privado, después del #, así que nunca llega al servidor.
 */
import type { AppData } from './db';

export const PIN_LENGTH = 6;
const PIN_ITERATIONS = 310_000;

const enc = new TextEncoder();

export function b64url(bytes: Uint8Array) {
  let s = '';
  for (const b of bytes) s += String.fromCharCode(b);
  return btoa(s).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '');
}

export function fromB64url(s: string) {
  const b = atob(s.replace(/-/g, '+').replace(/_/g, '/') + '==='.slice((s.length + 3) % 4));
  return Uint8Array.from(b, (c) => c.charCodeAt(0));
}

export function randomBytes(n: number) {
  return crypto.getRandomValues(new Uint8Array(n));
}

export async function hashPin(pin: string, salt: Uint8Array, iterations = PIN_ITERATIONS) {
  const key = await crypto.subtle.importKey('raw', enc.encode(pin), 'PBKDF2', false, ['deriveBits']);
  const bits = await crypto.subtle.deriveBits({ name: 'PBKDF2', hash: 'SHA-256', salt: salt as BufferSource, iterations }, key, 256);
  return b64url(new Uint8Array(bits));
}

export async function createPinRecord(pin: string) {
  const salt = randomBytes(16);
  return { pinHash: await hashPin(pin, salt), pinSalt: b64url(salt), pinIter: PIN_ITERATIONS };
}

export async function checkPin(pin: string, rec: { pinHash?: string; pinSalt?: string; pinIter?: number }) {
  if (!rec.pinHash || !rec.pinSalt) return false;
  const h = await hashPin(pin, fromB64url(rec.pinSalt), rec.pinIter ?? PIN_ITERATIONS);
  // comparación sin cortocircuito
  let diff = h.length ^ rec.pinHash.length;
  for (let i = 0; i < Math.min(h.length, rec.pinHash.length); i++) diff |= h.charCodeAt(i) ^ rec.pinHash.charCodeAt(i);
  return diff === 0;
}

async function streamBytes(data: Uint8Array, stream: CompressionStream | DecompressionStream) {
  const out = new Response(new Blob([data as BlobPart]).stream().pipeThrough(stream));
  return new Uint8Array(await out.arrayBuffer());
}

export type SeedPayload = Omit<AppData, 'settings'> & { settings: Partial<AppData['settings']> };

/** Cifra los datos. Devuelve el archivo (iv + datos) y la clave para el enlace. */
export async function sealSeed(payload: SeedPayload) {
  const raw = randomBytes(32);
  const key = await crypto.subtle.importKey('raw', raw, 'AES-GCM', false, ['encrypt']);
  const iv = randomBytes(12);
  const zipped = await streamBytes(enc.encode(JSON.stringify(payload)), new CompressionStream('gzip'));
  const ct = new Uint8Array(await crypto.subtle.encrypt({ name: 'AES-GCM', iv }, key, zipped));
  const file = new Uint8Array(iv.length + ct.length);
  file.set(iv);
  file.set(ct, iv.length);
  return { file, key: b64url(raw) };
}

export async function openSeed(file: Uint8Array, keyB64: string): Promise<SeedPayload> {
  const raw = fromB64url(keyB64);
  if (raw.length !== 32) throw new Error('El enlace está incompleto. Cópialo entero.');
  const key = await crypto.subtle.importKey('raw', raw as BufferSource, 'AES-GCM', false, ['decrypt']);
  let zipped: Uint8Array;
  try {
    zipped = new Uint8Array(await crypto.subtle.decrypt({ name: 'AES-GCM', iv: file.slice(0, 12) }, key, file.slice(12)));
  } catch {
    throw new Error('El enlace no corresponde a estos datos. Pide el enlace más reciente.');
  }
  const json = new TextDecoder().decode(await streamBytes(zipped, new DecompressionStream('gzip')));
  return JSON.parse(json) as SeedPayload;
}

/** Lee la clave de un enlace #activar=CLAVE */
export function activationKeyFromHash(hash: string) {
  const m = /^#activar=([A-Za-z0-9_-]{40,})$/.exec(hash);
  return m?.[1];
}
