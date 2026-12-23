// Web Push (RFC 8291 + VAPID RFC 8292) só com WebCrypto.
const enc = new TextEncoder();
export const b64 = b => btoa(String.fromCharCode(...new Uint8Array(b))).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '');
export const unb64 = s => Uint8Array.from(atob(s.replace(/-/g, '+').replace(/_/g, '/')), c => c.charCodeAt(0));
const junta = (...p) => { const o = new Uint8Array(p.reduce((n, x) => n + x.length, 0)); let i = 0; for (const x of p) { o.set(x, i); i += x.length; } return o; };

export async function criaChaves() {
  const k = await crypto.subtle.generateKey({ name: 'ECDSA', namedCurve: 'P-256' }, true, ['sign', 'verify']);
  return { pub: b64(await crypto.subtle.exportKey('raw', k.publicKey)), priv: await crypto.subtle.exportKey('jwk', k.privateKey) };
}
async function hkdf(salt, ikm, info, n) {
  const k = await crypto.subtle.importKey('raw', ikm, 'HKDF', false, ['deriveBits']);
  return new Uint8Array(await crypto.subtle.deriveBits({ name: 'HKDF', hash: 'SHA-256', salt, info }, k, n * 8));
}
export async function cifra(sub, texto) {
  const ua = unb64(sub.keys.p256dh), auth = unb64(sub.keys.auth);
  const par = await crypto.subtle.generateKey({ name: 'ECDH', namedCurve: 'P-256' }, true, ['deriveBits']);
  const as = new Uint8Array(await crypto.subtle.exportKey('raw', par.publicKey));
  const uaKey = await crypto.subtle.importKey('raw', ua, { name: 'ECDH', namedCurve: 'P-256' }, false, []);
  const seg = new Uint8Array(await crypto.subtle.deriveBits({ name: 'ECDH', public: uaKey }, par.privateKey, 256));
  const ikm = await hkdf(auth, seg, junta(enc.encode('WebPush: info\0'), ua, as), 32);
  const salt = crypto.getRandomValues(new Uint8Array(16));
  const cek = await hkdf(salt, ikm, enc.encode('Content-Encoding: aes128gcm\0'), 16);
  const iv = await hkdf(salt, ikm, enc.encode('Content-Encoding: nonce\0'), 12);
  const k = await crypto.subtle.importKey('raw', cek, 'AES-GCM', false, ['encrypt']);
  const c = new Uint8Array(await crypto.subtle.encrypt({ name: 'AES-GCM', iv }, k, junta(enc.encode(texto), new Uint8Array([2]))));
  return junta(salt, new Uint8Array([0, 0, 16, 0, 65]), as, c);
}
export async function vapid(endpoint, ch, contato) {
  const p = o => b64(enc.encode(JSON.stringify(o)));
  const corpo = p({ typ: 'JWT', alg: 'ES256' }) + '.' + p({ aud: new URL(endpoint).origin, exp: Math.floor(Date.now() / 1000) + 43200, sub: contato });
  const k = await crypto.subtle.importKey('jwk', ch.priv, { name: 'ECDSA', namedCurve: 'P-256' }, false, ['sign']);
  const a = await crypto.subtle.sign({ name: 'ECDSA', hash: 'SHA-256' }, k, enc.encode(corpo));
  return `vapid t=${corpo}.${b64(a)}, k=${ch.pub}`;
}
// Só servidores de notificação conhecidos (Apple, Google, Firefox, Windows).
export function subValida(s) {
  try {
    const u = new URL(s.endpoint);
    return u.protocol === 'https:' && !u.port && s.endpoint.length < 1500
      && /(^|\.)(push\.apple\.com|fcm\.googleapis\.com|push\.services\.mozilla\.com|notify\.windows\.com)$/.test(u.hostname)
      && unb64(s.keys.p256dh).length === 65 && unb64(s.keys.auth).length === 16;
  } catch { return false; }
}
export async function envia(sub, dados, ch, contato) {
  const r = await fetch(sub.endpoint, {
    method: 'POST',
    headers: { Authorization: await vapid(sub.endpoint, ch, contato), 'Content-Encoding': 'aes128gcm', 'Content-Type': 'application/octet-stream', TTL: '86400', Urgency: 'high' },
    body: await cifra(sub, JSON.stringify(dados)),
  });
  await r.body?.cancel();
  return r.status;
}
