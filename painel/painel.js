/**
 * painel.js — Painel do Victor: criar, renovar e cancelar os códigos de acesso dos clientes.
 * Conversa com /api/admin/licencas usando a chave do painel (guardada só nesta aba).
 */
const API = '../api/admin/licencas';
const KEY = 'letra-palco:painel';
const SITE = 'letrapalco.netlify.app';

const $ = (sel) => document.querySelector(sel);

/** Cria elementos: h('p', { class: 'x', text: 'oi' }, filho...). */
function h(tag, props = {}, ...children) {
  const el = document.createElement(tag);
  for (const [k, v] of Object.entries(props)) {
    if (v === null || v === undefined || v === false) continue;
    if (k === 'class') el.className = v;
    else if (k === 'text') el.textContent = v;
    else if (k.startsWith('on')) el.addEventListener(k.slice(2), v);
    else if (k === 'dataset') Object.assign(el.dataset, v);
    else el.setAttribute(k, v === true ? '' : v);
  }
  for (const c of children.flat()) if (c !== null && c !== undefined && c !== false) el.append(c);
  return el;
}

const state = { key: sessionStorage.getItem(KEY) || '', list: [], confirming: null };

const date = (iso) => (iso ? new Date(iso).toLocaleDateString('pt-BR', { day: '2-digit', month: '2-digit', year: 'numeric' }) : '');

function say(text) {
  $('#aviso').textContent = text;
}

async function api(method, body) {
  const res = await fetch(API, {
    method,
    headers: { 'x-admin': state.key, ...(body ? { 'content-type': 'application/json' } : {}) },
    body: body ? JSON.stringify(body) : undefined,
    cache: 'no-store',
  });
  const data = await res.json().catch(() => ({}));
  if (res.status === 401) {
    logout('Chave errada. Confira e tente de novo.');
    throw new Error('chave');
  }
  if (res.status === 503) {
    logout('O painel ainda não foi ligado neste site (falta a chave na Netlify).');
    throw new Error('desligado');
  }
  if (!res.ok) throw new Error(data.erro || `erro ${res.status}`);
  return data;
}

/* ------------------------------------------------------------- status */

function status(l, now = Date.now()) {
  if (l.cancelado) return { kind: 'cancelado', text: 'Cancelado' };
  if (!l.validoAte) return { kind: 'ativo', text: 'Ativo (assinatura)' };
  const end = new Date(l.validoAte).getTime();
  if (end < now) return { kind: 'vencido', text: `Venceu em ${date(l.validoAte)}` };
  return { kind: 'ativo', text: `Ativo até ${date(l.validoAte)}` };
}

/** WhatsApp com DDI: "14 99999-0000" → "5514999990000". */
function waNumber(contato) {
  const d = String(contato || '').replace(/\D/g, '');
  if (d.length === 10 || d.length === 11) return `55${d}`;
  if ((d.length === 12 || d.length === 13) && d.startsWith('55')) return d;
  return null;
}

function message(l) {
  const nome = l.cliente.split(' ')[0];
  return [
    `Oi, ${nome}! Aqui está seu acesso ao Letra Palco 🎤`,
    '',
    `Código: ${l.codigo}`,
    '',
    `1. Abra ${SITE} no tablet ou no celular`,
    '2. Toque em "Ativar código" e digite o código',
    '3. Para virar app: Compartilhar → Adicionar à Tela de Início',
    '',
    `Funciona em até ${l.maxAparelhos || 3} aparelhos.`,
  ].join('\n');
}

async function copy(text) {
  try {
    await navigator.clipboard.writeText(text);
    say('Mensagem copiada. É só colar no WhatsApp.');
  } catch {
    say('Não consegui copiar sozinho. Selecione a mensagem e copie.');
  }
}

function shareButtons(l) {
  const wa = waNumber(l.contato);
  return [
    h('button', { type: 'button', class: 'btn btn-secondary btn-sm', onclick: () => copy(message(l)) }, 'Copiar mensagem'),
    wa ? h('a', { class: 'btn btn-secondary btn-sm', href: `https://wa.me/${wa}?text=${encodeURIComponent(message(l))}`, target: '_blank', rel: 'noopener' }, 'Enviar no WhatsApp') : null,
  ];
}

/* -------------------------------------------------------------- lista */

async function act(l, acao, extra = {}) {
  try {
    const { licenca } = await api('PATCH', { codigo: l.codigo, acao, ...extra });
    state.list = state.list.map((x) => (x.codigo === licenca.codigo ? licenca : x));
    state.confirming = null;
    render();
    say(
      {
        renovar: `${licenca.cliente}: renovado até ${date(licenca.validoAte)}.`,
        cancelar: `${licenca.cliente}: cancelado. O app dele bloqueia na próxima vez que conectar.`,
        reativar: `${licenca.cliente}: reativado.`,
        'liberar-aparelhos': `${licenca.cliente}: aparelhos liberados. Ele pode ativar de novo.`,
      }[acao] || 'Pronto.',
    );
  } catch (e) {
    if (e.message !== 'chave' && e.message !== 'desligado') say('Não deu certo. Confira a internet e tente de novo.');
  }
}

