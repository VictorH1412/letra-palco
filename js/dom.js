/**
 * dom.js — Ajudantes para montar a interface sem innerHTML (texto do usuário nunca vira HTML).
 */
import { icon } from './icons.js';

/**
 * h('button', {class: 'btn', onclick: fn, 'aria-label': '...'}, 'Texto', outroElemento)
 * - class, text, dataset, style (objeto) e eventos (on...) têm tratamento próprio;
 * - hidden, disabled, checked, value, selected, type... viram propriedades;
 * - o resto vira atributo (aria-*, role, for...).
 */
export function h(tag, props = {}, ...children) {
  const el = document.createElement(tag);
  for (const [key, value] of Object.entries(props || {})) {
    if (value === undefined || value === null || value === false) {
      if (key in el && typeof el[key] === 'boolean') el[key] = false;
      continue;
    }
    if (key === 'class') el.className = value;
    else if (key === 'text') el.textContent = value;
    else if (key === 'dataset') Object.assign(el.dataset, value);
    else if (key === 'style' && typeof value === 'object') Object.assign(el.style, value);
    else if (key.startsWith('on') && typeof value === 'function') el.addEventListener(key.slice(2), value);
    else if (['hidden', 'disabled', 'checked', 'value', 'selected', 'type', 'name', 'id', 'htmlFor', 'tabIndex', 'open', 'required', 'multiple', 'min', 'max', 'step', 'placeholder', 'rows', 'accept'].includes(key)) el[key] = value;
    else el.setAttribute(key, value === true ? '' : String(value));
  }
  append(el, children);
  return el;
}

function append(el, children) {
  for (const c of children.flat(Infinity)) {
    if (c === null || c === undefined || c === false) continue;
    el.append(c instanceof Node ? c : document.createTextNode(String(c)));
  }
}

/** Botão com ícone e texto (o texto também é o nome acessível, a menos que haja aria-label). */
export function btn({ icon: name, label, className = 'btn btn-secondary', hideLabel = false, ...props } = {}) {
  const b = h('button', { type: 'button', class: className, ...props });
  if (name) b.append(icon(name));
  if (label) b.append(hideLabel ? h('span', { class: 'sr-only', text: label }) : h('span', { class: 'btn-label', text: label }));
  return b;
}

/** Substitui todo o conteúdo de um elemento. */
export function fill(el, ...children) {
  el.textContent = '';
  append(el, children);
  return el;
}

/* ------------------------------------------------------------- datas */

const dtf = (opts) => new Intl.DateTimeFormat('pt-BR', opts);
const DAY = dtf({ day: '2-digit' });
const MONTH = dtf({ month: 'short' });
const WEEKDAY = dtf({ weekday: 'long' });
const FULL = dtf({ day: 'numeric', month: 'long', year: 'numeric' });

/** '2026-12-20' → Date local. */
export function parseISODate(iso) {
  const m = String(iso || '').match(/^(\d{4})-(\d{2})-(\d{2})/);
  return m ? new Date(Number(m[1]), Number(m[2]) - 1, Number(m[3])) : null;
}
/** '2026-12-20' → '20/12/2026'. */
export function dateBR(iso) {
  const m = String(iso || '').match(/^(\d{4})-(\d{2})-(\d{2})/);
  return m ? `${m[3]}/${m[2]}/${m[1]}` : '';
}
/** '2026-12-20' → '20 de dezembro de 2026'. */
export function dateLong(iso) {
  const d = parseISODate(iso);
  return d ? FULL.format(d) : '';
}
export function weekday(iso) {
  const d = parseISODate(iso);
  return d ? WEEKDAY.format(d) : '';
}
/** Bloco de data (dia grande + mês) usado na agenda e no histórico. */
export function dateBadge(iso) {
  const d = parseISODate(iso);
  return h(
    'span',
    { class: 'date-badge', 'aria-hidden': 'true' },
    h('span', { class: 'date-day', text: d ? DAY.format(d) : '--' }),
    h('span', { class: 'date-month', text: d ? MONTH.format(d).replace('.', '') : '' }),
  );
}
/** Data ISO completa (updatedAt) → '10/12/2026'. */
export function stampBR(iso) {
  if (!iso) return '';
  const d = new Date(iso);
  return Number.isNaN(d.getTime()) ? '' : d.toLocaleDateString('pt-BR');
}
/** Hoje no formato '2026-12-10' (hora local). */
export function todayISO(now = new Date()) {
  const p = (n) => String(n).padStart(2, '0');
  return `${now.getFullYear()}-${p(now.getMonth() + 1)}-${p(now.getDate())}`;
}
export function timeNow(now = new Date()) {
  const p = (n) => String(n).padStart(2, '0');
  return `${p(now.getHours())}:${p(now.getMinutes())}`;
}

/** "1 música" / "3 músicas". */
export function plural(n, one, many) {
  return `${n} ${n === 1 ? one : many}`;
}

/* ------------------------------------------------------------ confirmar */

/**
 * Pergunta antes de algo que não dá para desfazer.
 * @returns {Promise<boolean>}
 */
export function confirmAction({ title, message = '', confirm = 'Confirmar', cancel = 'Cancelar', danger = false } = {}) {
  const dialog = document.getElementById('confirm-dialog');
  if (!dialog?.showModal) return Promise.resolve(window.confirm(`${title}\n${message}`));
  dialog.querySelector('#confirm-title').textContent = title;
  const msg = dialog.querySelector('#confirm-message');
  msg.textContent = message;
  msg.hidden = !message;
  const ok = dialog.querySelector('#confirm-ok');
  ok.querySelector('.btn-label').textContent = confirm;
  ok.className = danger ? 'btn btn-danger' : 'btn btn-primary';
  dialog.querySelector('#confirm-cancel').textContent = cancel;
  dialog.returnValue = '';
  dialog.showModal();
  dialog.querySelector('#confirm-cancel').focus();
  return new Promise((resolve) => {
    dialog.addEventListener('close', () => resolve(dialog.returnValue === 'ok'), { once: true });
  });
}

/** Lê um arquivo escolhido como texto. */
export function readFileText(file) {
  if (file.text) return file.text();
  return new Promise((resolve, reject) => {
    const r = new FileReader();
    r.onload = () => resolve(String(r.result));
    r.onerror = () => reject(r.error);
    r.readAsText(file);
  });
}

/** Baixa um texto como arquivo. */
export function downloadText(filename, text, type = 'application/json') {
  const blob = new Blob([text], { type: `${type};charset=utf-8` });
  const url = URL.createObjectURL(blob);
  const a = h('a', { href: url, download: filename, hidden: true });
  document.body.append(a);
  a.click();
  a.remove();
  setTimeout(() => URL.revokeObjectURL(url), 2000);
}

/** Mostra/esconde um diálogo de formulário com foco no primeiro campo. */
export function openDialog(dialog, focusSelector) {
  dialog.showModal();
  const target = focusSelector ? dialog.querySelector(focusSelector) : dialog.querySelector('input, textarea, select, button');
  target?.focus();
}
