/**
 * settings.js — Preferências de leitura (tamanho da letra, espaçamento, tema...).
 * Ficam só no próprio aparelho (localStorage). Nenhuma letra é guardada aqui.
 */

const STORAGE_KEY = 'letra-palco:ajustes:v1';

/** Passos possíveis para adiantar/atrasar a sincronia (segundos). */
export const SYNC_STEPS = Object.freeze([0.1, 0.25, 0.5, 1, 2, 5]);

export const LIMITS = Object.freeze({
  fontSize: { min: 28, max: 96, step: 2, buttonStep: 4 },
  spacing: { min: 0.5, max: 3, step: 0.25 },
  speed: { min: 4, max: 60, step: 2 },
});

function defaults() {
  // Celular (em pé ou deitado) começa com letra menor; tablet e notebook, maior.
  const narrow = typeof window !== 'undefined' && Math.min(window.innerWidth, window.innerHeight) < 600;
  return {
    fontSize: narrow ? 40 : 56,
    spacing: 1,
    align: 'start',
    theme: 'dark',
    dyslexicFont: false,
    reduceMotion: null, // null = segue a preferência do sistema
    shortcuts: true,
    speed: 16, // linhas por minuto na rolagem livre
    animation: 'line', // 'line' = linha por linha | 'word' = palavra por palavra
    syncStep: 0.5, // passo do ajuste de sincronia (segundos)
  };
}

export function clamp(value, { min, max }) {
  return Math.min(max, Math.max(min, value));
}

/** Arredonda para o passo mais próximo (evita 1.2500000001). */
export function snap(value, { step, min }) {
  return Math.round((value - min) / step) * step + min;
}

export function loadSettings() {
  const base = defaults();
  let saved = {};
  try {
    saved = JSON.parse(localStorage.getItem(STORAGE_KEY) || '{}') || {};
  } catch {
    saved = {};
  }
  const s = { ...base, ...saved };
  s.fontSize = clamp(Number(s.fontSize) || base.fontSize, LIMITS.fontSize);
  s.spacing = clamp(Number(s.spacing) || base.spacing, LIMITS.spacing);
  s.speed = clamp(Number(s.speed) || base.speed, LIMITS.speed);
  s.align = s.align === 'center' ? 'center' : 'start';
  s.theme = s.theme === 'light' ? 'light' : 'dark';
  s.dyslexicFont = Boolean(s.dyslexicFont);
  s.shortcuts = s.shortcuts !== false;
  s.reduceMotion = typeof s.reduceMotion === 'boolean' ? s.reduceMotion : null;
  s.animation = s.animation === 'word' ? 'word' : 'line';
  s.syncStep = SYNC_STEPS.includes(Number(s.syncStep)) ? Number(s.syncStep) : base.syncStep;
  return s;
}

export function saveSettings(s) {
  try {
    localStorage.setItem(STORAGE_KEY, JSON.stringify(s));
  } catch {
    /* modo privado ou armazenamento cheio: as preferências valem só nesta visita */
  }
}

/** Sistema pede menos movimento? */
export function systemPrefersReducedMotion() {
  return typeof matchMedia === 'function' && matchMedia('(prefers-reduced-motion: reduce)').matches;
}

export function effectiveReduceMotion(s) {
  return s.reduceMotion ?? systemPrefersReducedMotion();
}

/** Aplica as preferências na página (atributos no <html> e variáveis CSS). */
export function applySettings(s) {
  const root = document.documentElement;
  root.dataset.theme = s.theme;
  root.dataset.align = s.align;
  root.dataset.motion = effectiveReduceMotion(s) ? 'reduce' : 'full';
  if (s.dyslexicFont) root.dataset.font = 'dyslexic';
  else delete root.dataset.font;
  root.style.setProperty('--lyric-size', `${s.fontSize}px`);
  root.style.setProperty('--lyric-gap', String(s.spacing));
  const meta = document.querySelector('meta[name="theme-color"]');
  if (meta) meta.content = s.theme === 'light' ? '#ffffff' : '#000000';
}
