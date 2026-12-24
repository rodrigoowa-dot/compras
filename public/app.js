import { aplica, CATS, novoEstado } from '/regras.js';

const VERSAO = 11; // igual a versao.json e ao número em sw.js
const $ = i => document.getElementById(i);
const le = (k, p) => { try { return JSON.parse(localStorage.getItem(k)) ?? p; } catch { return p; } };
const poe = (k, v) => { try { localStorage.setItem(k, JSON.stringify(v)); } catch { } };
const novoId = () => [...crypto.getRandomValues(new Uint8Array(10))].map(b => b.toString(16).padStart(2, '0')).join('');
const el = (t, props = {}, ...f) => { const e = Object.assign(document.createElement(t), props); e.append(...f); return e; };
const rs = v => v.toLocaleString('pt-BR', { style: 'currency', currency: 'BRL' });
const mesAgora = () => { const d = new Date(); return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}`; };
const nomeMes = (m, ano) => { const [a, n] = m.split('-').map(Number); return new Date(a, n - 1, 1).toLocaleDateString('pt-BR', { month: 'long' }) + (ano ? ` de ${a}` : ''); };
const soma = l => l.reduce((s, x) => s + (x.preco || 0), 0);
const semAcento = s => s.normalize('NFD').replace(/[\u0300-\u036f]/g, '').toLowerCase().trim();

const cod = location.pathname.match(/^\/l\/([a-z0-9]{26})$/)?.[1];
let dev = le('dev'); if (!dev) poe('dev', dev = novoId());
let conta = le('conta');                       // { token, nome, email }
let quem = conta?.nome || le('nome', '');
let acesso = null, barrado = false, comecou = false;
const conv = new URLSearchParams(location.search).get('c');
if (cod && conv) poe('conv:' + cod, conv);
let base = cod ? le('est:' + cod) : null;      // última versão que veio do servidor
let fila = cod ? le('fila:' + cod, []) : [];   // o que ainda não chegou lá
let st = novoEstado(mesAgora()), chave = null, ligado = false, enviando = false, edit = null, abertos = le('abertos', true);

/* ---------- entender o que foi digitado ---------- */
const UN = 'kg|quilos?|g|gramas?|l|litros?|ml|un|unidades?|cx|caixas?|pct|pacotes?|dz|d[uú]zias?|latas?|garrafas?|fardos?|bandejas?|ma[cç]os?|potes?|sacos?|rolos?|vidros?';
const ANTES = new RegExp(`^(\\d+(?:[.,]\\d+)?)\\s*(?:(${UN})(?=\\s))?\\s*(?:x\\s+)?(?:de\\s+)?(.*\\p{L}.*)$`, 'iu');
const DEPOIS = new RegExp(`^(.*\\p{L}.*?)[\\s:-]+x?\\s*(\\d+(?:[.,]\\d+)?)\\s*(${UN})?$`, 'iu');
function entende(t) {
  t = t.replace(/^[\s\-•*]+/, '').trim();
  let nome = t, q = '', u = '', m;
  if ((m = t.match(DEPOIS))) [, nome, q, u] = m;
  else if ((m = t.match(ANTES))) [, q, u, nome] = m;
  nome = nome.trim();
  return { nome: nome.charAt(0).toUpperCase() + nome.slice(1), qtd: q ? q + (u ? ' ' + u.toLowerCase() : '') : '', cat: setor(nome) };
}
// a primeira que combinar vale; por isso os casos especiais vêm antes
const SETORES = [
  ['Congelados', 'congelad|sorvete|pizza|lasanha|nugget|hamburguer|acai|polpa'],
  ['Limpeza', 'detergente|sabao|amaciante|desinfetante|agua sanitaria|candida|esponja|alcool|multiuso|limpa|saco de lixo|sacos? de lixo|vassoura|rodo|pano|veja|cloro|lustra|inseticida|papel toalha|bombril|palha de aco|guardanapo'],
  ['Higiene', 'sabonete|shampoo|xampu|condicionador|creme dental|pasta de dente|escova|fio dental|papel higienico|desodorante|absorvente|fralda|lenco|algodao|cotonete|barbea|gilete|hidratante|enxaguante'],
  ['Bebidas', 'agua|suco|refrigerante|coca|guarana|cerveja|vinho|cha\\b|energetico|gatorade|vodka|whisky'],
  ['Mercearia', 'cafe|molho|extrato|creme de leite|leite condensado|leite de coco|leite em po|batata palha|milho|ervilha|biscoito|bolacha|geleia|atum|sardinha|tempero|caldo|farinha|azeite|oleo|arroz|feijao|macarrao|acucar|sal\\b|vinagre|maionese|ketchup|mostarda|aveia|granola|achocolatado|nescau|chocolate|fuba|fermento|azeitona|pipoca|salgadinho|polvilho|tapioca|cuscuz|racao|miojo|lentilha|grao de bico'],
  ['Açougue', 'carne|frango|bife|picanha|linguica|costela|peixe|tilapia|salmao|porco|patinho|alcatra|acem|coxao|moida|bacon|file|asa|coxa|sobrecoxa|camarao|figado|calabresa'],
  ['Frios e laticínios', 'leite|queijo|presunto|iogurte|manteiga|margarina|requeijao|mussarela|mortadela|peito de peru|salame|nata|danone|ovos?\\b|salsicha'],
  ['Padaria', 'pao\\b|paes|bolo|bisnaguinha|torrada|rosca|sonho|croissant'],
  ['Hortifruti', 'banana|maca\\b|macas|laranja|limao|limoes|tomate|cebola|alho|batata|cenoura|alface|couve|brocolis|abobrinha|abobora|pepino|pimentao|mamao|melancia|melao|abacaxi|uva|morango|manga|abacate|mandioca|beterraba|chuchu|rucula|cheiro verde|salsinha|coentro|cebolinha|fruta|verdura|legume|pera|kiwi|repolho|espinafre|vagem|quiabo|berinjela|maracuja|gengibre|inhame'],
].map(([c, r]) => [c, new RegExp(`(^|[^a-z])(${r})`)]);
const setor = n => SETORES.find(([, r]) => r.test(semAcento(n)))?.[0] || 'Outros';

/* ---------- guardar e sincronizar ---------- */
function refaz() {
  st = structuredClone(base || novoEstado(mesAgora()));
  for (const o of fila) aplica(st, o, quem, o.em, mesAgora());
  desenha();
}
function chegou(e) {
  if (base && e.rev < base.rev) return;
  base = e; poe('est:' + cod, e); refaz();
}
function faz(...ops) {
  const t = Date.now();
  fila.push(...ops.map(o => ({ ...o, em: t }))); poe('fila:' + cod, fila);
  refaz(); envia();
}
const pede = (a, corpo) => chama(`/api/${cod}/${a}`, corpo && { dev, quem, ...corpo });
const chama = async (url, corpo) => {
  const c = new AbortController(), t = setTimeout(() => c.abort(), 15000);
  try {
    const h = conta ? { Authorization: 'Bearer ' + conta.token } : {};
    const r = await fetch(url, corpo ? { method: 'POST', headers: { ...h, 'Content-Type': 'application/json' }, body: JSON.stringify(corpo), signal: c.signal } : { headers: h, signal: c.signal });
    const j = await r.json(); if (!r.ok) throw Object.assign(new Error(j.erro), { status: r.status });
    return j;
  } finally { clearTimeout(t); }
};
async function envia() {
  if (enviando || barrado || !fila.length) return;
  enviando = true;
  try {
    while (fila.length) {
      const lote = fila.slice(0, 200), r = await pede('op', { ops: lote });
      fila = fila.slice(lote.length); poe('fila:' + cod, fila);
      chegou(r.estado); refaz();
    }
  } catch (e) { if (!barra(e)) setTimeout(envia, 6000); }
  enviando = false; rede();
}
let ws, bate, visto = 0;
function conecta() {
  if (barrado || ws && ws.readyState < 2) return;
  clearInterval(bate);
  const w = ws = new WebSocket(`${location.protocol === 'http:' ? 'ws' : 'wss'}://${location.host}/api/${cod}/ws`, conta ? ['compras', conta.token] : []);
  w.onopen = () => { ligado = true; visto = Date.now(); rede(); envia(); bate = setInterval(() => { if (Date.now() - visto > 60000) w.close(); else w.send('oi'); }, 25000); };
  w.onmessage = m => {
    visto = Date.now(); if (m.data === 'oi') return;
    const d = JSON.parse(m.data); chegou(d.estado);
    if (d.dev && d.dev !== dev) noticia(d);
  };
  w.onclose = () => { if (ws !== w) return; ligado = false; clearInterval(bate); rede(); setTimeout(() => { if (!document.hidden) atualiza().then(conecta); }, 3000); };
}
function noticia({ quem, evs }) {
  for (const [tipo, fez, p] of [['add', 'planejou', 1], ['comprar', 'comprou', 1], ['mover', 'mudou de lista:'], ['add', 'adicionou'], ['comprar', 'comprou'], ['fechar', 'fechou o mês']]) {
    const l = evs.filter(e => e.tipo === tipo && (tipo === 'mover' || !!e.plano === !!p)); if (!l.length) continue;
    diz(tipo === 'fechar' ? `${quem} ${fez}` : `${quem} ${fez} ${l.length > 2 ? l.length + ' itens' : l.map(e => e.nome).join(' e ')}`);
  }
}
const rede = () => { $('rede').textContent = ligado && !fila.length ? 'Nosso Carrinho' : fila.length ? 'Guardado, esperando sinal' : 'Conectando'; };

