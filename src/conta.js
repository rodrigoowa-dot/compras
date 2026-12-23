import { DurableObject } from 'cloudflare:workers';
import { b64, unb64 } from './push.js';

// Uma conta por e-mail. A senha nunca é guardada, só o resultado embaralhado dela.
const enc = new TextEncoder(), DIA = 864e5, VALE = 400 * DIA;
export const json = (o, status = 200) => Response.json(o, { status, headers: { 'Cache-Control': 'no-store' } });
export const nome = v => String(v ?? '').replace(/\s+/g, ' ').trim().slice(0, 30) || 'Alguém';
export function codigo(n) {
  const a = 'abcdefghijklmnopqrstuvwxyz234567';
  return [...crypto.getRandomValues(new Uint8Array(n))].map(b => a[b & 31]).join('');
}
const hex = b => [...new Uint8Array(b)].map(x => x.toString(16).padStart(2, '0')).join('');
const sha = async t => hex(await crypto.subtle.digest('SHA-256', enc.encode(t)));
export const limpaEmail = v => { const e = String(v ?? '').trim().toLowerCase(); return e.length < 120 && /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(e) ? e : null; };
export const idDoEmail = async e => (await sha('conta:' + e)).slice(0, 32);
export const TOKEN = /^([0-9a-f]{32})\.[a-z2-7]{40}$/;
const soCodigo = c => String(c ?? '').toLowerCase().replace(/[^a-z2-7]/g, '');

async function embaralha(senha, sal = b64(crypto.getRandomValues(new Uint8Array(16)))) {
  const k = await crypto.subtle.importKey('raw', enc.encode(senha.normalize('NFKC')), 'PBKDF2', false, ['deriveBits']);
  return { sal, h: b64(await crypto.subtle.deriveBits({ name: 'PBKDF2', hash: 'SHA-256', salt: unb64(sal), iterations: 100000 }, k, 256)) };
}
const iguais = (a, b) => { const x = enc.encode(a), y = enc.encode(b); return x.length === y.length && crypto.subtle.timingSafeEqual(x, y); };
const senhaBoa = s => typeof s === 'string' && s.length >= 8 && s.length <= 200;

