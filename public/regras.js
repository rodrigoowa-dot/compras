// Regras da lista: o app aplica na hora, o servidor aplica de novo e guarda.
const ID = /^[a-z0-9-]{8,40}$/;
const txt = (v, n) => String(v ?? '').replace(/\s+/g, ' ').trim().slice(0, n);
export const CATS = ['Hortifruti', 'Açougue', 'Frios e laticínios', 'Padaria', 'Mercearia', 'Congelados', 'Bebidas', 'Limpeza', 'Higiene', 'Outros'];
export const novoEstado = mes => ({ mes, rev: 0, itens: [], hist: [] });

export function mesSeguinte(mes) {
  const [a, m] = mes.split('-').map(Number);
  return m === 12 ? `${a + 1}-01` : `${a}-${String(m + 1).padStart(2, '0')}`;
}
const preco = v => (v === null || v === '' || v === undefined || !Number.isFinite(+v) || +v < 0) ? null : Math.min(Math.round(+v * 100) / 100, 999999);
const cat = c => CATS.includes(c) ? c : 'Outros';

// Muda o estado e devolve o que aconteceu (ou null se nada mudou).
export function aplica(st, op, quem, agora, mesAtual) {
  if (!op || !ID.test(op.id || '')) return null;
  const i = st.itens.find(x => x.id === op.id);
  if (op.op === 'add') {
    const nome = txt(op.nome, 80);
    if (i || !nome || st.itens.length >= 500) return null;
    st.itens.push({ id: op.id, nome, qtd: txt(op.qtd, 20), cat: cat(op.cat), por: quem, em: agora, ok: false, preco: null, comprou: '', cem: 0, obs: txt(op.obs, 200), plano: !!op.plano });
    return { tipo: 'add', id: op.id };
  }
  if (op.op === 'fechar') {
    if (st.hist.some(h => h.id === op.id)) return null;
    const feitos = st.itens.filter(x => x.ok && !x.plano); // planejados não têm mês
    if (!feitos.length) return null;
    st.hist.unshift({ id: op.id, mes: st.mes, itens: feitos.map(({ nome, qtd, cat, preco }) => ({ nome, qtd, cat, preco })) });
    st.hist = st.hist.slice(0, 24);
    st.itens = st.itens.filter(x => !x.ok || x.plano);
    const s = mesSeguinte(st.mes);
    st.mes = mesAtual > s ? mesAtual : s;
    return { tipo: 'fechar', id: op.id };
  }
  if (!i) return null;
  if (op.op === 'comprar') {
    if (i.ok) return null;
    i.ok = true; i.comprou = quem; i.cem = agora;
    return { tipo: 'comprar', id: i.id };
  }
  if (op.op === 'voltar') {
    if (!i.ok) return null;
    i.ok = false; i.comprou = ''; i.cem = 0; if (!i.plano) i.preco = null; // no planejado é a previsão
    return { tipo: 'voltar', id: i.id };
  }
  if (op.op === 'editar') {
    const nome = txt(op.nome, 80);
    if (!nome) return null;
    i.nome = nome; i.qtd = txt(op.qtd, 20); i.cat = cat(op.cat); i.preco = preco(op.preco);
    if (op.obs !== undefined) i.obs = txt(op.obs, 200);
    return { tipo: 'editar', id: i.id };
  }
  if (op.op === 'mover') {
    if (i.ok || !!i.plano === !!op.plano) return null;
    i.plano = !!op.plano; i.cat = cat(op.cat); if (!i.plano) i.preco = null;
    return { tipo: 'mover', id: i.id };
  }
  if (op.op === 'apagar') {
    st.itens = st.itens.filter(x => x !== i);
    return { tipo: 'apagar', id: i.id };
  }
  return null;
}