/* ---------- tela ---------- */
let tAviso;
let aba = location.hash === '#planejados' ? 'planos' : 'mes';
const daAba = () => st.itens.filter(i => !!i.plano === (aba === 'planos'));
function vaiAba(a) { aba = a; desenha(); }
$('a-mes').onclick = () => vaiAba('mes'); $('a-planos').onclick = () => vaiAba('planos');
if ('serviceWorker' in navigator) navigator.serviceWorker.onmessage = e => { if (e.data?.aba && comecou) vaiAba(e.data.aba); };
function diz(t, rot, f) {
  const [s, b] = $('aviso').children; s.textContent = t; b.hidden = !rot; b.textContent = rot || '';
  b.onclick = () => { $('aviso').hidden = true; f(); };
  $('aviso').hidden = false; clearTimeout(tAviso); tAviso = setTimeout(() => $('aviso').hidden = true, 5000);
}
const V = '<svg width="20" height="20" viewBox="0 0 20 20" aria-hidden="true"><path d="M4 10.5l4 4 8-9" fill="none" stroke="#fff" stroke-width="3.2" stroke-linecap="round" stroke-linejoin="round"/></svg>';
function linha(i) {
  const c = el('button', { className: 'ck', innerHTML: `<i>${V}</i>` });
  c.setAttribute('aria-pressed', i.ok); c.setAttribute('aria-label', (i.ok ? 'Desmarcar ' : 'Comprei ') + i.nome); c.dataset.k = 'c' + i.id;
  c.onclick = () => {
    if (i.ok) return faz({ op: 'voltar', id: i.id });
    faz({ op: 'comprar', id: i.id });
    diz(`${i.nome}: comprado`, 'Colocar o preço', () => abre(i.id, true));
  };
  const t = el('button', { className: 'it', onclick: () => abre(i.id) },
    el('span', {}, el('u', { textContent: i.nome }), el('small', { textContent: (i.ok ? `${i.comprou} comprou${i.plano ? ' em ' + new Date(i.cem).toLocaleDateString('pt-BR') : ''}` : i.plano ? i.obs || `Ideia de ${i.por}` : `${i.por} pediu`) })),
    el('em', { textContent: i.preco && (i.ok || i.plano) ? rs(i.preco) : i.qtd }));
  t.dataset.k = 't' + i.id;
  return el('li', { className: i.ok ? 'ok' : '' }, c, t);
}
function desenha() {
  const P = aba === 'planos', itens = daAba(), falta = itens.filter(i => !i.ok), feito = itens.filter(i => i.ok).sort((a, b) => b.cem - a.cem), n = itens.length, g = soma(P ? falta : feito);
  const np = st.itens.filter(i => i.plano && !i.ok).length;
  $('a-mes').setAttribute('aria-pressed', !P); $('a-planos').setAttribute('aria-pressed', P); $('a-planos').textContent = np ? `Planejados (${np})` : 'Planejados';
  $('n').placeholder = P ? 'O que vocês querem?' : 'O que está faltando?';
  $('dica').textContent = P ? 'Sem data: fica aqui até vocês comprarem.' : 'Pode colocar vários de uma vez: arroz 5kg, feijão 2, detergente';
  $('etq-t').textContent = P ? 'Previsto' : 'Já gastamos'; $('barra').hidden = P;
  const m = nomeMes(st.mes); $('mes').textContent = P ? 'Planejados' : m.charAt(0).toUpperCase() + m.slice(1);
  $('conta').textContent = P ? (falta.length ? `${falta.length} ${falta.length === 1 ? 'item' : 'itens'} sem data` : 'Nada planejado') : !n ? 'Lista vazia' : !falta.length ? 'Tudo comprado' : `${feito.length} de ${n} ${n === 1 ? 'comprado' : 'comprados'}`;
  $('prog').style.width = n ? feito.length / n * 100 + '%' : 0;
  $('etq').hidden = !g; $('total').textContent = rs(g);
  const foco = document.activeElement?.dataset?.k, L = [];
  if (!n && P) L.push(el('div', { className: 'vazio' }, el('b', { textContent: 'Qual é a próxima compra grande?' }), el('p', { textContent: 'Guarde aqui o que vocês querem comprar um dia, sem data marcada.' })));
  if (!n && !P) {
    const v = el('div', { className: 'vazio' }, el('b', { textContent: 'O que está faltando em casa?' }), el('p', { textContent: 'Escreva ali em cima. Quem ligou os avisos fica sabendo na hora.' }));
    if (st.hist.length) v.append(el('button', { className: 'b s', textContent: `Repetir a lista de ${nomeMes(st.hist[0].mes)}`, onclick: () => repete(st.hist[0]) }));
    L.push(v);
  }
  if (P && falta.length) L.push(el('ul', { style: 'margin-top:12px' }, ...[...falta].sort((a, b) => b.em - a.em).map(linha)));
  if (!P) for (const c of CATS) {
    const l = falta.filter(i => i.cat === c); if (!l.length) continue;
    L.push(el('h2', {}, c, el('span', { textContent: l.length })), el('ul', {}, ...l.map(linha)));
  }
  if (feito.length) {
    const b = el('button', { className: 'b t', textContent: abertos ? 'Esconder' : 'Mostrar', onclick: () => { poe('abertos', abertos = !abertos); desenha(); } });
    b.dataset.k = 'mostrar'; b.setAttribute('aria-expanded', abertos);
    L.push(el('h2', {}, `${P ? 'Já compramos' : 'Comprados'} (${feito.length})`, b)); if (abertos) L.push(el('ul', {}, ...feito.map(linha)));
    if (!P) L.push(el('div', { className: 'acoes' }, el('button', { className: 'b s', textContent: 'Fechar o mês', onclick: fecha })));
  }
  $('lista').replaceChildren(...L); rede();
  if (foco) document.querySelector(`[data-k="${foco}"]`)?.focus({ preventScroll: true });
}
$('f').onsubmit = e => {
  e.preventDefault();
  const l = $('n').value.split(/\n|;|,(?!\d)/).map(aba === 'planos' ? soNome : entende).filter(x => x.nome);
  if (!l.length) return;
  $('n').value = ''; poeItens(l); $('n').focus();
};
$('n').addEventListener('paste', e => { // lista colada do WhatsApp, uma linha por item
  const t = e.clipboardData.getData('text'); if (!/\n/.test(t.trim())) return;
  e.preventDefault(); $('n').value = ($('n').value + ' ' + t.trim().replace(/\s*\n+\s*/g, '; ')).trim();
});
// planejado não separa quantidade: "iPhone 17" é o nome inteiro
const soNome = t => { t = t.trim(); return { nome: /^[a-z][A-Z]/.test(t) ? t : t.charAt(0).toUpperCase() + t.slice(1), qtd: '', cat: setor(t) }; };
function poeItens(l) {
  const plano = aba === 'planos', tem = new Set(daAba().filter(i => !i.ok).map(i => semAcento(i.nome))), novos = [], rep = [];
  for (const x of l) { const k = semAcento(x.nome); tem.has(k) ? rep.push(x.nome) : (tem.add(k), novos.push(x)); }
  if (novos.length) faz(...novos.map(x => ({ op: 'add', id: novoId(), nome: x.nome, qtd: x.qtd, cat: x.cat, plano })));
  if (rep.length) diz(rep.length === 1 ? `${rep[0]} já está na lista` : `${rep.length} itens já estavam na lista`);
  else diz(novos.length === 1 ? `${novos[0].nome} entrou na lista` : `${novos.length} itens entraram na lista`);
}
const repete = h => { aba = 'mes'; poeItens(h.itens); };

