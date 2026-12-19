/**
 * velocidade.js — Velocidade da letra sincronizada (1×, 1,25×...).
 *
 * Quando a cantora canta mais rápido (ou mais devagar) que a gravação, a letra
 * pode andar em 1,25× (ou 0,9×...). O cronômetro conta o "tempo da letra":
 * em 1,25×, 8 s de relógio valem 10 s de letra.
 */

/** Opções que aparecem para escolher. */
export const RATES = Object.freeze([0.75, 0.9, 1, 1.1, 1.25, 1.5]);
export const DEFAULT_RATE = 1;

const MIN = 0.5;
const MAX = 2;

/** Valor salvo → uma das opções (o mais perto); qualquer coisa estranha vira 1×. */
export function normalizeRate(value) {
  if (typeof value !== 'number' || !Number.isFinite(value) || value < MIN || value > MAX) return DEFAULT_RATE;
  return RATES.reduce((best, r) => (Math.abs(r - value) < Math.abs(best - value) ? r : best), DEFAULT_RATE);
}

/** 1.25 → "1,25×". */
export function formatRate(rate) {
  return `${String(rate).replace('.', ',')}×`;
}

/**
 * Cronômetro da letra com velocidade ajustável.
 * @param {{ now?: () => number }} [opts] relógio em milissegundos (trocável nos testes)
 */
export function createClock({ now = () => performance.now() } = {}) {
  let base = 0; // tempo da letra (s) no último ponto de referência
  let startedAt = 0; // relógio (ms) nesse ponto
  let running = false;
  let rate = DEFAULT_RATE;

  const time = () => (running ? base + ((now() - startedAt) / 1000) * rate : base);

  /** Novo ponto de referência a partir do tempo atual (antes de mudar algo). */
  function rebase(t = time()) {
    base = t;
    startedAt = now();
  }

  return {
    time,
    get running() {
      return running;
    },
    get rate() {
      return rate;
    },
    start() {
      if (running) return;
      startedAt = now();
      running = true;
    },
    pause() {
      if (!running) return;
      base = time();
      running = false;
    },
    seek(t) {
      rebase(t);
    },
    reset() {
      running = false;
      base = 0;
    },
    setRate(r) {
      rebase();
      rate = normalizeRate(r);
    },
  };
}
