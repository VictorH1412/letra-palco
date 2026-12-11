/**
 * tocadas.js — Músicas que já foram tocadas no show de hoje.
 *
 * - A música é marcada sozinha quando a Amanda aperta Iniciar (ou Rolar) no palco;
 *   dá para marcar/desmarcar na mão e limpar tudo.
 * - Vale para todos os repertórios (tocou no Modão, aparece tocada no Geral também).
 * - As marcas somem sozinhas EXPIRE_HOURS horas depois da última música marcada,
 *   então o show seguinte começa limpo mesmo que ninguém lembre de limpar.
 */

export const STORAGE_KEY = 'letra-palco:tocadas:v1';
export const EXPIRE_HOURS = 12;

export function createPlayed({ storage = globalThis.localStorage, now = () => Date.now() } = {}) {
  let marks = read(); // { chave: horário em ms }
  const listeners = new Set();

  function read() {
    try {
      const data = JSON.parse(storage?.getItem(STORAGE_KEY) || 'null');
      const out = {};
      for (const [k, t] of Object.entries(data?.marks || {})) if (Number.isFinite(t)) out[k] = t;
      return out;
    } catch {
      return {};
    }
  }

  function write() {
    try {
      if (Object.keys(marks).length) storage?.setItem(STORAGE_KEY, JSON.stringify({ marks }));
      else storage?.removeItem?.(STORAGE_KEY);
    } catch {
      /* sem armazenamento: as marcas ficam só enquanto o app estiver aberto */
    }
  }

  /** O show acabou (passou do prazo desde a última marca)? Então zera. */
  function expire() {
    const times = Object.values(marks);
    if (!times.length) return;
    if (now() - Math.max(...times) > EXPIRE_HOURS * 3600 * 1000) {
      marks = {};
      write();
    }
  }

  function changed() {
    write();
    for (const fn of listeners) fn();
  }

  return {
    has(key) {
      expire();
      return key in marks;
    },
    get size() {
      expire();
      return Object.keys(marks).length;
    },
    /** Quantas destas chaves já foram tocadas. */
    countIn(keys) {
      expire();
      return keys.filter((k) => k in marks).length;
    },
    mark(key) {
      expire();
      if (key in marks) return false;
      marks = { ...marks, [key]: now() };
      changed();
      return true;
    },
    unmark(key) {
      expire();
      if (!(key in marks)) return false;
      const { [key]: _, ...rest } = marks;
      marks = rest;
      changed();
      return true;
    },
    clear() {
      expire();
      if (!Object.keys(marks).length) return false;
      marks = {};
      changed();
      return true;
    },
    subscribe(fn) {
      listeners.add(fn);
      return () => listeners.delete(fn);
    },
    /** Outra aba mudou as marcas. */
    reload() {
      marks = read();
      for (const fn of listeners) fn();
    },
  };
}
