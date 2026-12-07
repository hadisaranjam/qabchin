// Optional encrypted keeping of the GitHub key on a personal device (AES-GCM, key from PBKDF2-SHA-256, 310k rounds).
// Only the cipher text is stored; the password is never stored anywhere.
import { bytesToBase64, fromBase64 } from './sync.mjs';
async function vaultKey(password, salt) {
  const material = await crypto.subtle.importKey('raw', new TextEncoder().encode(password), 'PBKDF2', false, ['deriveKey']);
  return crypto.subtle.deriveKey({ name: 'PBKDF2', salt, iterations: 310000, hash: 'SHA-256' }, material, { name: 'AES-GCM', length: 256 }, false, ['encrypt', 'decrypt']);
}
export async function lockCredential(credential, password) {
  if (typeof password !== 'string' || password.length < 8) throw new Error('رمز نگه‌داری کلید دست‌کم ۸ حرف باشد.');
  const salt = crypto.getRandomValues(new Uint8Array(16)), iv = crypto.getRandomValues(new Uint8Array(12));
  const key = await vaultKey(password, salt);
  const cipher = await crypto.subtle.encrypt({ name: 'AES-GCM', iv }, key, new TextEncoder().encode(JSON.stringify(credential)));
  return { version: 1, salt: bytesToBase64(salt), iv: bytesToBase64(iv), cipher: bytesToBase64(new Uint8Array(cipher)) };
}
export async function unlockCredential(vault, password) {
  try {
    if (vault?.version !== 1) throw new Error('version');
    const key = await vaultKey(password, fromBase64(vault.salt));
    const bytes = await crypto.subtle.decrypt({ name: 'AES-GCM', iv: fromBase64(vault.iv) }, key, fromBase64(vault.cipher));
    return JSON.parse(new TextDecoder().decode(bytes));
  } catch { throw new Error('رمز درست نیست یا کلید ذخیره‌شده آسیب دیده است.'); }
}