export class Conta extends DurableObject {
  async sessao(tok) {
    const s = await this.ctx.storage.get('t:' + await sha(tok)); if (!s || s < Date.now()) return null;
    const c = await this.ctx.storage.get('conta'); return c ? { id: c.id, nome: c.nome } : null;
  }
  async novaSessao() {
    const { storage } = this.ctx, c = await storage.get('conta'), tok = c.id + '.' + codigo(40);
    const l = [...await storage.list({ prefix: 't:' })].sort((a, b) => a[1] - b[1]);
    for (const [k, v] of l.slice(0, Math.max(0, l.length - 19))) await storage.delete(k);
    for (const [k, v] of l) if (v < Date.now()) await storage.delete(k);
    await storage.put('t:' + await sha(tok), Date.now() + VALE);
    return tok;
  }
  async derruba() { await this.ctx.storage.delete([...(await this.ctx.storage.list({ prefix: 't:' })).keys()]); }
  async addLista(l) {
    const c = await this.ctx.storage.get('conta'); if (!c) return;
    c.listas = [l, ...c.listas.filter(x => x.cod !== l.cod)].slice(0, 30); await this.ctx.storage.put('conta', c);
  }
  async tiraLista(cod) {
    const c = await this.ctx.storage.get('conta'); if (!c) return;
    c.listas = c.listas.filter(x => x.cod !== cod); await this.ctx.storage.put('conta', c);
  }
  // Conta a tentativa antes de conferir, para não dar para testar várias senhas ao mesmo tempo.
  async tenta(texto, campo) {
    const { storage } = this.ctx, g = await storage.get(['conta', 'erros']), c = g.get('conta');
    let e = g.get('erros') || { n: 0, ate: 0 };
    if (e.ate < Date.now()) e = { n: 0, ate: Date.now() + 10 * 60000 };
    if (e.n >= 10) return 429;
    e.n++; await storage.put('erros', e);
    const ref = c?.[campo] || { sal: 'AAAAAAAAAAAAAAAAAAAAAA', h: '' };
    const ok = iguais((await embaralha(texto, ref.sal)).h, ref.h) && !!c;
    if (ok) await storage.delete('erros');
    return ok ? 200 : 401;
  }
  async fetch(req) {
    const { storage } = this.ctx, acao = new URL(req.url).pathname.split('/')[3];
    const tok = (req.headers.get('Authorization') || '').slice(7), eu = TOKEN.test(tok) ? await this.sessao(tok) : null;
    if (acao === 'eu' && req.method === 'GET') {
      if (!eu) return json({ erro: 'sessao' }, 401);
      const c = await storage.get('conta'); return json({ email: c.email, nome: c.nome, listas: c.listas });
    }
    if (req.method !== 'POST') return json({ erro: 'acao' }, 404);
    let b; try { b = await req.json(); } catch { return json({ erro: 'json' }, 400); }
    const resp = async extra => { const c = await storage.get('conta'); return json({ token: await this.novaSessao(), email: c.email, nome: c.nome, listas: c.listas, ...extra }); };

    if (acao === 'criar') {
      const email = limpaEmail(b.email); if (!email || !String(b.nome ?? '').trim()) return json({ erro: 'dados' }, 400);
      if (!senhaBoa(b.senha)) return json({ erro: 'curta' }, 400);
      if (await storage.get('conta')) return json({ erro: 'existe' }, 409);
      const rec = codigo(16), senha = await embaralha(b.senha), rh = await embaralha(rec), id = await idDoEmail(email);
      if (await storage.get('conta')) return json({ erro: 'existe' }, 409);
      await storage.put('conta', { id, email, nome: nome(b.nome), senha, rec: rh, listas: [], em: Date.now() });
      return resp({ recuperacao: rec });
    }
    if (acao === 'entrar') {
      const r = await this.tenta(String(b.senha ?? '').slice(0, 200), 'senha');
      return r === 200 ? resp() : json({ erro: r === 429 ? 'muitas' : 'senha' }, r);
    }
    if (acao === 'recuperar') {
      if (!senhaBoa(b.senha)) return json({ erro: 'curta' }, 400);
      const r = await this.tenta(soCodigo(b.codigo).slice(0, 40), 'rec');
      if (r !== 200) return json({ erro: r === 429 ? 'muitas' : 'codigo' }, r);
      const rec = codigo(16), senha = await embaralha(b.senha), rh = await embaralha(rec), c = await storage.get('conta');
      c.senha = senha; c.rec = rh; await storage.put('conta', c); await this.derruba();
      return resp({ recuperacao: rec });
    }
    if (!eu) return json({ erro: 'sessao' }, 401);
    if (acao === 'sair') { await storage.delete('t:' + await sha(tok)); return json({ ok: true }); }
    if (acao === 'nome') { const c = await storage.get('conta'); c.nome = nome(b.nome); await storage.put('conta', c); return json({ nome: c.nome }); }
    if (acao === 'senha') {
      if (!senhaBoa(b.senha)) return json({ erro: 'curta' }, 400);
      const r = await this.tenta(String(b.atual ?? '').slice(0, 200), 'senha');
      if (r !== 200) return json({ erro: r === 429 ? 'muitas' : 'senha' }, r);
      const senha = await embaralha(b.senha), c = await storage.get('conta'); c.senha = senha;
      await storage.put('conta', c); await this.derruba(); return resp();
    }
    if (acao === 'apagar') {
      const r = await this.tenta(String(b.atual ?? '').slice(0, 200), 'senha');
      if (r !== 200) return json({ erro: r === 429 ? 'muitas' : 'senha' }, r);
      const c = await storage.get('conta');
      for (const l of c.listas) await this.env.LISTA.get(this.env.LISTA.idFromName(l.cod)).saiu(c.id);
      await storage.deleteAll(); return json({ ok: true });
    }
    return json({ erro: 'acao' }, 404);
  }
}