$('i-cat').append(...CATS.map(c => el('option', { textContent: c })));
function abre(id, preco) {
  const i = st.itens.find(x => x.id === id); if (!i) return;
  edit = id; $('i-nome').value = i.nome; $('i-qtd').value = i.qtd; $('i-cat').value = i.cat;
  $('i-pb').hidden = !i.ok && !i.plano; $('i-pl').textContent = i.plano && !i.ok ? 'Deve custar (R$)' : 'Quanto custou (R$)';
  $('i-cb').hidden = !!i.plano; $('i-ob').hidden = !i.plano; $('i-obs').value = i.obs || '';
  $('i-mover').hidden = i.ok; $('i-mover').textContent = i.plano ? 'Passar para as compras do mês' : 'Deixar para depois, em Planejados';
  $('i-preco').value = i.preco === null ? '' : i.preco.toFixed(2).replace('.', ',');
  $('d-item').showModal(); (preco ? $('i-preco') : $('i-nome')).focus();
}
function lePreco(t) {
  t = t.replace(/[^\d.,]/g, ''); if (!t) return null;
  if (t.includes(',')) t = t.replace(/\./g, '').replace(',', '.');
  else if (/^\d{1,3}(\.\d{3})+$/.test(t)) t = t.replace(/\./g, '');
  return Number.isFinite(+t) ? +t : NaN;
}
$('fi').onsubmit = e => {
  e.preventDefault();
  const p = lePreco($('i-preco').value);
  if (Number.isNaN(p)) return diz('Não entendi o preço. Escreva como 12,90');
  faz({ op: 'editar', id: edit, nome: $('i-nome').value, qtd: $('i-qtd').value, cat: $('i-cat').value, preco: p, obs: $('i-obs').value });
  $('d-item').close();
};
$('i-mover').onclick = () => {
  const i = st.itens.find(x => x.id === edit); $('d-item').close(); if (!i) return;
  const { id, plano, cat, preco, obs, nome, qtd } = i;
  faz({ op: 'mover', id, plano: !plano, cat });
  diz(plano ? `${nome} foi para as compras do mês` : `${nome} foi para os planejados`, 'Desfazer', () => faz({ op: 'mover', id, plano, cat }, { op: 'editar', id, nome, qtd, cat, preco, obs }));
};
$('i-apagar').onclick = () => {
  const i = st.itens.find(x => x.id === edit); $('d-item').close(); if (!i) return;
  faz({ op: 'apagar', id: i.id });
  diz(`${i.nome} saiu da lista`, 'Desfazer', () => {
    const id = novoId(), l = [{ op: 'add', id, nome: i.nome, qtd: i.qtd, cat: i.cat, plano: i.plano, obs: i.obs }];
    if (i.ok) l.push({ op: 'comprar', id });
    if (i.preco !== null) l.push({ op: 'editar', id, nome: i.nome, qtd: i.qtd, cat: i.cat, preco: i.preco });
    faz(...l);
  });
};
document.querySelectorAll('[data-x]').forEach(b => b.onclick = () => b.closest('dialog').close());
document.querySelectorAll('dialog').forEach(d => d.addEventListener('click', e => { if (e.target === d) { const r = d.getBoundingClientRect(); if (e.clientY < r.top || e.clientY > r.bottom || e.clientX < r.left || e.clientX > r.right) d.close(); } }));

