/**
 * repertoire.js — As músicas salvas NO PRÓPRIO APARELHO e os repertórios por estilo.
 *
 * - "Repertório Geral": todas as músicas salvas, na ordem do show. Não pode ser excluído.
 * - Repertórios por estilo (Modão, Sofrência...): cada um tem nome, descrição, ícone
 *   e a SUA ordem de músicas. Guardam só a chave da música: a letra, o tom, a sincronia
 *   etc. ficam num cadastro único, então mudar a letra muda em todos os repertórios.
 * - Fica só no navegador do aparelho (localStorage) e vai junto na cópia na nuvem.
 *
 * O armazenamento pode ser trocado (injeção), o que permite testar no Node.
 */
import { looksLikeLRC, parseLRC } from './lrc.js';
import { normalizeRate } from './velocidade.js';

export const STORAGE_KEY = 'letra-palco:repertorio:v1';
export const GERAL_ID = 'geral';
const GERAL_NAME = 'Repertório Geral';

/** Estilos que já vêm prontos (ids fixos: o endereço de cada um não muda). */
export const DEFAULT_LISTS = [
  { id: 'sertanejo', name: 'Sertanejo', icon: 'chapeu' },
  { id: 'modao', name: 'Modão', icon: 'viola' },
  { id: 'sofrencia', name: 'Sofrência', icon: 'copo' },
  { id: 'sertanejo-universitario', name: 'Sertanejo Universitário', icon: 'estrela' },
  { id: 'romanticas', name: 'Românticas', icon: 'coracao' },
  { id: 'animadas', name: 'Animadas', icon: 'raio' },
  { id: 'acusticas', name: 'Acústicas', icon: 'fogueira' },
  { id: 'forro', name: 'Forró', icon: 'sanfona' },
  { id: 'arrocha', name: 'Arrocha', icon: 'lua' },
  { id: 'piseiro', name: 'Piseiro', icon: 'caixa' },
];

/** Ícones que dá para escolher para um repertório. */
export const LIST_ICONS = ['disco', 'chapeu', 'viola', 'copo', 'estrela', 'coracao', 'raio', 'fogueira', 'sanfona', 'lua', 'caixa', 'microfone', 'nota', 'flor'];

/** Tons para escolher (como os músicos escrevem no Brasil). */
export const TONS = ['C', 'C#', 'D', 'Eb', 'E', 'F', 'F#', 'G', 'Ab', 'A', 'Bb', 'B', 'Cm', 'C#m', 'Dm', 'Ebm', 'Em', 'Fm', 'F#m', 'Gm', 'G#m', 'Am', 'Bbm', 'Bm'];
const TOM_RE = /^[A-G](#|b)?m?$/;

export const LIMITS = { listName: 60, listDescription: 240, songTitle: 120, artist: 120, notes: 2000 };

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

/* --------------------------------------------------------------- ajudantes */

const clip = (s, max) => String(s ?? '').trim().replace(/\s+/g, ' ').slice(0, max);
const sameName = (a, b) => a.localeCompare(b, 'pt-BR', { sensitivity: 'base' }) === 0;
const collator = new Intl.Collator('pt-BR', { sensitivity: 'base', numeric: true });

/** "Festa Junina!" → "festa-junina" (para o endereço do repertório). */
function slug(name) {
  const s = name
    .normalize('NFD')
    .replace(/[̀-ͯ]/g, '')
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/^-|-$/g, '')
    .slice(0, 40);
  return s || 'repertorio';
}

/** Duração total de uma lista de músicas: as sem duração contam pela média (ou 3:30). */
export function listDuration(songs) {
  const known = songs.map((s) => s.duration).filter((d) => Number.isFinite(d) && d > 0);
  const unknown = songs.length - known.length;
  const sum = known.reduce((a, b) => a + b, 0);
  const avg = known.length ? sum / known.length : 210;
  return { seconds: Math.round(sum + unknown * avg), approx: unknown > 0 };
}

/** 3900 → "1 h 05 min". */
export function formatTotalTime(seconds) {
  const min = Math.round((seconds || 0) / 60);
  if (min < 60) return `${min} min`;
  const h = Math.floor(min / 60);
  const m = min % 60;
  return m ? `${h} h ${String(m).padStart(2, '0')} min` : `${h} h`;
}

/** 279 → "4:39". */
export function formatSongTime(seconds) {
  if (!Number.isFinite(seconds) || seconds <= 0) return '';
  const s = Math.round(seconds);
  return `${Math.floor(s / 60)}:${String(s % 60).padStart(2, '0')}`;
}

