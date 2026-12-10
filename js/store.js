/**
 * store.js — Base de dados local do Letra Palco (tudo fica no aparelho, funciona sem internet).
 *
 * Coleções (cada item tem id, createdAt e updatedAt):
 *   songs            músicas (letra + dados extras + ajustes de sincronia por música)
 *   setlists         repertórios (lista ordenada de ids de músicas)
 *   shows            apresentações: agendadas (agenda) e realizadas (histórico)
 *   categories       categorias musicais (personalizáveis)
 *   phrases          frases de boas-vindas
 *   phraseCategories categorias das frases
 *   places           lugares onde ela canta (bar, casa de show, evento...), com cidade/UF
 *   musicians        músicos que tocam com ela (nome, função, cachê de costume)
 * Outros campos: mainSetlistId, achievements, session (apresentação em andamento), lastPhraseId.
 *
 * Salvamento: em memória na hora; no IndexedDB logo em seguida (reserva: localStorage).
 * Exclusões viram "lápides" (tombstones), para que uma aba ou backup antigo não ressuscite o que foi apagado.
 * Conflito entre abas ou na importação: em cada item vale a versão mais recente (updatedAt).
 */
import { DEFAULT_PHRASES, DEFAULT_PHRASE_CATEGORIES } from './phrases.js';

export const DATA_VERSION = 2;
export const LEGACY_REPERTOIRE_KEY = 'letra-palco:repertorio:v1';
export const COLLECTIONS = ['songs', 'setlists', 'shows', 'categories', 'phrases', 'phraseCategories', 'places', 'musicians'];

export const DEFAULT_CATEGORIES = [
  'Sertanejo universitário',
  'Sertanejo raiz',
  'Modão',
  'Sofrência',
  'Românticas',
  'Animadas',
  'Acústicas',
  'Autorais',
  'Outros',
];

/** "Sertanejo raiz" → "sertanejo-raiz" (ids estáveis entre aparelhos). */
export function slug(text) {
  return String(text)
    .normalize('NFD')
    .replace(/[̀-ͯ]/g, '')
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/^-|-$/g, '');
}

/** Texto para comparar sem acentos nem maiúsculas. */
export function fold(text) {
  return String(text ?? '')
    .normalize('NFD')
    .replace(/[̀-ͯ]/g, '')
    .toLowerCase()
    .replace(/\s+/g, ' ')
    .trim();
}

const time = (iso) => (iso ? Date.parse(iso) || 0 : 0);
const clone = (v) => (v == null ? v : JSON.parse(JSON.stringify(v)));

function defaultUid(prefix) {
  const rand = globalThis.crypto?.randomUUID?.() ?? `${Date.now().toString(36)}${Math.random().toString(36).slice(2, 10)}`;
  return `${prefix}-${rand.replace(/-/g, '').slice(0, 12)}`;
}

/* ------------------------------------------------------------------ dados */

export function emptyData(now) {
  const data = {
    version: DATA_VERSION,
    meta: { createdAt: now, updatedAt: now, rev: 0, migratedV1: false },
    ...Object.fromEntries(COLLECTIONS.map((c) => [c, {}])),
    mainSetlistId: null,
    achievements: {},
    session: null,
    lastPhraseId: null,
    tombstones: Object.fromEntries(COLLECTIONS.map((c) => [c, {}])),
  };
  seedDefaults(data, now);
  return data;
}

/**
 * Data fixa dos itens padrão: qualquer edição da usuária é mais recente que ela,
 * então juntar dados (importação, outra aba) nunca desfaz uma edição ou exclusão.
 */
export const SEED_TIME = '2026-01-01T00:00:00.000Z';