function janela(t, corpo, ...bts) {
  $('t-t').textContent = t; $('t-c').replaceChildren(...corpo);
  $('t-a').replaceChildren(...bts.map(([r, f, s]) => el('button', { className: 'b' + (s ? ' s' : ''), textContent: r, onclick: () => { $('d-txt').close(); f?.(); } })));
  if (!$('d-txt').open) $('d-txt').showModal();
}
const par = t => el('p', { textContent: t });
function fecha() {
  const mes = st.itens.filter(i => !i.plano), ok = mes.filter(i => i.ok), f = mes.length - ok.length, g = soma(ok);
  if (!ok.length) return janela('Fechar o mês', [par('Marque pelo menos um item como comprado antes de fechar.')], ['Entendi', null, 1]);
  janela('Fechar o mês?', [par(`${ok.length} ${ok.length === 1 ? 'item comprado vai' : 'itens comprados vão'} para o histórico${g ? `, com total de ${rs(g)}` : ''}. ${f ? `O que falta (${f}) continua na lista nova.` : 'A lista nova começa vazia.'}`)],
    ['Voltar', null, 1], ['Fechar o mês', () => faz({ op: 'fechar', id: novoId() })]);
}
function historico() {
  janela('Meses anteriores', st.hist.length ? st.hist.map(h => {
    const g = soma(h.itens), d = el('details', {}, el('summary', { textContent: `${nomeMes(h.mes, 1)}: ${h.itens.length} ${h.itens.length === 1 ? 'item' : 'itens'}${g ? ', ' + rs(g) : ''}` }),
      el('ul', {}, ...h.itens.map(i => el('li', {}, el('span', { textContent: i.nome + (i.qtd ? ` (${i.qtd})` : '') }), el('span', { textContent: i.preco ? rs(i.preco) : '' })))),
      el('button', { className: 'b s', style: 'margin:10px 0 16px', textContent: 'Colocar estes itens na lista', onclick: () => { $('d-txt').close(); repete(h); } }));
    return d;
  }) : [par('Quando você fechar o mês, a lista comprada e o total ficam guardados aqui.')], ['Voltar', null, 1]);
}
$('convidar').onclick = async () => {
  const url = `${location.origin}/l/${cod}${acesso?.trancada && acesso.convite ? '?c=' + acesso.convite : ''}`;
  if (navigator.share) { try { await navigator.share({ title: 'Nosso Carrinho', text: 'Nossa lista de compras no Nosso Carrinho:', url }); return; } catch (e) { if (e.name === 'AbortError') return; } }
  try { await navigator.clipboard.writeText(url); diz('Link copiado. É só colar no WhatsApp.'); }
  catch { janela('Link da lista', [el('input', { value: url, readOnly: true, onfocus() { this.select(); } })], ['Voltar', null, 1]); }
};
$('menu').onclick = () => {
  const o = (t, s, f) => el('button', { className: 'op', onclick: () => { $('d-menu').close(); f(); } }, t, el('small', { textContent: s }));
  $('m-ops').replaceChildren(
    o('Avisos no celular', inscrito ? 'Ligados neste aparelho. Toque para testar ou desligar.' : 'Desligados neste aparelho.', avisos),
    o('Vídeo: instalar e ligar avisos', 'Passo a passo para iPhone e Android.', verGuia),
    o('Meses anteriores', 'O que foi comprado e quanto custou.', historico),
    o('Fechar o mês', 'Guarda os comprados e começa a lista nova.', fecha),
    conta ? o('Minha conta', conta.email, minhaConta) : o('Entrar ou criar conta', 'Para usar a mesma lista em outro aparelho.', () => abreConta('entrar')),
    o('Pessoas da lista', acesso?.trancada ? 'Trancada: só contas convidadas.' : 'Aberta para quem tem o link.', pessoas),
    o('Atualizar o app', `Versão ${VERSAO}. Toque para buscar a mais nova.`, atualizaApp),
    o('Mudar meu nome', `Agora: ${quem}`, () => {
      const i = el('input', { value: quem, maxLength: 30 }); i.setAttribute('aria-label', 'Seu nome');
      janela('Seu nome', [i], ['Voltar', null, 1], ['Salvar', async () => {
        const n = i.value.trim(); if (!n) return;
        if (conta) try { conta.nome = (await chama('/api/conta/nome', { nome: n })).nome; poe('conta', conta); } catch { return diz('Sem conexão. Tente de novo.'); }
        poe('nome', quem = n); if (inscrito) inscreve().catch(() => { });
      }]);
    }));
  $('d-menu').showModal();
};