/** "4:39" → 279; vazio → null; inválido → undefined. */
export function parseSongTime(text) {
  const t = String(text ?? '').trim();
  if (!t) return null;
  const m = t.match(/^(\d{1,2}):(\d{2})$/);
  if (!m || Number(m[2]) > 59) return undefined;
  const total = Number(m[1]) * 60 + Number(m[2]);
  return total > 0 ? total : undefined;
}

/* ------------------------------------------------------------------ leitura */

function cleanList(raw, songKeys) {
  if (!raw || typeof raw.id !== 'string' || !raw.id || raw.id === GERAL_ID) return null;
  const name = clip(raw.name, LIMITS.listName);
  if (!name) return null;
  const seen = new Set();
  const keys = (Array.isArray(raw.keys) ? raw.keys : []).filter((k) => songKeys.has(k) && !seen.has(k) && seen.add(k));
  return {
    id: raw.id,
    name,
    description: String(raw.description ?? '').trim().slice(0, LIMITS.listDescription),
    icon: LIST_ICONS.includes(raw.icon) ? raw.icon : 'disco',
    keys,
    createdAt: raw.createdAt ?? null,
  };
}

function seedLists() {
  return DEFAULT_LISTS.map((d) => ({ id: d.id, name: d.name, description: '', icon: d.icon, keys: [], createdAt: null }));
}

/**
 * @param {{getItem(k:string):string|null, setItem(k:string,v:string):void}} [storage]
 */
