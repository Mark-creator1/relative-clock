import { parseDocument, type SyncDocument } from './protocol';
const encoder = new TextEncoder();
export const encode = (bytes: Uint8Array) => btoa(String.fromCharCode(...bytes)).replaceAll('+', '-').replaceAll('/', '_').replaceAll('=', '');
export const decode = (text: string) => Uint8Array.from(atob(text.replaceAll('-', '+').replaceAll('_', '/')), c => c.charCodeAt(0));
export function normalizeCode(text: string): string {
  const code = text.trim().replace(/^.*#sync=/, '');
  if (!/^[A-Za-z0-9_-]{43}$/.test(code) || decode(code).length !== 32) throw new Error('请输入完整的私密同步码，或粘贴同步邀请链接。');
  return encode(decode(code));
}
export async function deriveKeys(code: string) {
  const master = await crypto.subtle.importKey('raw', decode(normalizeCode(code)), 'HKDF', false, ['deriveBits', 'deriveKey']);
  const params = (purpose: string) => ({ name: 'HKDF', hash: 'SHA-256', salt: encoder.encode('relative-clock-sync-v1'), info: encoder.encode(purpose) });
  const token = encode(new Uint8Array(await crypto.subtle.deriveBits(params('authentication'), master, 256)));
  const key = await crypto.subtle.deriveKey(params('encryption'), master, { name: 'AES-GCM', length: 256 }, false, ['encrypt', 'decrypt']);
  return { token, key };
}
export interface Envelope { version: 1; iv: string; ciphertext: string }
const aad = encoder.encode('relative-clock-shared-document-v1');
export async function encrypt(doc: SyncDocument, key: CryptoKey): Promise<Envelope> {
  const iv = crypto.getRandomValues(new Uint8Array(12));
  const encrypted = new Uint8Array(await crypto.subtle.encrypt({ name: 'AES-GCM', iv, additionalData: aad }, key, encoder.encode(JSON.stringify(doc))));
  // Chunk conversion avoids overflowing the JS argument stack for large schedules.
  let binary = ''; for (let i = 0; i < encrypted.length; i += 8192) binary += String.fromCharCode(...encrypted.subarray(i, i + 8192));
  const ciphertext = btoa(binary).replaceAll('+', '-').replaceAll('/', '_').replaceAll('=', '');
  if (ciphertext.length > 500_000) throw new Error('共享内容超过同步大小限制，请先导出备份并精简旧模板。当前数据仍保留在本机。');
  return { version: 1, iv: encode(iv), ciphertext };
}
export async function decrypt(envelope: Envelope, key: CryptoKey): Promise<SyncDocument> {
  try {
    if (envelope.version !== 1 || decode(envelope.iv).length !== 12 || envelope.ciphertext.length > 500_000) throw new Error();
    const plaintext = await crypto.subtle.decrypt({ name: 'AES-GCM', iv: decode(envelope.iv), additionalData: aad }, key, decode(envelope.ciphertext));
    return parseDocument(JSON.parse(new TextDecoder().decode(plaintext)));
  } catch { throw new Error('无法解密同步数据，请检查同步码并更新应用。本机数据未被覆盖。'); }
}
