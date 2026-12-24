import { DurableObject } from 'cloudflare:workers';
import { aplica, novoEstado } from '../public/regras.js';
import { codigo, idDoEmail, json, limpaEmail, nome, TOKEN } from './conta.js';
import { criaChaves, envia, subValida } from './push.js';

const COD = /^[a-z0-9]{26}$/, DEV = /^[a-z0-9-]{8,40}$/;
const ESPERA = 6000, MAXIMO = 25000; // junta itens seguidos num aviso só
const mesAtual = () => new Intl.DateTimeFormat('en-CA', { timeZone: 'America/Sao_Paulo', year: 'numeric', month: '2-digit' }).format(new Date()).slice(0, 7);
export { Conta } from './conta.js';
const CONV = /^[a-z2-7]{20}$/;

export default {
  async fetch(req, env) {
    const u = new URL(req.url), p = u.pathname.split('/').filter(Boolean);
    if (p[0] === 'api') {
      if (+(req.headers.get('Content-Length') || 0) > 200000) return json({ erro: 'grande' }, 413);
      if (p[1] === 'nova' && req.method === 'POST') {
        const c = codigo(26);
        await env.LISTA.get(env.LISTA.idFromName(c)).criar(c, u.origin);
        return json({ codigo: c });
      }
      if (p[1] === 'conta') {
        // a conta é achada pela sessão ou, para entrar e criar, pelo e-mail
        let id = (req.headers.get('Authorization') || '').slice(7).match(TOKEN)?.[1];
        if (['criar', 'entrar', 'recuperar'].includes(p[2])) {
          let b; try { b = await req.clone().json(); } catch { return json({ erro: 'json' }, 400); }
          const e = limpaEmail(b?.email); if (!e) return json({ erro: 'dados' }, 400);
          id = await idDoEmail(e);
        }
        return id ? env.CONTA.get(env.CONTA.idFromName(id)).fetch(req) : json({ erro: 'sessao' }, 401);
      }
      if (!COD.test(p[1] || '')) return json({ erro: 'lista' }, 404);
      return env.LISTA.get(env.LISTA.idFromName(p[1])).fetch(req);
    }
    if (p[0] === 'l') {
      if (!COD.test(p[1] || '')) return Response.redirect(u.origin + '/', 302);
      // o convite vai junto, para não se perder ao pôr na Tela de Início
      const cv = u.searchParams.get('c'), conv = CONV.test(cv || '') ? '?c=' + cv : '';
      if (p[2] === 'app.webmanifest') {
        const m = await (await env.ASSETS.fetch(new URL('/app.webmanifest', u))).json();
        m.id = '/l/' + p[1]; m.start_url = m.id + conv;
        return new Response(JSON.stringify(m), { headers: { 'Content-Type': 'application/manifest+json' } });
      }
      const r = await env.ASSETS.fetch(new URL('/', u));
      const h = new Headers(r.headers);
      h.set('Cache-Control', 'no-cache'); h.set('Referrer-Policy', 'no-referrer'); h.set('X-Robots-Tag', 'noindex');
      return new HTMLRewriter()
        .on('link[rel=manifest]', { element(e) { e.setAttribute('href', `/l/${p[1]}/app.webmanifest${conv}`); } })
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
  async quemE(req) {
    const t = (req.headers.get('Authorization') || '').slice(7) || (req.headers.get('Sec-WebSocket-Protocol') || '').split(',').map(x => x.trim()).find(x => TOKEN.test(x)) || '';
    const id = t.match(TOKEN)?.[1];
    return id ? this.env.CONTA.get(this.env.CONTA.idFromName(id)).sessao(t) : null;
  }
  async fetch(req) {
    const { storage } = this.ctx, eu = await this.quemE(req); // antes de ler: chamada externa
    const acao = new URL(req.url).pathname.split('/')[3];
    let c = {};
    if (req.method === 'POST') { try { c = await req.json(); } catch { return json({ erro: 'json' }, 400); } if (!DEV.test(c?.dev || '')) return json({ erro: 'dev' }, 400); }
    const g = await storage.get(['estado', 'acesso', 'cod', 'chaves']), st = g.get('estado');
    if (!st) return json({ erro: 'lista' }, 404);
    const ac = g.get('acesso') || { dono: null, trancada: false, convite: codigo(20), membros: [] };
    const membro = eu && ac.membros.find(m => m.id === eu.id);

    if (acao === 'juntar') {
      if (!eu) return json({ erro: 'conta' }, 401);
      if (!membro) {
        if (ac.trancada && c.convite !== ac.convite) return json({ erro: 'convite' }, 403);
        if (ac.membros.length >= 12) return json({ erro: 'cheio' }, 409);
        ac.membros.push(eu); ac.dono ||= eu.id; await storage.put('acesso', ac);
      }
      await this.conta(eu.id).addLista({ cod: g.get('cod'), rotulo: 'Lista de ' + ac.membros.find(m => m.id === ac.dono).nome });
      return json({ ok: true });
    }
    if (ac.trancada && !membro) return eu ? json({ erro: 'convite' }, 403) : json({ erro: 'conta' }, 401);
    if (membro && membro.nome !== eu.nome) { membro.nome = eu.nome; await storage.put('acesso', ac); }

    if (acao === 'ws') {
      if (req.headers.get('Upgrade') !== 'websocket') return json({ erro: 'ws' }, 426);
      const [a, b] = Object.values(new WebSocketPair());
      this.ctx.acceptWebSocket(b);
      b.send(JSON.stringify({ estado: st }));
      return new Response(null, { status: 101, webSocket: a, headers: req.headers.get('Sec-WebSocket-Protocol') ? { 'Sec-WebSocket-Protocol': 'compras' } : {} });
    }
    const vista = () => ({ trancada: ac.trancada, dono: ac.dono, eu: eu?.id || null, membro: !!membro, convite: membro && ac.trancada ? ac.convite : null, membros: membro ? ac.membros : [] });
    if (req.method === 'GET') return json({ estado: st, chave: g.get('chaves').pub, acesso: vista() });
    const quem = eu ? eu.nome : nome(c.quem);
    if (acao === 'trancar') {
      if (!eu || ac.dono !== eu.id) return json({ erro: 'dono' }, 403);
      ac.trancada = !!c.sim; ac.convite = codigo(20); await storage.put('acesso', ac);
      if (ac.trancada) await this.soMembros(ac);
      return json({ acesso: vista() });
    }
    if (acao === 'tirar') {
      if (!eu || (ac.dono !== eu.id && c.id !== eu.id) || !ac.membros.some(m => m.id === c.id)) return json({ erro: 'dono' }, 403);
      if (c.id === ac.dono) return json({ erro: 'dono' }, 403);
      ac.membros = ac.membros.filter(m => m.id !== c.id); ac.convite = codigo(20); await storage.put('acesso', ac);
      if (ac.trancada) await this.soMembros(ac);
      await this.conta(c.id).tiraLista(g.get('cod'));
      return json({ acesso: vista() });
    }
    if (acao === 'op') return json({ estado: await this.ops(Array.isArray(c.ops) ? c.ops.slice(0, 300) : [], c.dev, quem) });
    if (acao === 'avisos') {
      if (!c.sub) { await this.ctx.storage.delete('s:' + c.dev); return json({ ok: true }); }
      if (!subValida(c.sub)) return json({ erro: 'sub' }, 400);
      const todos = await this.ctx.storage.list({ prefix: 's:' });
      for (const [k, v] of todos) if (v.sub.endpoint === c.sub.endpoint && k !== 's:' + c.dev) await this.ctx.storage.delete(k);
      if (todos.size >= 15 && !todos.has('s:' + c.dev)) return json({ erro: 'cheio' }, 409);
      const { endpoint, keys } = c.sub;
      await this.ctx.storage.put('s:' + c.dev, { quem, conta: eu?.id || null, sub: { endpoint, keys: { p256dh: keys.p256dh, auth: keys.auth } } });
      return json({ ok: true });
    }
    if (acao === 'teste') {
      const s = await this.ctx.storage.get('s:' + c.dev);
      return json({ ok: !!s && await this.manda('s:' + c.dev, s, { t: 'Avisos ligados', b: 'É assim que você vai saber das compras.', tag: 'teste' }) });
    }
    return json({ erro: 'acao' }, 404);
  }

  conta(id) { return this.env.CONTA.get(this.env.CONTA.idFromName(id)); }
  // Lista trancada: derruba quem está de fora, inclusive os avisos no celular.
  async soMembros(ac) {
    for (const [k, v] of await this.ctx.storage.list({ prefix: 's:' })) if (!ac.membros.some(m => m.id === v.conta)) await this.ctx.storage.delete(k);
    for (const w of this.ctx.getWebSockets()) try { w.close(4001, 'acesso'); } catch { }
  }
  // Conta apagada.
  async saiu(id) {
    const ac = await this.ctx.storage.get('acesso'); if (!ac?.membros.some(m => m.id === id)) return;
    ac.membros = ac.membros.filter(m => m.id !== id);
    if (!ac.membros.length && ac.trancada) { for (const w of this.ctx.getWebSockets()) w.close(4001, 'acesso'); await this.ctx.storage.deleteAlarm(); await this.ctx.storage.deleteAll(); return; }
    if (ac.dono === id) ac.dono = ac.membros[0]?.id || null;
    ac.convite = codigo(20); await this.ctx.storage.put('acesso', ac);
    if (ac.trancada) await this.soMembros(ac);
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
      const plano = ev.tipo !== 'fechar' && !!it?.plano;
      evs.push({ tipo: ev.tipo, nome: it?.nome || '', plano });
      if (ev.tipo === 'mover') fila = fila.filter(f => !(f.id === ev.id && f.tipo === 'mover'));
      if (ev.tipo === 'voltar') fila = fila.filter(f => !(f.id === ev.id && f.tipo === 'comprar'));
      else if (ev.tipo === 'apagar') fila = fila.filter(f => f.id !== ev.id);
      else if (ev.tipo === 'editar') fila.forEach(f => { if (f.id === ev.id) { f.nome = it.nome; f.qtd = it.qtd; } });
      else fila.push({ tipo: ev.tipo, plano, id: ev.id, dev, quem, nome: it?.nome || '', qtd: it?.qtd || '', em: Date.now() });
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
    if (!st) return;
    await storage.delete('fila');
    const grupos = new Map();
    for (const f of fila) { const k = f.dev + f.tipo + !!f.plano; grupos.has(k) ? grupos.get(k).push(f) : grupos.set(k, [f]); }
    const faltam = st.itens.filter(x => !x.ok && !x.plano).length;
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
        const r = await envia(s.sub, { ...a, u: '/l/' + g.get('cod') + (a.plano ? '#planejados' : '') }, g.get('chaves'), g.get('origem'));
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
  if (tipo === 'mover') return g[0].plano ? { t: `${quem} deixou para depois`, b: `${nomes} foi para os planejados.`, tag: 'mover-' + g[0].id, plano: true }
    : { t: `${quem} quer comprar este mês`, b: `${nomes} saiu dos planejados.`, tag: 'mover-' + g[0].id };
  if (g[0].plano) return { t: tipo === 'add' ? (n === 1 ? `${quem} planejou uma compra` : `${quem} planejou ${n} compras`) : `${quem} comprou o que vocês planejavam`, b: nomes, tag: 'plano-' + g[0].id, plano: true };
  if (tipo === 'add') return { t: n === 1 ? `${quem} adicionou um item` : `${quem} adicionou ${n} itens`, b: nomes, tag: 'add-' + g[0].id };
  const resto = faltam === 0 ? 'Lista completa!' : faltam === 1 ? 'Falta 1 item.' : `Faltam ${faltam} itens.`;
  return { t: n === 1 ? `${quem} comprou um item` : `${quem} comprou ${n} itens`, b: `${nomes}. ${resto}`, tag: 'comprar-' + g[0].id };
}