export function createRepertoire(storage = defaultStorage()) {
  let state = read();
  const listeners = new Set();

  function read() {
    let data = null;
    try {
      data = JSON.parse(storage.getItem(STORAGE_KEY) || 'null');
    } catch {
      data = null;
    }
    const songs = Array.isArray(data?.songs) ? data.songs.filter(isValid) : [];
    const songKeys = new Set(songs.map((s) => s.key));
    const ids = new Set();
    // Quem vem da versão antiga (sem "lists") ganha os estilos prontos.
    const lists = Array.isArray(data?.lists)
      ? data.lists.map((l) => cleanList(l, songKeys)).filter((l) => l && !ids.has(l.id) && ids.add(l.id))
      : seedLists();
    const geral = {
      name: clip(data?.geral?.name, LIMITS.listName) || GERAL_NAME,
      description: String(data?.geral?.description ?? '').trim().slice(0, LIMITS.listDescription),
    };
    return { songs, lists, geral };
  }

  /** Troca o estado e grava; se o aparelho recusar, volta como estava. */
  function commit(next) {
    try {
      storage.setItem(STORAGE_KEY, JSON.stringify({ version: 2, songs: next.songs, geral: next.geral, lists: next.lists }));
    } catch {
      return false;
    }
    state = next;
    emit();
    return true;
  }

  function emit() {
    for (const fn of listeners) fn(api.list());
  }

  const indexOf = (key) => state.songs.findIndex((s) => s.key === key);
  const findList = (id) => state.lists.find((l) => l.id === id) || null;
  const copyList = (l) => ({ ...l, keys: [...l.keys], fixed: false });
  /** Nome já usado por outro repertório? (não diferencia maiúsculas nem acentos) */
  function nameTaken(name, exceptId) {
    if (exceptId !== GERAL_ID && (sameName(name, state.geral.name) || sameName(name, GERAL_NAME))) return true;
    return state.lists.some((l) => l.id !== exceptId && sameName(l.name, name));
  }

  function uniqueId(base) {
    let id = slug(base);
    if (id === GERAL_ID) id = `${id}-2`;
    let n = 2;
    const root = id;
    while (findList(id)) id = `${root}-${n++}`;
    return id;
  }

  /** Chaves (na ordem) de um repertório; Geral = todas as músicas. */
  function keysOf(id) {
    if (id === GERAL_ID) return state.songs.map((s) => s.key);
    return findList(id)?.keys ?? null;
  }

  function withList(id, fn) {
    const list = findList(id);
    if (!list) return false;
    const updated = fn({ ...list, keys: [...list.keys] });
    if (!updated) return false;
    return commit({ ...state, lists: state.lists.map((l) => (l.id === id ? updated : l)) });
  }

  function swap(arr, i, dir) {
    const j = i + dir;
    if (i === -1 || j < 0 || j >= arr.length) return null;
    const next = [...arr];
    [next[i], next[j]] = [next[j], next[i]];
    return next;
  }

  const api = {
    /* ------------------------------ músicas (Repertório Geral) ------------------------------ */

    /** Cópia da lista, na ordem do show (Repertório Geral). */
    list() {
      return state.songs.map((s) => ({ ...s }));
    },

    get size() {
      return state.songs.length;
    },

    has(key) {
      return indexOf(key) !== -1;
    },

    get(key) {
      const i = indexOf(key);
      return i === -1 ? null : { ...state.songs[i] };
    },

    /**
     * Salva (ou atualiza, se já existir) uma música no fim do Repertório Geral.
     * Tom e observações já cadastrados não se perdem ao salvar de novo.
     * @returns {{ok:boolean, added:boolean}}
     */
    add(entry) {
      const clean = {
        key: entry.key,
        source: entry.source === 'colada' || entry.source === 'exemplo' ? entry.source : 'lrclib',
        lrclibId: entry.lrclibId ?? null,
        title: String(entry.title || 'Sem título'),
        artist: String(entry.artist || ''),
        duration: Number.isFinite(entry.duration) ? entry.duration : null,
        syncedLyrics: typeof entry.syncedLyrics === 'string' && entry.syncedLyrics.trim() ? entry.syncedLyrics : null,
        plainLyrics: typeof entry.plainLyrics === 'string' && entry.plainLyrics.trim() ? entry.plainLyrics : null,
        offset: Number.isFinite(entry.offset) ? entry.offset : 0,
        mode: entry.mode === 'scroll' || entry.mode === 'synced' ? entry.mode : null,
        rate: normalizeRate(entry.rate),
        savedAt: entry.savedAt ?? new Date().toISOString(),
      };
      if (typeof entry.tom === 'string' && (entry.tom === '' || TOM_RE.test(entry.tom))) clean.tom = entry.tom;
      if (typeof entry.notes === 'string') clean.notes = entry.notes.slice(0, LIMITS.notes);
      if (!isValid(clean)) return { ok: false, added: false };

      const i = indexOf(clean.key);
      const added = i === -1;
      const songs = added ? [...state.songs, clean] : state.songs.map((s, j) => (j === i ? { ...s, ...clean, savedAt: s.savedAt } : s));
      return commit({ ...state, songs }) ? { ok: true, added } : { ok: false, added: false };
    },

    /** Apaga a música do aparelho (sai do Geral e de todos os estilos). */
    remove(key) {
      if (indexOf(key) === -1) return false;
      return commit({
        ...state,
        songs: state.songs.filter((s) => s.key !== key),
        lists: state.lists.map((l) => (l.keys.includes(key) ? { ...l, keys: l.keys.filter((k) => k !== key) } : l)),
      });
    },

    /** Sobe (-1) ou desce (+1) uma música na ordem do Repertório Geral. */
    move(key, dir) {
      const songs = swap(state.songs, indexOf(key), dir);
      return songs ? commit({ ...state, songs }) : false;
    },

    /** Atualiza só a sincronia, o modo de leitura e a velocidade (ex.: { offset: 0.5 }, { mode: 'scroll' }, { rate: 1.25 }). */
    update(key, patch) {
      const i = indexOf(key);
      if (i === -1) return false;
      const allowed = {};
      if (Number.isFinite(patch.offset)) allowed.offset = patch.offset;
      if (patch.mode === 'scroll' || patch.mode === 'synced') allowed.mode = patch.mode;
      if (typeof patch.rate === 'number' && Number.isFinite(patch.rate)) allowed.rate = normalizeRate(patch.rate);
      return commit({ ...state, songs: state.songs.map((s, j) => (j === i ? { ...s, ...allowed } : s)) });
    },

    /**
     * Edita o cadastro da música (vale para todos os repertórios onde ela está).
     * patch: title, artist, tom, duration (segundos ou null), notes, lyrics (texto ou LRC).
     * @returns {{ok:boolean, error?:'sem-titulo'|'tom'|'duracao'|'sem-letra'|'nao-achou'|'armazenamento'}}
     */
    updateSong(key, patch = {}) {
      const i = indexOf(key);
      if (i === -1) return { ok: false, error: 'nao-achou' };
      const next = { ...state.songs[i] };
      if ('title' in patch) {
        const title = clip(patch.title, LIMITS.songTitle);
        if (!title) return { ok: false, error: 'sem-titulo' };
        next.title = title;
      }
      if ('artist' in patch) next.artist = clip(patch.artist, LIMITS.artist);
      if ('tom' in patch) {
        const tom = String(patch.tom ?? '').trim();
        if (tom && !TOM_RE.test(tom)) return { ok: false, error: 'tom' };
        next.tom = tom;
      }
      if ('duration' in patch) {
        const d = patch.duration;
        if (d !== null && !(Number.isFinite(d) && d > 0 && d < 3600)) return { ok: false, error: 'duracao' };
        next.duration = d;
      }
      if ('notes' in patch) next.notes = String(patch.notes ?? '').trim().slice(0, LIMITS.notes);
      if ('lyrics' in patch) {
        const text = String(patch.lyrics ?? '').replace(/\r\n?/g, '\n').trim();
        if (!text) return { ok: false, error: 'sem-letra' };
        const before = next.syncedLyrics ?? next.plainLyrics ?? '';
        if (text !== before.trim()) {
          const synced = looksLikeLRC(text) && parseLRC(text).synced;
          next.syncedLyrics = synced ? text : null;
          next.plainLyrics = synced ? null : text;
          next.edited = true;
        }
      }
      return commit({ ...state, songs: state.songs.map((s, j) => (j === i ? next : s)) }) ? { ok: true } : { ok: false, error: 'armazenamento' };
    },

    /** Música seguinte no Repertório Geral (ou null). */
    next(key) {
      return api.nextIn(GERAL_ID, key);
    },

    /** Posição (1, 2, 3...) de uma música no Geral, ou 0 se não estiver salva. */
    position(key) {
      return indexOf(key) + 1;
    },

    /* ------------------------------------- repertórios ------------------------------------- */

    /** Os estilos (sem o Geral), na ordem escolhida. */
    lists() {
      return state.lists.map(copyList);
    },

    /** Geral + estilos. */
    allLists() {
      return [api.getList(GERAL_ID), ...api.lists()];
    },

    /** Um repertório: {id, name, description, icon, keys, fixed}, ou null. */
    getList(id) {
      if (id === GERAL_ID) {
        return { id: GERAL_ID, name: state.geral.name, description: state.geral.description, icon: 'disco', keys: keysOf(GERAL_ID), fixed: true };
      }
      const l = findList(id);
      return l ? copyList(l) : null;
    },

    /** Músicas (cadastros completos) de um repertório, na ordem dele. */
    songsOf(id) {
      const keys = keysOf(id) ?? [];
      return keys.map((k) => api.get(k)).filter(Boolean);
    },

    sizeOf(id) {
      return keysOf(id)?.length ?? 0;
    },

    /** @returns {{ok:boolean, id?:string, error?:'sem-nome'|'nome-repetido'|'armazenamento'}} */
    createList({ name, description = '', icon = 'disco' } = {}) {
      const clean = clip(name, LIMITS.listName);
      if (!clean) return { ok: false, error: 'sem-nome' };
      if (nameTaken(clean, null)) return { ok: false, error: 'nome-repetido' };
      const list = {
        id: uniqueId(clean),
        name: clean,
        description: String(description ?? '').trim().slice(0, LIMITS.listDescription),
        icon: LIST_ICONS.includes(icon) ? icon : 'disco',
        keys: [],
        createdAt: new Date().toISOString(),
      };
      return commit({ ...state, lists: [...state.lists, list] }) ? { ok: true, id: list.id } : { ok: false, error: 'armazenamento' };
    },

    /** Renomeia / muda descrição / ícone. O id (e as músicas) continuam os mesmos. */
    updateList(id, patch = {}) {
      const isGeral = id === GERAL_ID;
      const current = isGeral ? state.geral : findList(id);
      if (!current) return { ok: false, error: 'nao-achou' };
      const next = { ...current };
      if ('name' in patch) {
        const clean = clip(patch.name, LIMITS.listName);
        if (!clean) return { ok: false, error: 'sem-nome' };
        if (nameTaken(clean, id)) return { ok: false, error: 'nome-repetido' };
        next.name = clean;
      }
      if ('description' in patch) next.description = String(patch.description ?? '').trim().slice(0, LIMITS.listDescription);
      if (!isGeral && 'icon' in patch && LIST_ICONS.includes(patch.icon)) next.icon = patch.icon;
      const ok = isGeral
        ? commit({ ...state, geral: { name: next.name, description: next.description } })
        : commit({ ...state, lists: state.lists.map((l) => (l.id === id ? next : l)) });
      return ok ? { ok: true } : { ok: false, error: 'armazenamento' };
    },

    /** Exclui um estilo (as músicas continuam no Geral). O Geral não pode ser excluído. */
    deleteList(id) {
      if (id === GERAL_ID || !findList(id)) return false;
      return commit({ ...state, lists: state.lists.filter((l) => l.id !== id) });
    },

    /** Cópia com a mesma ordem e as mesmas músicas (sem duplicar os cadastros). */
    duplicateList(id) {
      const source = api.getList(id);
      if (!source) return { ok: false, error: 'nao-achou' };
      const base = id === GERAL_ID ? 'Geral' : source.name;
      let name = `${base} (cópia)`;
      for (let n = 2; nameTaken(name, null); n++) name = `${base} (cópia ${n})`;
      const copy = {
        id: uniqueId(name),
        name: name.slice(0, LIMITS.listName),
        description: source.description,
        icon: id === GERAL_ID ? 'disco' : source.icon,
        keys: [...source.keys],
        createdAt: new Date().toISOString(),
      };
      const at = id === GERAL_ID ? 0 : state.lists.findIndex((l) => l.id === id) + 1;
      const lists = [...state.lists.slice(0, at), copy, ...state.lists.slice(at)];
      return commit({ ...state, lists }) ? { ok: true, id: copy.id } : { ok: false, error: 'armazenamento' };
    },

    /** Muda a ordem dos estilos (o Geral fica sempre primeiro). */
    moveList(id, dir) {
      const lists = swap(state.lists, state.lists.findIndex((l) => l.id === id), dir);
      return lists ? commit({ ...state, lists }) : false;
    },

    addToList(id, key) {
      if (!api.has(key)) return false;
      return withList(id, (l) => (l.keys.includes(key) ? null : { ...l, keys: [...l.keys, key] }));
    },

    /** Tira a música do estilo. No Geral, isso apaga a música do aparelho. */
    removeFromList(id, key) {
      if (id === GERAL_ID) return api.remove(key);
      return withList(id, (l) => (l.keys.includes(key) ? { ...l, keys: l.keys.filter((k) => k !== key) } : null));
    },

    moveInList(id, key, dir) {
      if (id === GERAL_ID) return api.move(key, dir);
      return withList(id, (l) => {
        const keys = swap(l.keys, l.keys.indexOf(key), dir);
        return keys ? { ...l, keys } : null;
      });
    },

    /** Ordena de A a Z por 'title' ou 'artist'. */
    sortList(id, by = 'title') {
      const field = by === 'artist' ? 'artist' : 'title';
      const compare = (a, b) => collator.compare(a[field] || '', b[field] || '') || collator.compare(a.title, b.title);
      if (id === GERAL_ID) return commit({ ...state, songs: [...state.songs].sort(compare) });
      return withList(id, (l) => ({ ...l, keys: l.keys.map((k) => state.songs[indexOf(k)]).sort(compare).map((s) => s.key) }));
    },

    /** Ids dos estilos onde a música está (na ordem dos estilos). */
    listsOf(key) {
      return state.lists.filter((l) => l.keys.includes(key)).map((l) => l.id);
    },

    /** Define de uma vez em quais estilos a música fica. */
    setMemberships(key, ids) {
      if (!api.has(key)) return false;
      const want = new Set(ids);
      const lists = state.lists.map((l) => {
        const inside = l.keys.includes(key);
        if (want.has(l.id) && !inside) return { ...l, keys: [...l.keys, key] };
        if (!want.has(l.id) && inside) return { ...l, keys: l.keys.filter((k) => k !== key) };
        return l;
      });
      return commit({ ...state, lists });
    },

    /** Música seguinte dentro de um repertório (ou null). */
    nextIn(id, key) {
      const keys = keysOf(id) ?? [];
      const i = keys.indexOf(key);
      return i === -1 || i + 1 >= keys.length ? null : api.get(keys[i + 1]);
    },

    prevIn(id, key) {
      const keys = keysOf(id) ?? [];
      const i = keys.indexOf(key);
      return i > 0 ? api.get(keys[i - 1]) : null;
    },

    /** Posição (1, 2, 3...) dentro de um repertório, ou 0. */
    positionIn(id, key) {
      return (keysOf(id) ?? []).indexOf(key) + 1;
    },

    subscribe(fn) {
      listeners.add(fn);
      return () => listeners.delete(fn);
    },

    /** Relê do armazenamento (ex.: outra aba mudou o repertório). */
    reload() {
      state = read();
      emit();
    },
  };

  return api;
}