function card(l) {
  const st = status(l);
  const confirming = state.confirming === l.codigo;
  const aparelhos = l.aparelhos?.length || 0;
  return h(
    'li',
    { class: `cliente is-${st.kind}`, dataset: { codigo: l.codigo } },
    h('div', { class: 'cliente-topo' }, h('span', { class: 'cliente-nome', text: l.cliente }), h('span', { class: `pill is-${st.kind}`, text: st.text })),
    h('span', { class: 'cliente-codigo', text: l.codigo }),
    h(
      'span',
      { class: 'cliente-info' },
      [l.contato, `Aparelhos: ${aparelhos} de ${l.maxAparelhos || 3}`, l.ultimoUso ? `último uso ${date(l.ultimoUso)}` : 'ainda não ativou'].filter(Boolean).join(' — '),
    ),
    h(
      'div',
      { class: 'painel-acoes' },
      shareButtons(l),
      l.validoAte && !l.cancelado ? h('button', { type: 'button', class: 'btn btn-secondary btn-sm', onclick: () => act(l, 'renovar', { meses: 1 }) }, '+1 mês') : null,
      aparelhos ? h('button', { type: 'button', class: 'btn btn-quiet btn-sm', onclick: () => act(l, 'liberar-aparelhos') }, 'Liberar aparelhos') : null,
      l.cancelado
        ? h('button', { type: 'button', class: 'btn btn-quiet btn-sm', onclick: () => act(l, 'reativar') }, 'Reativar')
        : h(
            'button',
            {
              type: 'button',
              class: `btn btn-sm ${confirming ? 'btn-danger' : 'btn-quiet'}`,
              onclick: () => {
                if (confirming) act(l, 'cancelar');
                else {
                  state.confirming = l.codigo;
                  render();
                  document.querySelector(`[data-codigo="${l.codigo}"] .btn-danger`)?.focus();
                }
              },
            },
            confirming ? 'Confirmar cancelamento' : 'Cancelar',
          ),
    ),
  );
}

function render() {
  const q = $('#busca').value.trim().toLowerCase();
  const shown = state.list.filter((l) => !q || `${l.cliente} ${l.codigo} ${l.contato}`.toLowerCase().includes(q));
  $('#lista').replaceChildren(...shown.map(card));
  $('#vazio').hidden = state.list.length > 0;
  const ativos = state.list.filter((l) => status(l).kind === 'ativo').length;
  const outros = state.list.length - ativos;
  $('#resumo').textContent = state.list.length
    ? `${ativos} ${ativos === 1 ? 'cliente ativo' : 'clientes ativos'}${outros ? ` · ${outros} ${outros === 1 ? 'vencido ou cancelado' : 'vencidos ou cancelados'}` : ''}`
    : '';
}

async function load() {
  const { licencas } = await api('GET');
  state.list = licencas;
  render();
}

/* ----------------------------------------------------------- entrar */

function showApp(on) {
  $('#login').hidden = on;
  $('#app').hidden = !on;
  $('#sair').hidden = !on;
}

function logout(msg = '') {
  state.key = '';
  sessionStorage.removeItem(KEY);
  showApp(false);
  $('#login-erro').textContent = msg;
  $('#chave').focus();
}

$('#login').addEventListener('submit', async (e) => {
  e.preventDefault();
  $('#login-erro').textContent = '';
  state.key = $('#chave').value.trim();
  if (!state.key) {
    $('#login-erro').textContent = 'Digite a chave do painel.';
    return;
  }
  try {
    await load();
    sessionStorage.setItem(KEY, state.key);
    $('#chave').value = '';
    showApp(true);
    $('#novo-nome').focus();
  } catch (err) {
    if (err.message !== 'chave' && err.message !== 'desligado') $('#login-erro').textContent = 'Não consegui conectar. Confira a internet.';
  }
});

$('#sair').addEventListener('click', () => logout());

$('#novo-form').addEventListener('submit', async (e) => {
  e.preventDefault();
  $('#novo-erro').textContent = '';
  const cliente = $('#novo-nome').value.trim();
  if (!cliente) {
    $('#novo-erro').textContent = 'Escreva o nome do cliente.';
    $('#novo-nome').focus();
    return;
  }
  const v = $('#novo-validade').value;
  try {
    const { licenca } = await api('POST', { cliente, contato: $('#novo-contato').value.trim(), validade: v === 'sem' ? 'sem' : Number(v) });
    state.list = [licenca, ...state.list];
    render();
    const box = $('#criado');
    box.replaceChildren(
      h('h2', { text: `Código de ${licenca.cliente}` }),
      h('p', { class: 'painel-codigo', text: licenca.codigo }),
      h('p', { class: 'hint', text: status(licenca).text }),
      h('div', { class: 'painel-acoes' }, shareButtons(licenca)),
    );
    box.hidden = false;
    box.querySelector('button')?.focus();
    $('#novo-form').reset();
  } catch (err) {
    if (err.message !== 'chave' && err.message !== 'desligado') $('#novo-erro').textContent = 'Não deu para criar. Confira a internet e tente de novo.';
  }
});

$('#busca').addEventListener('input', render);

// Já tinha entrado nesta aba: abre direto.
if (state.key) {
  load()
    .then(() => showApp(true))
    .catch(() => {});
} else {
  showApp(false);
}