/** Categorias e frases padrão (ids fixos: não duplicam ao juntar dados de dois aparelhos). */
function seedDefaults(data, _now) {
  const now = SEED_TIME;
  for (const name of DEFAULT_CATEGORIES) {
    const id = `cat-${slug(name)}`;
    if (!data.categories[id] && !data.tombstones.categories[id]) {
      data.categories[id] = { id, name, builtin: true, createdAt: now, updatedAt: now };
    }
  }
  for (const c of DEFAULT_PHRASE_CATEGORIES) {
    if (!data.phraseCategories[c.id] && !data.tombstones.phraseCategories[c.id]) {
      data.phraseCategories[c.id] = { ...c, builtin: true, createdAt: now, updatedAt: now };
    }
  }
  for (const p of DEFAULT_PHRASES) {
    if (!data.phrases[p.id] && !data.tombstones.phrases[p.id]) {
      data.phrases[p.id] = { ...p, active: true, builtin: true, createdAt: now, updatedAt: now };
    }
  }
}

/** Completa uma música com todos os campos (os extras são opcionais). */
export function normalizeSong(input, now) {
  const s = input || {};
  const synced = typeof s.syncedLyrics === 'string' && s.syncedLyrics.trim() ? s.syncedLyrics : null;
  const plain = typeof s.plainLyrics === 'string' && s.plainLyrics.trim() ? s.plainLyrics : null;
  const duration = Number(s.duration);
  return {
    id: String(s.id),
    source: s.source === 'lrclib' ? 'lrclib' : s.source === 'colada' ? 'colada' : 'manual',
    lrclibId: s.lrclibId ?? null,
    title: String(s.title || 'Sem título').trim(),
    artist: String(s.artist || '').trim(),
    syncedLyrics: synced,
    plainLyrics: plain,
    key: String(s.key || '').trim(),
    duration: Number.isFinite(duration) && duration > 0 ? Math.round(duration) : null,
    style: String(s.style || '').trim(),
    category: s.category || null,
    notes: String(s.notes || ''),
    reminders: String(s.reminders || ''),
    favorite: Boolean(s.favorite),
    offset: Number.isFinite(s.offset) ? s.offset : 0,
    mode: s.mode === 'scroll' || s.mode === 'synced' ? s.mode : null,
    animation: s.animation === 'word' || s.animation === 'line' ? s.animation : null,
    speed: Number.isFinite(s.speed) ? s.speed : null,
    createdAt: s.createdAt || s.savedAt || now,
    updatedAt: s.updatedAt || s.savedAt || now,
  };
}

/** Garante a forma atual dos dados (versões antigas ou backups incompletos). */
export function upgradeData(raw, now, { prune = true } = {}) {
  const data = emptyData(now);
  if (!raw || typeof raw !== 'object') return data;
  data.meta = { ...data.meta, ...(raw.meta || {}) };
  for (const c of COLLECTIONS) {
    data.tombstones[c] = { ...(raw.tombstones?.[c] || {}) };
    const src = raw[c];
    if (src && typeof src === 'object') {
      for (const [id, item] of Object.entries(src)) {
        if (!item || typeof item !== 'object') continue;
        data[c][id] = c === 'songs' ? normalizeSong({ ...item, id }, now) : { ...item, id };
      }
    }
  }
  for (const sl of Object.values(data.setlists)) {
    sl.songIds = Array.isArray(sl.songIds) ? sl.songIds.filter((id) => !prune || data.songs[id]) : [];
    sl.description = sl.description || '';
  }
  data.mainSetlistId = data.setlists[raw.mainSetlistId] ? raw.mainSetlistId : null;
  data.achievements = { ...(raw.achievements || {}) };
  data.session = raw.session && data.setlists[raw.session.setlistId] ? raw.session : null;
  data.lastPhraseId = raw.lastPhraseId ?? null;
  data.version = DATA_VERSION;
  seedDefaults(data, now);
  return data;
}

/**
 * Migra o "Meu repertório" da versão anterior (uma lista só) sem apagar nada:
 * cada música vira uma música da biblioteca e a lista vira o "Repertório principal".
 */