/* ---------- avisos no celular ---------- */
const ios = /iPhone|iPad|iPod/.test(navigator.userAgent) || (navigator.platform === 'MacIntel' && navigator.maxTouchPoints > 1);
const instalado = matchMedia('(display-mode: standalone)').matches || navigator.standalone === true;
const podeAviso = 'serviceWorker' in navigator && 'PushManager' in window && 'Notification' in window;
let inscrito = false;
const bin = s => Uint8Array.from(atob(s.replace(/-/g, '+').replace(/_/g, '/')), c => c.charCodeAt(0));
async function inscreve() {
  const reg = await navigator.serviceWorker.ready;
  if (!chave) chave = (await pede('estado')).chave;
  const k = bin(chave); let s = await reg.pushManager.getSubscription();
  if (s) { const a = new Uint8Array(s.options.applicationServerKey || []); if (a.length !== k.length || a.some((x, i) => x !== k[i])) { await s.unsubscribe(); s = null; } }
  s ||= await reg.pushManager.subscribe({ userVisibleOnly: true, applicationServerKey: k });
  await pede('avisos', { sub: s.toJSON() });
  inscrito = true; poe('avisos:' + cod, true); faixa();
}
function faixa() {
  const mostra = !inscrito && !(podeAviso && Notification.permission === 'denied');
  $('ligar').hidden = !mostra;
  $('ligar-t').textContent = ios && !instalado ? 'Para receber avisos no iPhone, coloque o app na Tela de Início.' : 'Receba um aviso quando alguém adicionar ou comprar um item.';
  $('ligar-b').textContent = ios && !instalado ? 'Ver o vídeo' : 'Ligar avisos';
}
async function avisos() {
  if (ios && !instalado) {
    return verGuia();
  }
  if (!podeAviso) return janela('Avisos', [par('Este navegador não recebe avisos. Abra o link no Chrome, ou no Safari se for iPhone.')], ['Entendi', null, 1]);
  if (inscrito) return janela('Avisos ligados', [par('Este aparelho recebe um aviso quando outra pessoa adiciona ou compra. O que você mesmo faz não avisa aqui.')],
    ['Desligar', async () => { try { await pede('avisos', { sub: null }); inscrito = false; poe('avisos:' + cod, false); faixa(); diz('Avisos desligados'); } catch { diz('Sem conexão. Tente de novo.'); } }, 1], ['Testar', testa]);
  const p = await Notification.requestPermission();
  if (p !== 'granted') { faixa(); return janela('Avisos bloqueados', [par('O celular não deixou o app avisar. Vá nos Ajustes do aparelho, em Notificações, procure Carrinho e permita.')], ['Entendi', null, 1]); }
  try { await inscreve(); testa(); } catch (e) { console.error(e); diz('Não consegui ligar os avisos. Tente de novo.'); }
}
async function testa() {
  try { diz((await pede('teste', {})).ok ? 'Avisos ligados. Mandei um de teste.' : 'O aviso de teste não saiu. Tente de novo.'); } catch { diz('Sem conexão. Tente de novo.'); }
}
$('ligar-b').onclick = avisos;

/* ---------- atualizar o app ---------- */
const verNova = async () => (await (await fetch('/versao.json?t=' + Date.now(), { cache: 'no-store' })).json()).v;
const olhaVersao = () => verNova().then(v => { $('nova').hidden = !(v > VERSAO); }).catch(() => { });
async function atualizaApp() {
  let v; try { v = await verNova(); } catch { return diz('Sem conexão. Tente de novo.'); }
  diz('Atualizando');
  try {
    for (const k of await caches.keys()) await caches.delete(k);
    await Promise.race([navigator.serviceWorker?.getRegistration().then(r => r?.update()), new Promise(f => setTimeout(f, 4000))]);
  } catch { }
  try { sessionStorage.setItem('atualizou', v > VERSAO ? 'App atualizado' : 'O app já está na versão mais nova'); } catch { }
  location.reload();
}
$('nova-b').onclick = atualizaApp;

