import { DurableObject } from 'cloudflare:workers';
import { aplica, novoEstado } from '../public/regras.js';
import { criaChaves, envia, subValida } from './push.js';

const COD = /^[a-z0-9]{26}$/, DEV = /^[a-z0-9-]{8,40}$/;
const ESPERA = 6000, MAXIMO = 25000; // junta itens seguidos num aviso só
const json = (o, status = 200) => Response.json(o, { status, headers: { 'Cache-Control': 'no-store' } });
const mesAtual = () => new Intl.DateTimeFormat('en-CA', { timeZone: 'America/Sao_Paulo', year: 'numeric', month: '2-digit' }).format(new Date()).slice(0, 7);
const nome = v => String(v ?? '').replace(/\s+/g, ' ').trim().slice(0, 30) || 'Alguém';
function codigo() {
  const a = 'abcdefghijklmnopqrstuvwxyz234567';
  return [...crypto.getRandomValues(new Uint8Array(26))].map(b => a[b & 31]).join('');
}

export default {
  async fetch(req, env) {
    const u = new URL(req.url), p = u.pathname.split('/').filter(Boolean);
    if (p[0] === 'api') {
      if (+(req.headers.get('Content-Length') || 0) > 200000) return json({ erro: 'grande' }, 413);
      if (p[1] === 'nova' && req.method === 'POST') {
        const c = codigo();
        await env.LISTA.get(env.LISTA.idFromName(c)).criar(c, u.origin);
        return json({ codigo: c });
      }
      if (!COD.test(p[1] || '')) return json({ erro: 'lista' }, 404);
      return env.LISTA.get(env.LISTA.idFromName(p[1])).fetch(req);
    }
    if (p[0] === 'l') {
      if (!COD.test(p[1] || '')) return Response.redirect(u.origin + '/', 302);
      if (p[2] === 'app.webmanifest') {
        const m = await (await env.ASSETS.fetch(new URL('/app.webmanifest', u))).json();
        m.start_url = m.id = '/l/' + p[1];
        return new Response(JSON.stringify(m), { headers: { 'Content-Type': 'application/manifest+json' } });
      }
      const r = await env.ASSETS.fetch(new URL('/', u));
      const h = new Headers(r.headers);
      h.set('Cache-Control', 'no-cache'); h.set('Referrer-Policy', 'no-referrer'); h.set('X-Robots-Tag', 'noindex');
      return new HTMLRewriter()
        .on('link[rel=manifest]', { element(e) { e.setAttribute('href', `/l/${p[1]}/app.webmanifest`); } })
        .on('meta[property="og:image"]', { element(e) { e.setAttribute('content', u.origin + '/icone-512.png'); } })
        .transform(new Response(r.body, { status: 200, headers: h }));
    }
    return env.ASSETS.fetch(req);
  },
};

export class Lista extends DurableObject {
  async criar(cod, origem) {
    if (await this.ctx.storage.get('estado')) return;
    await this.ctx.storage.put({ estado: novoEstado(mesAtual()), chaves: await criaChaves(), cod, origem });
  }
  async fetch(req) {
    const st = await this.ctx.storage.get('estado');
    if (!st) return json({ erro: 'lista' }, 404);
    const acao = new URL(req.url).pathname.split('/')[3];
    if (acao === 'ws') {
      if (req.headers.get('Upgrade') !== 'websocket') return json({ erro: 'ws' }, 426);
      const [a, b] = Object.values(new WebSocketPair());
      this.ctx.acceptWebSocket(b);
      b.send(JSON.stringify({ estado: st }));
      return new Response(null, { status: 101, webSocket: a });
    }
    if (req.method === 'GET') return json({ estado: st, chave: (await this.ctx.storage.get('chaves')).pub });
    let c; try { c = await req.json(); } catch { return json({ erro: 'json' }, 400); }
    if (!DEV.test(c?.dev || '')) return json({ erro: 'dev' }, 400);
    const quem = nome(c.quem);
    if (acao === 'op') return json({ estado: await this.ops(Array.isArray(c.ops) ? c.ops.slice(0, 300) : [], c.dev, quem) });
    if (acao === 'avisos') {
      if (!c.sub) { await this.ctx.storage.delete('s:' + c.dev); return json({ ok: true }); }
      if (!subValida(c.sub)) return json({ erro: 'sub' }, 400);
      const todos = await this.ctx.storage.list({ prefix: 's:' });
      for (const [k, v] of todos) if (v.sub.endpoint === c.sub.endpoint && k !== 's:' + c.dev) await this.ctx.storage.delete(k);
      if (todos.size >= 15 && !todos.has('s:' + c.dev)) return json({ erro: 'cheio' }, 409);
      const { endpoint, keys } = c.sub;
      await this.ctx.storage.put('s:' + c.dev, { quem, sub: { endpoint, keys: { p256dh: keys.p256dh, auth: keys.auth } } });
      return json({ ok: true });
    }
    if (acao === 'teste') {
      const s = await this.ctx.storage.get('s:' + c.dev);
      return json({ ok: !!s && await this.manda('s:' + c.dev, s, { t: 'Avisos ligados', b: 'É assim que você vai saber das compras.', tag: 'teste' }) });
    }
    return json({ erro: 'acao' }, 404);
  }

