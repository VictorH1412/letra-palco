/**
 * ui.js — Pequenos utilitários de interface: seletor, aviso visível e anúncio para leitor de tela.
 */

export const $ = (selector, root = document) => root.querySelector(selector);
export const $$ = (selector, root = document) => [...root.querySelectorAll(selector)];

let toastTimer = 0;

/**
 * Mostra um aviso rápido na tela (também é lido pelo leitor de tela, pois o aviso tem role="status").
 * @param {string} message
 * @param {number} [ms]
 */
export function toast(message, ms = 2200) {
  const el = $('#toast');
  if (!el) return;
  clearTimeout(toastTimer);
  el.textContent = message;
  el.hidden = false;
  toastTimer = setTimeout(() => {
    el.hidden = true;
  }, ms);
}

/**
 * Anuncia algo só para leitores de tela (sem aviso visual).
 * @param {string} message
 */
export function announce(message) {
  const el = $('#announcer');
  if (!el) return;
  el.textContent = '';
  // Um pequeno atraso garante que a mesma frase seja anunciada de novo.
  setTimeout(() => {
    el.textContent = message;
  }, 60);
}

/** Diz se o foco está num campo onde as teclas devem funcionar normalmente. */
export function isEditable(target) {
  if (!(target instanceof Element)) return false;
  return Boolean(target.closest('input, textarea, select, [contenteditable=""], [contenteditable="true"]'));
}

/** Formata número no padrão brasileiro: 1.5 → "1,5". */
export function decimal(n, digits = 1) {
  return n.toFixed(digits).replace('.', ',');
}
