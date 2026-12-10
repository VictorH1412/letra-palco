/**
 * api.js — Cliente da API aberta do LRCLIB (https://lrclib.net).
 *
 * - Envia o header "Lrclib-Client" identificando o app.
 * - Confere o status HTTP antes de ler o corpo.
 * - Em 429/503 espera o tempo do header Retry-After e tenta de novo.
 * - Chama o LRCLIB direto do navegador (o LRCLIB libera CORS). Se essa chamada
 *   falhar por rede/CORS, tenta o proxy opcional em /api/lrclib (Vercel/Netlify).
 * - Nada é guardado: cada busca vai ao LRCLIB em tempo real.
 *
 * O `fetch` e o `sleep` podem ser trocados (injeção), o que permite testar tudo no Node.
 */
import { LRCLIB_BASE, LRCLIB_CLIENT, PROXY_PATH } from './config.js';

/** Erro com um "tipo" para a interface escolher a mensagem certa. */
export class LrclibError extends Error {
  /**
   * @param {'network'|'busy'|'not-found'|'http'|'invalid'} kind
   * @param {string} message
   * @param {{status?:number, retryAfterMs?:number|null, cause?:unknown}} [info]
   */
  constructor(kind, message, info = {}) {
    super(message);
    this.name = 'LrclibError';
    this.kind = kind;
    this.status = info.status ?? null;
    this.retryAfterMs = info.retryAfterMs ?? null;
    if (info.cause) this.cause = info.cause;
  }
}

/**
 * Lê o header Retry-After (segundos ou data HTTP) e devolve milissegundos.
 * @param {string|null} value
 * @param {number} [now] Date.now() (injetável nos testes)
 * @returns {number|null}
 */
export function parseRetryAfter(value, now = Date.now()) {
  if (value == null) return null;
  const trimmed = String(value).trim();
  if (trimmed === '') return null;
  if (/^\d+(\.\d+)?$/.test(trimmed)) return Math.round(Number(trimmed) * 1000);
  const date = Date.parse(trimmed);
  if (Number.isNaN(date)) return null;
  return Math.max(0, date - now);
}

/** Espera `ms` milissegundos, mas para na hora se a busca for cancelada. */
export function abortableSleep(ms, signal) {
  return new Promise((resolve, reject) => {
    if (signal?.aborted) return reject(signal.reason ?? new DOMException('Aborted', 'AbortError'));
    const timer = setTimeout(() => {
      signal?.removeEventListener('abort', onAbort);
      resolve();
    }, ms);
    function onAbort() {
      clearTimeout(timer);
      reject(signal.reason ?? new DOMException('Aborted', 'AbortError'));
    }
    signal?.addEventListener('abort', onAbort, { once: true });
  });
}

function isAbort(error) {
  return error?.name === 'AbortError';
}

/**
 * Converte um registro do LRCLIB no formato usado pelo app.
 * @param {any} r registro cru da API
 */
export function normalizeTrack(r) {
  const synced = typeof r?.syncedLyrics === 'string' && r.syncedLyrics.trim() !== '';
  const plain = typeof r?.plainLyrics === 'string' && r.plainLyrics.trim() !== '';
  return {
    id: r?.id,
    title: (r?.trackName || r?.name || 'Sem título').trim(),
    artist: (r?.artistName || '').trim(),
    album: (r?.albumName || '').trim(),
    duration: Number.isFinite(r?.duration) ? r.duration : null,
    instrumental: Boolean(r?.instrumental),
    hasSynced: synced,
    hasPlain: plain,
    syncedLyrics: synced ? r.syncedLyrics : null,
    plainLyrics: plain ? r.plainLyrics : null,
  };
}

/** Grupo de ordenação: 0 = sincronizada, 1 = só texto, 2 = instrumental/sem letra. */
function rank(track) {
  if (track.instrumental || (!track.hasSynced && !track.hasPlain)) return 2;
  return track.hasSynced ? 0 : 1;
}

/**
 * Ordena (sincronizadas primeiro, mantendo a relevância do LRCLIB dentro de cada grupo)
 * e remove versões repetidas (mesmo título, artista, duração e tipo de letra).
 * @param {ReturnType<typeof normalizeTrack>[]} tracks
 */
export function sortAndDedupe(tracks) {
  const seen = new Set();
  const unique = [];
  for (const t of tracks) {
    const key = [
      t.title.toLocaleLowerCase('pt-BR'),
      t.artist.toLocaleLowerCase('pt-BR'),
      t.duration == null ? '?' : Math.round(t.duration),
      rank(t),
    ].join('|');
    if (seen.has(key)) continue;
    seen.add(key);
    unique.push(t);
  }
  return unique
    .map((t, i) => ({ t, i }))
    .sort((a, b) => rank(a.t) - rank(b.t) || a.i - b.i)
    .map(({ t }) => t);
}

/**
 * Cria o cliente.
 * @param {object} [options]
 * @param {typeof fetch} [options.fetchImpl]
 * @param {(ms:number, signal?:AbortSignal)=>Promise<void>} [options.sleep]
 * @param {string} [options.base] endereço da API
 * @param {string|null} [options.proxyPath] caminho do proxy; null desliga
 * @param {number} [options.maxRetries] novas tentativas em 429/503
 * @param {number} [options.maxWaitMs] espera máxima aceitável por tentativa
 * @param {(ms:number)=>void} [options.onWait] avisa a interface que vai esperar
 */