export function migrateLegacyRepertoire(data, legacyJson, now) {
  // Sem repertório antigo para trazer, não marca nada (a migração pode acontecer depois).
  if (data.meta.migratedV1 || legacyJson == null) return 0;
  data.meta.migratedV1 = true;
  let legacy;
  try {
    legacy = JSON.parse(legacyJson || 'null');
  } catch {
    return 0;
  }
  const entries = Array.isArray(legacy?.songs) ? legacy.songs : [];
  const ids = [];
  for (const e of entries) {
    if (!e?.key || (!e.syncedLyrics && !e.plainLyrics)) continue;
    if (!data.songs[e.key]) data.songs[e.key] = normalizeSong({ ...e, id: e.key }, now);
    ids.push(e.key);
  }
  if (ids.length) {
    const id = 'rep-principal';
    if (!data.setlists[id]) {
      data.setlists[id] = {
        id,
        name: 'Repertório principal',
        description: 'Trazido do repertório que já estava salvo neste aparelho.',
        songIds: ids,
        createdAt: now,
        updatedAt: now,
      };
    }
    if (!data.mainSetlistId) data.mainSetlistId = id;
  }
  return ids.length;
}

/* ------------------------------------------------------- juntar dados (merge) */

/**
 * Junta duas versões dos dados sem perder informação:
 * - itens que só existem de um lado entram;
 * - itens dos dois lados: fica o de updatedAt mais recente;
 * - lápides (exclusões) mais recentes que o item removem o item.
 * @returns {{data: object, summary: {added:number, updated:number, removed:number, unchanged:number}}}
 */
export function mergeData(base, incoming, now = new Date().toISOString()) {
  const a = upgradeData(base, now, { prune: false });
  const b = upgradeData(incoming, now, { prune: false });
  const out = clone(a);
  const summary = { added: 0, updated: 0, removed: 0, unchanged: 0 };

  for (const c of COLLECTIONS) {
    const tombs = { ...a.tombstones[c] };
    for (const [id, at] of Object.entries(b.tombstones[c])) if (time(at) > time(tombs[id])) tombs[id] = at;
    out.tombstones[c] = tombs;
    const ids = new Set([...Object.keys(a[c]), ...Object.keys(b[c])]);
    for (const id of ids) {
      const x = a[c][id];
      const y = b[c][id];
      let pick = x;
      if (!x) {
        pick = y;
        summary.added++;
      } else if (y) {
        if (time(y.updatedAt) > time(x.updatedAt) && JSON.stringify(x) !== JSON.stringify(y)) {
          pick = y;
          summary.updated++;
        } else summary.unchanged++;
      }
      if (tombs[id] && time(tombs[id]) >= time(pick.updatedAt)) {
        if (out[c][id]) summary.removed++;
        if (!x) summary.added--;
        delete out[c][id];
        continue;
      }
      out[c][id] = clone(pick);
    }
  }
  for (const sl of Object.values(out.setlists)) sl.songIds = [...new Set(sl.songIds)].filter((id) => out.songs[id]);

  const newer = time(b.meta.updatedAt) > time(a.meta.updatedAt) ? b : a;
  out.mainSetlistId = out.setlists[newer.mainSetlistId] ? newer.mainSetlistId : out.setlists[a.mainSetlistId] ? a.mainSetlistId : null;
  out.session = newer.session && out.setlists[newer.session.setlistId] ? clone(newer.session) : null;
  out.lastPhraseId = newer.lastPhraseId;
  out.achievements = { ...a.achievements };
  for (const [id, at] of Object.entries(b.achievements)) {
    if (!out.achievements[id] || time(at) < time(out.achievements[id])) out.achievements[id] = at;
  }
  out.meta.updatedAt = time(b.meta.updatedAt) > time(a.meta.updatedAt) ? b.meta.updatedAt : a.meta.updatedAt;
  out.meta.rev = Math.max(a.meta.rev || 0, b.meta.rev || 0);
  out.meta.migratedV1 = a.meta.migratedV1 || b.meta.migratedV1;
  return { data: out, summary };
}

/* ----------------------------------------------------------- armazenamento */

export function memoryAdapter(initial = null) {
  let saved = initial ? clone(initial) : null;
  return {
    kind: 'memória',
    async load() {
      return clone(saved);
    },
    async save(data) {
      saved = clone(data);
    },
  };
}