/* ---------- contas ---------- */
const ERROS = { existe: 'Este e-mail já tem conta. Toque em “Já tenho conta”.', curta: 'A senha precisa de pelo menos 8 letras ou números.', dados: 'Confira o nome e o e-mail.', senha: 'E-mail ou senha não conferem.', codigo: 'E-mail ou código não conferem.', muitas: 'Muitas tentativas. Espere 10 minutos.' };
const erro = e => ERROS[e.message] || 'Sem conexão. Tente de novo.';
let modo;
function abreConta(m) {
  modo = m; $('c-e').textContent = '';
  $('c-t').textContent = { entrar: 'Entrar na conta', criar: 'Criar conta', recuperar: 'Criar senha nova' }[m];
  $('c-b').textContent = { entrar: 'Entrar', criar: 'Criar conta', recuperar: 'Salvar senha' }[m];
  $('c-sl').textContent = { entrar: 'Senha', criar: 'Crie uma senha (8 ou mais)', recuperar: 'Senha nova (8 ou mais)' }[m];
  $('c-n').hidden = m !== 'criar'; $('c-r').hidden = m !== 'recuperar'; $('c-esq').hidden = m !== 'entrar';
  $('c-troca').textContent = m === 'entrar' ? 'Criar conta nova' : 'Já tenho conta';
  $('c-senha').autocomplete = m === 'entrar' ? 'current-password' : 'new-password'; $('c-senha').value = '';
  if (m === 'criar' && !$('c-nome').value) $('c-nome').value = quem || $('ini-nome').value;
  if (!$('d-conta').open) $('d-conta').showModal();
}
$('c-entrar').onclick = () => abreConta('entrar'); $('c-criar').onclick = () => abreConta('criar'); $('c-esq').onclick = () => abreConta('recuperar');
$('c-troca').onclick = () => abreConta(modo === 'entrar' ? 'criar' : 'entrar');
$('fc').onsubmit = async e => {
  e.preventDefault(); $('c-e').textContent = ''; $('c-b').disabled = true;
  try {
    const r = await chama('/api/conta/' + modo, { nome: $('c-nome').value, email: $('c-email').value, senha: $('c-senha').value, codigo: $('c-cod').value });
    guardaConta(r); $('c-senha').value = $('c-cod').value = ''; $('d-conta').close();
    if (r.recuperacao) mostraCodigo(r.recuperacao, () => entrou(r.listas)); else entrou(r.listas);
  } catch (x) { $('c-e').textContent = erro(x); }
  $('c-b').disabled = false;
};
function guardaConta(r) { conta = { token: r.token, nome: r.nome, email: r.email }; poe('conta', conta); poe('nome', quem = r.nome); }
function mostraCodigo(c, depois) {
  const t = c.match(/.{4}/g).join('-');
  janela('Guarde este código', [par('Se esquecer a senha, só ele abre a sua conta. Tire um print ou mande para você mesmo. Ele não aparece de novo.'), el('p', { className: 'cod', textContent: t })],
    ['Copiar', () => { navigator.clipboard?.writeText(t).then(() => diz('Código copiado')).catch(() => { }); setTimeout(() => mostraCodigo(c, depois)); }, 1], ['Já guardei', depois]);
}
async function novaLista() { const r = await (await fetch('/api/nova', { method: 'POST' })).json(); if (!r.codigo) throw 0; poe('ultima', r.codigo); location.href = '/l/' + r.codigo; }
async function entrou(listas) {
  // entrou pelo menu, mas a conta já tem outra lista: pergunta antes de misturar
  if (cod && comecou && listas.length && !listas.some(l => l.cod === cod)) {
    const vai = l => { poe('ultima', l.cod); location.href = '/l/' + l.cod; };
    return janela('Sua conta já tem lista', [par('A lista aberta neste aparelho é outra. Para ver a mesma dos outros aparelhos, abra a da conta. Os itens desta não vão junto.'),
      ...(listas.length > 1 ? listas.map(l => el('button', { className: 'op', textContent: l.rotulo, onclick: () => vai(l) })) : [])],
      ['Ficar nesta', () => ligaConta(), 1], ...(listas.length === 1 ? [['Abrir a da conta', () => vai(listas[0])]] : []));
  }
  return ligaConta(listas);
}
async function ligaConta(listas) {
  if (cod) { barrado = false; if (!comecou) return comeca(); ws?.close(); await atualiza(); conecta(); if (!barrado) { if (inscrito) inscreve().catch(() => { }); diz('Conta ligada a esta lista'); } return; }
  try { if (!listas.length) await novaLista(); else if (listas.length === 1) location.href = '/l/' + listas[0].cod; else minhasListas(listas); } catch { diz('Sem conexão. Tente de novo.'); }
}
function minhasListas(l) {
  janela('Suas listas', [...l.map(x => el('button', { className: 'op', textContent: x.rotulo + (x.cod === cod ? ' (aberta)' : ''), onclick: () => { location.href = '/l/' + x.cod; } })),
    el('button', { className: 'op', textContent: 'Criar outra lista', onclick: () => novaLista().catch(() => diz('Sem conexão. Tente de novo.')) })], ['Voltar', null, 1]);
}
function esqueceConta() { conta = null; try { localStorage.removeItem('conta'); } catch { } }
async function minhaConta() {
  let r; try { r = await chama('/api/conta/eu'); } catch (e) { if (e.status === 401) { esqueceConta(); return abreConta('entrar'); } return diz('Sem conexão. Tente de novo.'); }
  const b = (t, f) => el('button', { className: 'op', textContent: t, onclick: () => { $('d-txt').close(); f(); } });
  janela('Minha conta', [par(r.email), b('Minhas listas', () => minhasListas(r.listas)), b('Trocar a senha', trocaSenha), b('Sair da conta neste aparelho', saiConta), b('Apagar minha conta', apagaConta)], ['Voltar', null, 1]);
}
const campoSenha = (t, a) => { const i = el('input', { type: 'password', maxLength: 200, autocomplete: a }), l = el('label', {}, t, i); return [l, i]; };
function trocaSenha() {
  const [a, ia] = campoSenha('Senha atual', 'current-password'), [n, ni] = campoSenha('Senha nova (8 ou mais)', 'new-password');
  janela('Trocar a senha', [a, n, par('Os outros aparelhos vão pedir a senha nova.')], ['Voltar', null, 1], ['Salvar', async () => {
    try { guardaConta(await chama('/api/conta/senha', { atual: ia.value, senha: ni.value })); diz('Senha trocada'); } catch (e) { diz(e.message === 'senha' ? 'A senha atual não confere.' : erro(e)); }
  }]);
}
async function saiConta() {
  try { await pede('avisos', { sub: null }); await chama('/api/conta/sair', {}); } catch { return diz('Sem conexão. Tente de novo.'); }
  poe('avisos:' + cod, false); esqueceConta(); limpaLista(); location.href = '/';
}
function limpaLista() { for (const k of ['est:' + cod, 'fila:' + cod, 'conv:' + cod, 'ultima']) try { localStorage.removeItem(k); } catch { } }
function apagaConta() {
  const [a, i] = campoSenha('Sua senha', 'current-password');
  janela('Apagar minha conta?', [par('Apaga seu e-mail, sua senha e seu acesso. Uma lista trancada em que só você está também é apagada. Não dá para desfazer.'), a], ['Voltar', null, 1], ['Apagar conta', async () => {
    try { await chama('/api/conta/apagar', { atual: i.value }); } catch (e) { return diz(e.message === 'senha' ? 'A senha não confere.' : erro(e)); }
    esqueceConta(); limpaLista(); location.href = '/';
  }]);
}
async function pessoas() {
  await atualiza(); if (barrado) return;
  if (!conta) return janela('Pessoas da lista', [par('Hoje quem tem o link entra na lista. Crie sua conta para poder trancar e escolher quem entra.')], ['Voltar', null, 1], ['Criar conta', () => abreConta('criar')]);
  if (!acesso) return diz('Sem conexão. Tente de novo.');
  const dono = acesso.dono === acesso.eu;
  const faz1 = async (a, c, ok) => { try { acesso = (await pede(a, c)).acesso; diz(ok); pessoas(); } catch { diz('Não deu certo. Tente de novo.'); } };
  const l = acesso.membros.map(m => el('div', { className: 'pes' }, el('span', { textContent: m.nome + (m.id === acesso.eu ? ' (você)' : '') + (m.id === acesso.dono ? ', dono da lista' : '') }),
    dono && acesso.trancada && m.id !== acesso.eu ? el('button', { className: 'b t', textContent: 'Tirar', onclick: () => janela(`Tirar ${m.nome}?`, [par('Essa conta perde o acesso e os avisos. O convite antigo deixa de valer.')], ['Voltar', pessoas, 1], ['Tirar', () => faz1('tirar', { id: m.id }, `${m.nome} saiu da lista`)]) }) : ''));
  const bts = [['Voltar', null, 1]];
  if (dono) bts.push(acesso.trancada ? ['Destrancar', () => faz1('trancar', { sim: false }, 'Lista aberta para quem tem o link'), 1]
    : ['Trancar lista', () => janela('Trancar a lista?', [par('Só entram as contas desta relação e quem receber um convite novo. Quem usa sem conta perde o acesso até criar uma.')], ['Voltar', pessoas, 1], ['Trancar', () => faz1('trancar', { sim: true }, 'Lista trancada')])]);
  if (acesso.trancada) bts.push(['Enviar convite', () => $('convidar').click()]);
  janela('Pessoas da lista', [par(acesso.trancada ? 'Trancada: só entra quem tem conta e convite.' : 'Aberta: qualquer pessoa com o link entra, mesmo sem conta. Aqui aparecem só as que têm conta.'), ...l], ...bts);
}
// Devolve true quando a lista não deixa mais entrar.
function barra(e) {
  if (![401, 403, 404].includes(e.status)) return false;
  barrado = true; comecou = false; ws?.close(); inscrito = false; const cv = le('conv:' + cod); limpaLista(); if (e.status === 401 && cv) poe('conv:' + cod, cv); base = null; fila = [];
  document.querySelectorAll('dialog[open]').forEach(d => d.close());
  $('app').hidden = true; $('inicio').hidden = false; $('instala').hidden = true; $('entra').hidden = false; $('ini-f').hidden = true;
  const [t, p] = e.status === 404 ? ['Lista não encontrada', 'Confira se o link veio inteiro e peça de novo a quem mandou.']
    : e.status === 401 ? ['Esta lista pede conta', 'Entre na sua conta ou crie uma para continuar.'] : ['Peça um convite', 'Sua conta não está nesta lista. Peça para o dono tocar em “Enviar link” e abra o link novo.'];
  $('ini-t').textContent = t; $('ini-p').textContent = p; $('ini-ct').hidden = true; $('ini-c').hidden = e.status !== 401;
  return true;
}
// Busca a lista e, com conta, entra nela como pessoa.
async function atualiza() {
  const cv = le('conv:' + cod);
  try {
    let r;
    try { r = await pede('estado'); }
    catch (e) { if (e.status !== 403 || !cv) throw e; await pede('juntar', { convite: cv }); r = await pede('estado'); }
    if (conta && !r.acesso.eu) { esqueceConta(); diz('Sua sessão terminou. Entre na conta de novo.'); }
    else if (conta && !r.acesso.membro) { await pede('juntar', {}); r = await pede('estado'); }
    chave = r.chave; acesso = r.acesso; barrado = false; chegou(r.estado); return true;
  } catch (e) { if (!e.status || !barra(e)) return false; if (conta && e.status === 401) esqueceConta(); }
  return false;
}

