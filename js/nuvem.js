/**
 * nuvem.js — Cópia automática na nuvem (sem login).
 *
 * - Ao ligar, o app cria um código de recuperação (ex.: K7QM-3XRA-9PZD-4HTW) e mostra uma vez.
 * - Sempre que algo muda e há internet, manda a cópia para /api/nuvem (função da Netlify).
 * - Se o navegador for limpo ou o tablet trocado, "Recuperar" com o código traz tudo de volta.
 *
 * A cópia leva: repertório salvo (com letras e ajustes), preferências e Minha estrada
 * (shows, lugares e financeiro).
 */

export const CODE_ALPHABET = '23456789ABCDEFGHJKMNPQRSTUVWXYZ'; // sem 0/O, 1/I/L
export const CLOUD_KEY = 'letra-palco:nuvem:v1';
const ENDPOINT = 'api/nuvem';

/** Código novo, aleatório: 16 caracteres (≈ 79 bits), em grupos de 4. */
export function newCode(random = (arr) => crypto.getRandomValues(arr)) {
  const bytes = random(new Uint8Array(32));
  let out = '';
  for (const b of bytes) {
    if (b >= 248) continue; // 248 = 31 × 8: evita viés
    out += CODE_ALPHABET[b % 31];
    if (out.length === 16) break;
  }
  if (out.length < 16) return newCode(random);
  return formatCode(out);
}

/** " k7qm-3xra 9pzd.4htw " → "K7QM3XRA9PZD4HTW" (ou null se não for um código). */
export function normalizeCode(text) {
  const c = String(text || '')
    .toUpperCase()
    .replace(/[^0-9A-Z]/g, '');
  return c.length === 16 && [...c].every((ch) => CODE_ALPHABET.includes(ch)) ? c : null;
}

export const formatCode = (norm) => norm.match(/.{4}/g).join('-');

/** Monta a cópia. */
export function makeBackup({ repertoire = null, settings = null, estrada = null, now = new Date().toISOString() }) {
  return { app: 'Letra Palco', kind: 'nuvem', version: 1, savedAt: now, repertoire, settings, estrada };
}

/** Quantas músicas, shows e lugares a cópia tem. */
export function backupSummary(b) {
  let songs = 0;
  try {
    songs = JSON.parse(b?.repertoire || 'null')?.songs?.length || 0;
  } catch {
    songs = 0;
  }
  return { songs, shows: Object.keys(b?.estrada?.shows || {}).length, places: Object.keys(b?.estrada?.places || {}).length, savedAt: b?.savedAt || null };
}

/** Assinatura curta do conteúdo, para saber se mudou desde a última cópia. */
function hash(text) {
  let h = 2166136261;
  for (let i = 0; i < text.length; i++) {
    h ^= text.charCodeAt(i);
    h = Math.imul(h, 16777619);
  }
  return (h >>> 0).toString(36) + text.length.toString(36);
}

/**
 * @param {object} o
 * @param {typeof fetch} o.fetch
 * @param {Storage} o.storage onde guardar o código e a hora da última cópia
 * @param {() => object} o.collect monta o conteúdo atual (sem a data)
 * @param {() => boolean} o.online
 */
export function createCloud({ fetch, storage, collect, online = () => navigator.onLine !== false, endpoint = ENDPOINT }) {
  let state = { code: null, lastSavedAt: null, lastHash: null };
  try {
    state = { ...state, ...JSON.parse(storage.getItem(CLOUD_KEY) || '{}') };
  } catch {
    /* começa do zero */
  }
  const persist = () => {
    try {
      storage.setItem(CLOUD_KEY, JSON.stringify(state));
    } catch {
      /* sem espaço: tenta de novo na próxima */
    }
  };
  let saving = null;

  const api = {
    get state() {
      return { ...state };
    },
    /** Liga a cópia automática com um código novo (devolve o código para mostrar). */
    enable() {
      state = { code: newCode(), lastSavedAt: null, lastHash: null };
      persist();
      return state.code;
    },
    /** Passa a usar um código que já tem cópia (depois de recuperar). */
    useCode(code, backup = null) {
      const norm = normalizeCode(code);
      if (!norm) throw new Error('Código inválido.');
      state = { code: formatCode(norm), lastSavedAt: backup?.savedAt || null, lastHash: null };
      persist();
    },
    disable() {
      state = { code: null, lastSavedAt: null, lastHash: null };
      persist();
    },
    /**
     * Envia a cópia se algo mudou.
     * @returns {Promise<'off'|'offline'|'same'|'saved'|'error'>}
     */
    async save({ force = false } = {}) {
      if (!state.code) return 'off';
      if (!online()) return 'offline';
      if (saving) return saving;
      const run = (async () => {
        try {
          const content = collect();
          const body = JSON.stringify(content);
          const h = hash(body);
          if (!force && h === state.lastHash) return 'same';
          const full = JSON.stringify(makeBackup({ ...content }));
          const res = await fetch(endpoint, { method: 'PUT', headers: { 'Content-Type': 'application/json', 'X-Codigo': state.code }, body: full });
          if (!res.ok) return 'error';
          const out = await res.json().catch(() => ({}));
          state = { ...state, lastHash: h, lastSavedAt: out.savedAt || new Date().toISOString() };
          persist();
          return 'saved';
        } catch {
          return 'error';
        }
      })();
      // Só libera depois de terminar (mesmo quando terminou sem esperar nada).
      saving = run;
      run.finally(() => {
        if (saving === run) saving = null;
      });
      return saving;
    },
    /** Baixa a cópia de um código (não muda nada no aparelho). */
    async fetchBackup(code) {
      const norm = normalizeCode(code);
      if (!norm) throw new Error('Esse código não está completo. São 16 letras e números, como K7QM-3XRA-9PZD-4HTW.');
      let res;
      try {
        res = await fetch(endpoint, { method: 'GET', headers: { 'X-Codigo': formatCode(norm) } });
      } catch {
        throw new Error('Sem conexão com a internet. Tente de novo quando estiver conectado.');
      }
      if (res.status === 404) throw new Error('Não encontrei nenhuma cópia com esse código. Confira as letras e números.');
      if (!res.ok) throw new Error('A nuvem não respondeu agora. Tente de novo em instantes.');
      return res.json();
    },
  };
  return api;
}