export function localStorageAdapter(key = 'letra-palco:dados:v2', storage = globalThis.localStorage) {
  return {
    kind: 'localStorage',
    async load() {
      const raw = storage.getItem(key);
      return raw ? JSON.parse(raw) : null;
    },
    async save(data) {
      storage.setItem(key, JSON.stringify(data));
    },
  };
}

export function indexedDbAdapter(dbName = 'letra-palco', storeName = 'dados', key = 'principal') {
  let dbPromise = null;
  function open() {
    if (!dbPromise) {
      dbPromise = new Promise((resolve, reject) => {
        const req = indexedDB.open(dbName, 1);
        req.onupgradeneeded = () => {
          const db = req.result;
          if (!db.objectStoreNames.contains(storeName)) db.createObjectStore(storeName);
          if (!db.objectStoreNames.contains('imagens')) db.createObjectStore('imagens');
        };
        req.onsuccess = () => resolve(req.result);
        req.onerror = () => reject(req.error);
      });
    }
    return dbPromise;
  }
  function run(mode, fn) {
    return open().then(
      (db) =>
        new Promise((resolve, reject) => {
          const tx = db.transaction(storeName, mode);
          const req = fn(tx.objectStore(storeName));
          tx.oncomplete = () => resolve(req?.result);
          tx.onerror = () => reject(tx.error);
          tx.onabort = () => reject(tx.error);
        }),
    );
  }
  return {
    kind: 'IndexedDB',
    open,
    load: () => run('readonly', (s) => s.get(key)).then((v) => v ?? null),
    save: (data) => run('readwrite', (s) => s.put(data, key)),
  };
}

/** Melhor armazenamento disponível: IndexedDB → localStorage → memória. */
export async function createBrowserAdapter() {
  try {
    if (globalThis.indexedDB) {
      const idb = indexedDbAdapter();
      await idb.open();
      return idb;
    }
  } catch {
    /* modo privado antigo ou bloqueado: tenta o próximo */
  }
  try {
    globalThis.localStorage.setItem('__lp__', '1');
    globalThis.localStorage.removeItem('__lp__');
    return localStorageAdapter();
  } catch {
    return memoryAdapter();
  }
}

/* ------------------------------------------------------------------ loja */

/**
 * @param {object} opts
 * @param {{load():Promise<any>, save(d):Promise<void>}} opts.adapter
 * @param {() => string} [opts.now] relógio ISO (injetável nos testes)
 * @param {(prefix:string)=>string} [opts.uid]
 * @param {BroadcastChannel|null} [opts.channel] avisa outras abas
 * @param {number} [opts.saveDelay]
 */