/* ---------- vídeo: pôr na tela inicial e ligar avisos ---------- */
let instalar = null;
addEventListener('beforeinstallprompt', e => { e.preventDefault(); instalar = e; $('ja').hidden = false; });
addEventListener('appinstalled', () => { instalar = null; $('ja').hidden = true; diz('Instalado. Agora abra pelo ícone Carrinho.'); });
$('ja').onclick = async () => { const i = instalar; if (!i) return; instalar = null; $('ja').hidden = true; await i.prompt(); };
const PASSOS = {
  iphone: ['Abra o link no Safari.', 'Toque em Compartilhar, o quadrado com a seta para cima. Se não aparecer, toque antes nos três pontinhos (•••).', 'Escolha “Adicionar à Tela de Início” e confirme em Adicionar.', 'Abra pelo ícone Carrinho e coloque seu nome.', 'Toque em “Ligar avisos” e em Permitir.'],
  android: ['Abra o link no Chrome.', 'Toque nos três pontinhos, no canto de cima.', 'Escolha “Adicionar à tela inicial” ou “Instalar app” e confirme.', 'Abra pelo ícone Carrinho e coloque seu nome.', 'Toque em “Ligar avisos” e em Permitir.'],
};
const videos = {};
// O vídeo vem inteiro de uma vez: o Safari não toca vídeo servido em partes por este servidor.
const pegaVideo = q => videos[q] ||= fetch(`/guia-${q}.mp4`).then(r => { if (!r.ok) throw 0; return r.blob(); }).then(b => URL.createObjectURL(new Blob([b], { type: 'video/mp4' }))).catch(e => { delete videos[q]; throw e; });
function guia() {
  const v = el('video', { muted: true, loop: true, playsInline: true }), ol = el('ol'), d = el('details', {}, el('summary', { textContent: 'Ver os passos escritos' }), ol);
  v.setAttribute('muted', ''); v.setAttribute('playsinline', ''); v.setAttribute('aria-label', 'Vídeo sem som mostrando como instalar o app e ligar os avisos. Os passos estão escritos abaixo.');
  v.onclick = () => { if (!v.controls) v.paused ? v.play() : v.pause(); };
  const abas = [['iphone', 'iPhone'], ['android', 'Android']].map(([q, t]) => { const b = el('button', { type: 'button', textContent: t, onclick: () => mostra(q) }); b.dataset.q = q; return b; });
  let atual;
  async function mostra(q) {
    atual = q; abas.forEach(b => b.setAttribute('aria-pressed', b.dataset.q === q));
    ol.replaceChildren(...PASSOS[q].map(t => el('li', { textContent: t })));
    v.poster = `/guia-${q}.jpg`; v.removeAttribute('src'); v.load();
    try {
      const u = await pegaVideo(q); if (atual !== q) return;
      v.src = u;
      if (matchMedia('(prefers-reduced-motion:reduce)').matches) v.controls = true;
      else await v.play().catch(e => { if (e.name === 'NotAllowedError') v.controls = true; }); // modo de pouca energia
    } catch { d.open = true; }
  }
  mostra(ios || !/Android/.test(navigator.userAgent) ? 'iphone' : 'android');
  return el('div', { className: 'guia' }, el('div', { className: 'abas' }, ...abas), v, d);
}
const verGuia = () => { janela('Instalar e ligar os avisos', [guia()], ['Fechar', () => $('t-c').replaceChildren(), 1]); };