export function createLrclibClient(options = {}) {
  const {
    fetchImpl = (...args) => globalThis.fetch(...args),
    sleep = abortableSleep,
    base = LRCLIB_BASE,
    proxyPath = PROXY_PATH,
    maxRetries = 2,
    maxWaitMs = 10_000,
    onWait = () => {},
  } = options;

  /** 'direct' até a chamada direta falhar por rede; aí passa a usar o proxy. */
  let route = 'direct';

  function buildUrl(useProxy, endpoint, params) {
    if (useProxy) {
      const qs = new URLSearchParams({ endpoint, ...params });
      return `${proxyPath}?${qs}`;
    }
    if (endpoint === 'search') return `${base}/search?${new URLSearchParams({ q: params.q })}`;
    return `${base}/get/${encodeURIComponent(params.id)}`;
  }

  /** Uma chamada HTTP com novas tentativas em 429/503. */
  async function fetchWithRetry(url, signal, viaProxy) {
    for (let attempt = 0; ; attempt++) {
      const response = await fetchImpl(url, {
        method: 'GET',
        headers: { Accept: 'application/json', 'Lrclib-Client': LRCLIB_CLIENT },
        signal,
      });

      // Proxy ausente (ex.: GitHub Pages devolve a página 404 do site).
      if (viaProxy && !response.headers.get('X-Letra-Palco-Proxy')) {
        throw new LrclibError('network', 'Proxy indisponível', { status: response.status });
      }

      if (response.status === 429 || response.status === 503) {
        const waitMs = parseRetryAfter(response.headers.get('Retry-After')) ?? 1000 * 2 ** attempt;
        if (attempt >= maxRetries || waitMs > maxWaitMs) {
          throw new LrclibError('busy', 'O LRCLIB está ocupado no momento.', {
            status: response.status,
            retryAfterMs: waitMs,
          });
        }
        onWait(waitMs);
        await sleep(waitMs, signal);
        continue;
      }

      // Confere o status ANTES de ler o corpo.
      if (!response.ok) {
        let message = `Erro ${response.status}`;
        try {
          const body = await response.json();
          if (body?.message) message = body.message;
        } catch {
          /* corpo não é JSON: fica a mensagem genérica */
        }
        const kind = response.status === 404 ? 'not-found' : 'http';
        throw new LrclibError(kind, message, { status: response.status });
      }

      try {
        return await response.json();
      } catch (cause) {
        throw new LrclibError('invalid', 'Resposta inesperada do LRCLIB.', { cause });
      }
    }
  }

  /** Decide entre chamada direta e proxy. */
  async function request(endpoint, params, { signal } = {}) {
    if (route === 'direct') {
      try {
        return await fetchWithRetry(buildUrl(false, endpoint, params), signal, false);
      } catch (error) {
        if (isAbort(error) || error instanceof LrclibError || !proxyPath) {
          throw wrapNetwork(error);
        }
        // TypeError = falha de rede ou CORS. Tenta o proxy uma vez.
        try {
          const data = await fetchWithRetry(buildUrl(true, endpoint, params), signal, true);
          route = 'proxy';
          return data;
        } catch (proxyError) {
          if (isAbort(proxyError)) throw proxyError;
          if (proxyError instanceof LrclibError && proxyError.kind !== 'network') throw proxyError;
          throw wrapNetwork(error); // mostra o erro original da chamada direta
        }
      }
    }
    try {
      return await fetchWithRetry(buildUrl(true, endpoint, params), signal, true);
    } catch (error) {
      throw wrapNetwork(error);
    }
  }

  function wrapNetwork(error) {
    if (isAbort(error) || error instanceof LrclibError) return error;
    return new LrclibError('network', 'Sem conexão com o LRCLIB.', { cause: error });
  }

  return {
    /** Rota em uso ('direct' ou 'proxy'), para diagnóstico. */
    get route() {
      return route;
    },

    /**
     * Busca músicas por nome e/ou artista.
     * @param {string} query
     * @param {{signal?:AbortSignal}} [opts]
     */
    async search(query, opts) {
      const q = String(query ?? '').trim();
      if (q === '') return [];
      const data = await request('search', { q }, opts);
      if (!Array.isArray(data)) throw new LrclibError('invalid', 'Resposta inesperada do LRCLIB.');
      return sortAndDedupe(data.map(normalizeTrack));
    },

    /**
     * Pega a letra de uma música pelo id do LRCLIB.
     * @param {number|string} id
     * @param {{signal?:AbortSignal}} [opts]
     */
    async getLyrics(id, opts) {
      if (!/^\d+$/.test(String(id))) throw new LrclibError('invalid', 'Identificador inválido.');
      const data = await request('get', { id: String(id) }, opts);
      if (!data || typeof data !== 'object') throw new LrclibError('invalid', 'Resposta inesperada do LRCLIB.');
      return normalizeTrack(data);
    },
  };
}