export function createStore({ adapter, now = () => new Date().toISOString(), uid = defaultUid, channel = null, saveDelay = 120 } = {}) {
  let data = emptyData(now());
  let baseRev = 0;
  let dirty = false;
  let timer = 0;
  let saving = Promise.resolve();
  let lastError = null;
  const listeners = new Set();

  function emit(reason) {
    for (const fn of listeners) fn(reason);
  }

  function scheduleSave() {
    dirty = true;
    clearTimeout(timer);
    timer = setTimeout(() => {
      flush();
    }, saveDelay);
  }

  /** Grava agora. Se outra aba gravou antes, junta as duas versões (vale a mais recente de cada item). */
  function flush() {
    clearTimeout(timer);
    if (!dirty) return saving;
    dirty = false;
    saving = saving
      .then(async () => {
        const current = upgradeOrNull(await adapter.load());
        if (current && (current.meta.rev || 0) > baseRev) {
          data = mergeData(current, data, now()).data;
          emit('merge');
        }
        data.meta.rev = Math.max(current?.meta.rev || 0, data.meta.rev || 0) + 1;
        await adapter.save(data);
        baseRev = data.meta.rev;
        lastError = null;
        channel?.postMessage({ type: 'saved', rev: baseRev });
      })
      .catch((error) => {
        lastError = error;
        dirty = true;
        emit('save-error');
      });
    return saving;
  }

  function upgradeOrNull(raw) {
    return raw ? upgradeData(raw, now()) : null;
  }

  /** Aplica uma mudança e agenda o salvamento. */
  function commit(reason, mutate) {
    const result = mutate(data);
    data.meta.updatedAt = now();
    scheduleSave();
    emit(reason);
    return result;
  }

  function tomb(collection, id) {
    data.tombstones[collection][id] = now();
  }

  function touch(item) {
    item.updatedAt = now();
    return item;
  }

  channel?.addEventListener?.('message', async (event) => {
    if (event.data?.type !== 'saved' || event.data.rev <= baseRev) return;
    const current = upgradeOrNull(await adapter.load());
    if (!current) return;
    data = dirty ? mergeData(current, data, now()).data : current;
    baseRev = current.meta.rev || 0;
    emit('external');
  });

  const api = {
    /** Carrega do aparelho (e migra o repertório da versão anterior, se houver). */
    async load({ legacyRepertoire = null } = {}) {
      const raw = await adapter.load();
      const t = now();
      data = raw ? upgradeData(raw, t) : emptyData(t);
      baseRev = data.meta.rev || 0;
      const migrated = migrateLegacyRepertoire(data, legacyRepertoire, t);
      if (!raw || migrated) {
        dirty = true;
        await flush();
      }
      emit('load');
      return { migrated };
    },
    flush,
    get error() {
      return lastError;
    },
    get storageKind() {
      return adapter.kind || 'desconhecido';
    },
    subscribe(fn) {
      listeners.add(fn);
      return () => listeners.delete(fn);
    },
    /** Cópia completa (backup/estatísticas). */
    snapshot() {
      return clone(data);
    },
    /** Leitura direta (não altere o objeto). */
    get data() {
      return data;
    },

    /* ------------------------------ músicas ------------------------------ */
    songs() {
      return Object.values(data.songs).sort((x, y) => x.title.localeCompare(y.title, 'pt-BR'));
    },
    song(id) {
      return data.songs[id] || null;
    },
    /** Cria ou atualiza (mantém createdAt e os campos não enviados). */
    saveSong(input) {
      return commit('songs', (d) => {
        const id = input.id || uid('mus');
        const prev = d.songs[id];
        const t = now();
        d.songs[id] = normalizeSong({ ...(prev || {}), ...input, id, createdAt: prev?.createdAt || input.createdAt || t, updatedAt: t }, t);
        delete d.tombstones.songs[id];
        return id;
      });
    },
    updateSong(id, patch) {
      if (!data.songs[id]) return false;
      return commit('songs', (d) => {
        const t = now();
        d.songs[id] = normalizeSong({ ...d.songs[id], ...patch, id, updatedAt: t }, t);
        return true;
      });
    },
    toggleFavorite(id) {
      const s = data.songs[id];
      if (!s) return false;
      api.updateSong(id, { favorite: !s.favorite });
      return data.songs[id].favorite;
    },
    /** Exclui a música e a tira de todos os repertórios. */
    deleteSong(id) {
      if (!data.songs[id]) return false;
      return commit('songs', (d) => {
        delete d.songs[id];
        tomb('songs', id);
        for (const sl of Object.values(d.setlists)) {
          if (sl.songIds.includes(id)) {
            sl.songIds = sl.songIds.filter((x) => x !== id);
            touch(sl);
          }
        }
        return true;
      });
    },
    /** Em quais repertórios a música está. */
    setlistsWithSong(id) {
      return Object.values(data.setlists).filter((sl) => sl.songIds.includes(id));
    },

    /* ---------------------------- repertórios ---------------------------- */
    setlists() {
      return Object.values(data.setlists).sort((x, y) => {
        if (x.id === data.mainSetlistId) return -1;
        if (y.id === data.mainSetlistId) return 1;
        return time(y.updatedAt) - time(x.updatedAt);
      });
    },
    setlist(id) {
      return data.setlists[id] || null;
    },
    get mainSetlistId() {
      return data.mainSetlistId;
    },
    createSetlist({ name, description = '', songIds = [] }) {
      return commit('setlists', (d) => {
        const id = uid('rep');
        const t = now();
        d.setlists[id] = {
          id,
          name: String(name || 'Novo repertório').trim(),
          description: String(description || '').trim(),
          songIds: [...new Set(songIds)].filter((s) => d.songs[s]),
          createdAt: t,
          updatedAt: t,
        };
        if (!d.mainSetlistId) d.mainSetlistId = id;
        return id;
      });
    },
    updateSetlist(id, patch) {
      if (!data.setlists[id]) return false;
      return commit('setlists', (d) => {
        const sl = d.setlists[id];
        if (patch.name !== undefined) sl.name = String(patch.name).trim() || sl.name;
        if (patch.description !== undefined) sl.description = String(patch.description).trim();
        if (Array.isArray(patch.songIds)) sl.songIds = [...new Set(patch.songIds)].filter((s) => d.songs[s]);
        touch(sl);
        return true;
      });
    },
    deleteSetlist(id) {
      if (!data.setlists[id]) return false;
      return commit('setlists', (d) => {
        delete d.setlists[id];
        tomb('setlists', id);
        if (d.mainSetlistId === id) d.mainSetlistId = Object.keys(d.setlists)[0] || null;
        if (d.session?.setlistId === id) d.session = null;
        return true;
      });
    },
    duplicateSetlist(id) {
      const src = data.setlists[id];
      if (!src) return null;
      return api.createSetlist({ name: `${src.name} (cópia)`, description: src.description, songIds: src.songIds });
    },
    setMainSetlist(id) {
      if (!data.setlists[id]) return false;
      return commit('setlists', (d) => {
        d.mainSetlistId = id;
        return true;
      });
    },
    addToSetlist(id, songIds) {
      const sl = data.setlists[id];
      if (!sl) return 0;
      const fresh = songIds.filter((s) => data.songs[s] && !sl.songIds.includes(s));
      if (fresh.length) api.updateSetlist(id, { songIds: [...sl.songIds, ...fresh] });
      return fresh.length;
    },
    removeFromSetlist(id, songId) {
      const sl = data.setlists[id];
      if (!sl || !sl.songIds.includes(songId)) return false;
      return api.updateSetlist(id, { songIds: sl.songIds.filter((s) => s !== songId) });
    },
    /** Move uma música de posição (arrastar e soltar, ou ↑/↓). */
    moveInSetlist(id, from, to) {
      const sl = data.setlists[id];
      if (!sl || from === to || from < 0 || to < 0 || from >= sl.songIds.length || to >= sl.songIds.length) return false;
      const ids = [...sl.songIds];
      const [moved] = ids.splice(from, 1);
      ids.splice(to, 0, moved);
      return api.updateSetlist(id, { songIds: ids });
    },

    /* --------------------------- apresentações --------------------------- */
    shows() {
      return Object.values(data.shows);
    },
    show(id) {
      return data.shows[id] || null;
    },
    saveShow(input) {
      return commit('shows', (d) => {
        const id = input.id || uid('show');
        const prev = d.shows[id] || {};
        const t = now();
        d.shows[id] = {
          name: '',
          place: '',
          date: '',
          time: '',
          setlistId: null,
          notes: '',
          status: 'agendada',
          durationSec: null,
          playedSongIds: [],
          ...prev,
          ...input,
          id,
          createdAt: prev.createdAt || t,
          updatedAt: t,
        };
        delete d.tombstones.shows[id];
        return id;
      });
    },
    deleteShow(id) {
      if (!data.shows[id]) return false;
      return commit('shows', (d) => {
        delete d.shows[id];
        tomb('shows', id);
        if (d.session?.showId === id) d.session.showId = null;
        return true;
      });
    },

    /* ------------------------------- lugares ------------------------------- */
    places() {
      return Object.values(data.places).sort((x, y) => x.name.localeCompare(y.name, 'pt-BR'));
    },
    place(id) {
      return data.places[id] || null;
    },
    /** Cria ou atualiza um lugar (nome, cidade e UF; o resto é opcional). */
    savePlace(input) {
      return commit('places', (d) => {
        const id = input.id || uid('lugar');
        const prev = d.places[id] || {};
        const t = now();
        const lat = Number(input.lat ?? prev.lat);
        const lng = Number(input.lng ?? prev.lng);
        d.places[id] = {
          type: 'bar',
          address: '',
          contactName: '',
          phone: '',
          notes: '',
          since: '',
          ...prev,
          ...input,
          id,
          name: String(input.name ?? prev.name ?? '').trim() || 'Sem nome',
          city: String(input.city ?? prev.city ?? '').trim(),
          uf: String(input.uf ?? prev.uf ?? '').trim().toUpperCase(),
          lat: Number.isFinite(lat) && input.lat !== null ? lat : null,
          lng: Number.isFinite(lng) && input.lng !== null ? lng : null,
          createdAt: prev.createdAt || t,
          updatedAt: t,
        };
        delete d.tombstones.places[id];
        return id;
      });
    },
    /** Exclui o lugar; os shows de lá continuam, lembrando o nome do lugar. */
    deletePlace(id) {
      const pl = data.places[id];
      if (!pl) return false;
      return commit('places', (d) => {
        const label = `${pl.name}${pl.city ? ` · ${pl.city}${pl.uf ? `/${pl.uf}` : ''}` : ''}`;
        for (const sh of Object.values(d.shows)) {
          if (sh.placeId === id) {
            sh.placeId = null;
            sh.placeName = label;
            touch(sh);
          }
        }
        delete d.places[id];
        tomb('places', id);
        return true;
      });
    },

    /* ------------------------------- músicos ------------------------------- */
    musicians() {
      return Object.values(data.musicians).sort((x, y) => x.name.localeCompare(y.name, 'pt-BR'));
    },
    musician(id) {
      return data.musicians[id] || null;
    },
    saveMusician(input) {
      const name = String(input.name || '').trim();
      if (!name) return null;
      return commit('musicians', (d) => {
        const id = input.id || uid('musico');
        const prev = d.musicians[id] || {};
        const t = now();
        const fee = Number(input.fee ?? prev.fee);
        d.musicians[id] = { phone: '', ...prev, ...input, id, name, role: String(input.role ?? prev.role ?? '').trim(), fee: Number.isFinite(fee) && fee >= 0 ? Math.round(fee) : 0, createdAt: prev.createdAt || t, updatedAt: t };
        delete d.tombstones.musicians[id];
        return id;
      });
    },
    /** Exclui da lista da banda (os pagamentos já registrados nos shows continuam). */
    deleteMusician(id) {
      if (!data.musicians[id]) return false;
      return commit('musicians', (d) => {
        delete d.musicians[id];
        tomb('musicians', id);
        return true;
      });
    },

    /* ----------------------------- categorias ---------------------------- */
    categories() {
      return Object.values(data.categories).sort((x, y) => x.name.localeCompare(y.name, 'pt-BR'));
    },
    category(id) {
      return data.categories[id] || null;
    },
    saveCategory({ id, name }) {
      const clean = String(name || '').trim();
      if (!clean) return null;
      const dupe = Object.values(data.categories).find((c) => fold(c.name) === fold(clean) && c.id !== id);
      if (dupe) return dupe.id;
      return commit('categories', (d) => {
        const cid = id || `cat-${slug(clean)}-${uid('x').slice(-4)}`;
        const t = now();
        d.categories[cid] = { ...(d.categories[cid] || { createdAt: t }), id: cid, name: clean, updatedAt: t };
        return cid;
      });
    },
    /** Apaga a categoria; as músicas dela ficam "sem categoria". */
    deleteCategory(id) {
      if (!data.categories[id]) return false;
      return commit('categories', (d) => {
        delete d.categories[id];
        tomb('categories', id);
        for (const s of Object.values(d.songs)) {
          if (s.category === id) {
            s.category = null;
            touch(s);
          }
        }
        return true;
      });
    },

    /* ------------------------------- frases ------------------------------ */
    phrases() {
      return Object.values(data.phrases);
    },
    phraseCategories() {
      return Object.values(data.phraseCategories).sort((x, y) => x.name.localeCompare(y.name, 'pt-BR'));
    },
    savePhrase({ id, text, categoryId = null, active = true }) {
      const clean = String(text || '').trim();
      if (!clean) return null;
      return commit('phrases', (d) => {
        const pid = id || uid('frase');
        const prev = d.phrases[pid] || {};
        const t = now();
        d.phrases[pid] = { ...prev, id: pid, text: clean, categoryId, active: Boolean(active), createdAt: prev.createdAt || t, updatedAt: t };
        delete d.tombstones.phrases[pid];
        return pid;
      });
    },
    setPhraseActive(id, active) {
      const p = data.phrases[id];
      if (!p) return false;
      return api.savePhrase({ ...p, active });
    },
    deletePhrase(id) {
      if (!data.phrases[id]) return false;
      return commit('phrases', (d) => {
        delete d.phrases[id];
        tomb('phrases', id);
        return true;
      });
    },
    savePhraseCategory({ id, name }) {
      const clean = String(name || '').trim();
      if (!clean) return null;
      return commit('phraseCategories', (d) => {
        const cid = id || `fc-${slug(clean)}-${uid('x').slice(-4)}`;
        const t = now();
        d.phraseCategories[cid] = { ...(d.phraseCategories[cid] || { createdAt: t }), id: cid, name: clean, updatedAt: t };
        return cid;
      });
    },
    /** Apaga a categoria de frases; as frases dela ficam sem categoria. */
    deletePhraseCategory(id) {
      if (!data.phraseCategories[id]) return false;
      return commit('phraseCategories', (d) => {
        delete d.phraseCategories[id];
        tomb('phraseCategories', id);
        for (const p of Object.values(d.phrases)) {
          if (p.categoryId === id) {
            p.categoryId = null;
            touch(p);
          }
        }
        return true;
      });
    },
    setLastPhrase(id) {
      return commit('phrase-shown', (d) => {
        d.lastPhraseId = id;
      });
    },

    /* ----------------------------- conquistas ---------------------------- */
    unlockAchievements(ids) {
      const fresh = ids.filter((id) => !data.achievements[id]);
      if (!fresh.length) return [];
      commit('achievements', (d) => {
        const t = now();
        for (const id of fresh) d.achievements[id] = t;
      });
      return fresh;
    },

    /* ------------------- apresentação em andamento ------------------- */
    get session() {
      return data.session;
    },
    startSession({ setlistId, showId = null }) {
      if (!data.setlists[setlistId]) return null;
      return commit('session', (d) => {
        d.session = {
          id: uid('sessao'),
          setlistId,
          showId,
          currentSongId: null,
          states: {},
          timer: { running: false, startedAtMs: null, accumulatedMs: 0 },
          startedAt: now(),
        };
        return d.session;
      });
    },
    updateSession(patch) {
      if (!data.session) return null;
      return commit('session', (d) => {
        d.session = { ...d.session, ...patch, states: { ...d.session.states, ...(patch.states || {}) } };
        return d.session;
      });
    },
    /** Estado de uma música na apresentação: 'pending' | 'playing' | 'done'. */
    setSongState(songId, state) {
      if (!data.session) return;
      return commit('session', (d) => {
        if (state === 'pending') delete d.session.states[songId];
        else d.session.states[songId] = state;
      });
    },
    clearSession() {
      if (!data.session) return;
      return commit('session', (d) => {
        d.session = null;
      });
    },

    /* --------------------------- backup / restauração --------------------------- */
    /** Substitui tudo (restaurar backup). Devolve a cópia anterior para "desfazer". */
    replaceAll(raw) {
      const previous = clone(data);
      commit('replace', () => {
        data = upgradeData(raw, now());
        data.meta.updatedAt = now();
      });
      return previous;
    },
    /** Junta dados importados (nada é perdido; em conflito vale o mais recente). */
    mergeIn(raw) {
      let summary;
      commit('merge', () => {
        const result = mergeData(data, raw, now());
        data = result.data;
        summary = result.summary;
      });
      return summary;
    },
  };
  return api;
}