/* ---------- começo ---------- */
let ouvindo = false;
async function comeca() {
  comecou = true; barrado = false; $('inicio').hidden = true; $('app').hidden = false; poe('ultima', cod);
  refaz(); faixa(); olhaVersao();
  try { const t = sessionStorage.getItem('atualizou'); if (t) { sessionStorage.removeItem('atualizou'); diz(t); } } catch { }
  if (!ouvindo) {
    ouvindo = true;
    document.addEventListener('visibilitychange', () => { if (!document.hidden && !barrado) olhaVersao(), atualiza().then(() => { conecta(); envia(); }); });
    addEventListener('online', () => { conecta(); envia(); });
  }
  const ok = await atualiza(); if (barrado) return;
  conecta();
  if (ok && podeAviso && Notification.permission === 'granted' && le('avisos:' + cod)) inscreve().catch(() => { });
}
if ('serviceWorker' in navigator) navigator.serviceWorker.register('/sw.js').catch(() => { });
// O ícone guarda a lista de quando foi instalado; se a pessoa trocou de lista, abre a última.
let abriu; try { abriu = sessionStorage.getItem('abriu'); sessionStorage.setItem('abriu', '1'); } catch { abriu = 1; }
const outra = cod && instalado && !abriu && !conv && le('ultima') !== cod && le('ultima');
if (outra) location.replace('/l/' + outra);
else if (!cod && le('ultima')) location.replace('/l/' + le('ultima'));
else if (cod && quem) comeca();
else {
  $('inicio').hidden = false; $('ini-nome').value = quem;
  if (!cod && conta) chama('/api/conta/eu').then(r => entrou(r.listas)).catch(e => { if (e.status === 401) esqueceConta(); });
  if (!instalado && (ios || /Android/.test(navigator.userAgent))) {
    $('instala').hidden = false; $('entra').hidden = true; $('vaga').replaceChildren(guia());
    $('segue').onclick = () => { $('instala').hidden = true; $('vaga').replaceChildren(); $('entra').hidden = false; scrollTo(0, 0); };
  }
  if (!cod) $('ini-b').textContent = 'Criar nossa lista';
  $('ini-f').onsubmit = async e => {
    e.preventDefault(); const n = $('ini-nome').value.trim(); if (!n) return;
    poe('nome', quem = n);
    if (cod) return comeca();
    $('ini-b').disabled = true;
    try { await novaLista(); }
    catch { $('ini-b').disabled = false; diz('Sem conexão. Tente de novo.'); }
  };
}
