/**
 * repertoire.js — "Meu repertório": músicas salvas NO PRÓPRIO APARELHO para o show.
 *
 * - Cada música salva guarda a letra (como veio do LRCLIB ou como foi colada),
 *   o ajuste de sincronia e o modo de leitura escolhidos para ela.
 * - Fica só no navegador do aparelho (localStorage). Não vai para servidor nenhum.
 * - Com o service worker (sw.js), as músicas salvas abrem mesmo sem internet.
 *
 * O armazenamento pode ser trocado (injeção), o que permite testar no Node.
 */

export const STORAGE_KEY = 'letra-palco:repertorio:v1';

/** localStorage, ou um armazenamento só em memória se o navegador bloquear. */
function defaultStorage() {
  try {
    const s = globalThis.localStorage;
    const probe = '__letra-palco__';
    s.setItem(probe, '1');
    s.removeItem(probe);
    return s;
  } catch {
    const mem = new Map();
    return {
      getItem: (k) => (mem.has(k) ? mem.get(k) : null),
      setItem: (k, v) => mem.set(k, String(v)),
      removeItem: (k) => mem.delete(k),
    };
  }
}

function isValid(entry) {
  return (
    entry &&
    typeof entry.key === 'string' &&
    typeof entry.title === 'string' &&
    (typeof entry.syncedLyrics === 'string' || typeof entry.plainLyrics === 'string')
  );
}

/** Chave única de uma música: "lrclib:14962324" ou "colada:xxxx". */
export function keyForLrclib(id) {
  return `lrclib:${id}`;
}

export function newPastedKey(now = Date.now(), rand = Math.random()) {
  return `colada:${now.toString(36)}${Math.floor(rand * 1e6).toString(36)}`;
}

/**
 * @param {{getItem(k:string):string|null, setItem(k:string,v:string):void}} [storage]
 */
export function createRepertoire(storage = defaultStorage()) {
  let songs = read();
  const listeners = new Set();

  function read() {
    try {
      const data = JSON.parse(storage.getItem(STORAGE_KEY) || 'null');
      return Array.isArray(data?.songs) ? data.songs.filter(isValid) : [];
    } catch {
      return [];
    }
  }

  /** Grava; devolve false se o aparelho recusar (armazenamento cheio, modo privado...). */
  function write() {
    try {
      storage.setItem(STORAGE_KEY, JSON.stringify({ version: 1, songs }));
      return true;
    } catch {
      return false;
    }
  }

  function emit() {
    for (const fn of listeners) fn(api.list());
  }

  const indexOf = (key) => songs.findIndex((s) => s.key === key);

  const api = {
    /** Cópia da lista, na ordem do show. */
    list() {
      return songs.map((s) => ({ ...s }));
    },

    get size() {
      return songs.length;
    },

    has(key) {
      return indexOf(key) !== -1;
    },

    get(key) {
      const i = indexOf(key);
      return i === -1 ? null : { ...songs[i] };
    },

    /**
     * Salva (ou atualiza, se já existir) uma música no fim do repertório.
     * @returns {{ok:boolean, added:boolean}}
     */
    add(entry) {
      const clean = {
        key: entry.key,
        source: entry.source === 'colada' ? 'colada' : 'lrclib',
        lrclibId: entry.lrclibId ?? null,
        title: String(entry.title || 'Sem título'),
        artist: String(entry.artist || ''),
        duration: Number.isFinite(entry.duration) ? entry.duration : null,
        syncedLyrics: typeof entry.syncedLyrics === 'string' && entry.syncedLyrics.trim() ? entry.syncedLyrics : null,
        plainLyrics: typeof entry.plainLyrics === 'string' && entry.plainLyrics.trim() ? entry.plainLyrics : null,
        offset: Number.isFinite(entry.offset) ? entry.offset : 0,
        mode: entry.mode === 'scroll' || entry.mode === 'synced' ? entry.mode : null,
        savedAt: entry.savedAt ?? new Date().toISOString(),
      };
      if (!isValid(clean)) return { ok: false, added: false };

      const before = songs;
      const i = indexOf(clean.key);
      const added = i === -1;
      songs = added ? [...songs, clean] : songs.map((s, j) => (j === i ? { ...s, ...clean, savedAt: s.savedAt } : s));
      if (!write()) {
        songs = before;
        return { ok: false, added: false };
      }
      emit();
      return { ok: true, added };
    },

    remove(key) {
      const before = songs;
      songs = songs.filter((s) => s.key !== key);
      if (songs.length === before.length) return false;
      if (!write()) {
        songs = before;
        return false;
      }
      emit();
      return true;
    },

    /** Sobe (-1) ou desce (+1) uma música na ordem do show. */
    move(key, dir) {
      const i = indexOf(key);
      const j = i + dir;
      if (i === -1 || j < 0 || j >= songs.length) return false;
      const next = [...songs];
      [next[i], next[j]] = [next[j], next[i]];
      const before = songs;
      songs = next;
      if (!write()) {
        songs = before;
        return false;
      }
      emit();
      return true;
    },

    /** Atualiza só alguns campos (ex.: { offset: 0.5 } ou { mode: 'scroll' }). */
    update(key, patch) {
      const i = indexOf(key);
      if (i === -1) return false;
      const allowed = {};
      if (Number.isFinite(patch.offset)) allowed.offset = patch.offset;
      if (patch.mode === 'scroll' || patch.mode === 'synced') allowed.mode = patch.mode;
      const before = songs;
      songs = songs.map((s, j) => (j === i ? { ...s, ...allowed } : s));
      if (!write()) {
        songs = before;
        return false;
      }
      emit();
      return true;
    },

    /** Música seguinte no repertório (ou null). */
    next(key) {
      const i = indexOf(key);
      return i === -1 || i + 1 >= songs.length ? null : { ...songs[i + 1] };
    },

    /** Posição (1, 2, 3...) de uma música, ou 0 se não estiver salva. */
    position(key) {
      return indexOf(key) + 1;
    },

    subscribe(fn) {
      listeners.add(fn);
      return () => listeners.delete(fn);
    },

    /** Relê do armazenamento (ex.: outra aba mudou o repertório). */
    reload() {
      songs = read();
      emit();
    },
  };

  return api;
}