  async ops(ops, dev, quem) {
    // lê de novo aqui: sem espera no meio até gravar, dois celulares não se atropelam
    const { ctx } = this, g = await ctx.storage.get(['estado', 'fila']);
    const st = g.get('estado'); let fila = g.get('fila') || [], mudou = false; const evs = [];
    for (const op of ops) {
      const antes = st.itens.find(x => x.id === op?.id);
      const ev = aplica(st, op, quem, Date.now(), mesAtual());
      if (!ev) continue;
      mudou = true;
      const it = st.itens.find(x => x.id === ev.id) || antes;
      evs.push({ tipo: ev.tipo, nome: it?.nome || '' });
      if (ev.tipo === 'voltar') fila = fila.filter(f => !(f.id === ev.id && f.tipo === 'comprar'));
      else if (ev.tipo === 'apagar') fila = fila.filter(f => f.id !== ev.id);
      else if (ev.tipo === 'editar') fila.forEach(f => { if (f.id === ev.id) { f.nome = it.nome; f.qtd = it.qtd; } });
      else fila.push({ tipo: ev.tipo, id: ev.id, dev, quem, nome: it?.nome || '', qtd: it?.qtd || '', em: Date.now() });
    }
    if (!mudou) return st;
    st.rev++;
    await ctx.storage.put({ estado: st, fila });
    if (fila.length) await ctx.storage.setAlarm(Math.max(Date.now(), Math.min(Date.now() + ESPERA, fila[0].em + MAXIMO)));
    const m = JSON.stringify({ estado: st, dev, quem, evs });
    for (const w of ctx.getWebSockets()) try { w.send(m); } catch { }
    return st;
  }

  async alarm() {
    const { storage } = this.ctx, fila = await storage.get('fila') || [], st = await storage.get('estado');
    await storage.delete('fila');
    const grupos = new Map();
    for (const f of fila) { const k = f.dev + f.tipo; grupos.has(k) ? grupos.get(k).push(f) : grupos.set(k, [f]); }
    const faltam = st.itens.filter(x => !x.ok).length;
    const subs = await storage.list({ prefix: 's:' }), envios = [];
    for (const g of grupos.values()) {
      const a = aviso(g, faltam);
      for (const [k, s] of subs) if (k !== 's:' + g[0].dev) envios.push(this.manda(k, s, a));
    }
    await Promise.all(envios);
  }
  async manda(k, s, a) {
    const g = await this.ctx.storage.get(['chaves', 'cod', 'origem']);
    for (let i = 0; i < 2; i++) {
      try {
        const r = await envia(s.sub, { ...a, u: '/l/' + g.get('cod') }, g.get('chaves'), g.get('origem'));
        if (r === 404 || r === 410) { await this.ctx.storage.delete(k); return false; }
        if (r < 300) return true;
        console.log('aviso recusado', r);
        if (r < 500 && r !== 429) return false;
      } catch (e) { console.log('aviso falhou', e.message); }
      await new Promise(f => setTimeout(f, 1500));
    }
    return false;
  }
  webSocketMessage(w, m) { if (m === 'oi') w.send('oi'); }
  webSocketClose(w) { try { w.close(); } catch { } }
}

export function aviso(g, faltam) {
  const { quem, tipo } = g[0], n = g.length;
  if (tipo === 'fechar') return { t: `${quem} fechou o mês`, b: 'A lista nova já está aberta.', tag: 'fechar' };
  const nomes = g.slice(0, 6).map(f => f.nome + (f.qtd ? ` (${f.qtd})` : '')).join(', ') + (n > 6 ? ` e mais ${n - 6}` : '');
  if (tipo === 'add') return { t: n === 1 ? `${quem} adicionou um item` : `${quem} adicionou ${n} itens`, b: nomes, tag: 'add-' + g[0].id };
  const resto = faltam === 0 ? 'Lista completa!' : faltam === 1 ? 'Falta 1 item.' : `Faltam ${faltam} itens.`;
  return { t: n === 1 ? `${quem} comprou um item` : `${quem} comprou ${n} itens`, b: `${nomes}. ${resto}`, tag: 'comprar-' + g[0].id };
}
