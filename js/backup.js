/**
 * backup.js — Exportar e importar (JSON e CSV) e backup completo.
 *
 * JSON: backup completo (músicas com letra, repertórios, ajustes de sincronia,
 *       histórico, agenda, categorias, frases, conquistas e as preferências do app).
 * CSV:  três planilhas que abrem no Excel/Google Planilhas (separador ";", com acentos):
 *       músicas, repertórios e histórico de shows. As três também podem ser importadas.
 *
 * Importar nunca apaga nada: junta com o que já existe. Músicas iguais
 * (mesmo título e artista, sem diferenciar acentos/maiúsculas) não são duplicadas.
 */
import { fold, slug } from './store.js';
import { formatClock, parseClock } from './stats.js';

export class BackupError extends Error {
  constructor(message) {
    super(message);
    this.name = 'BackupError';
  }
}

/* ------------------------------------------------------------------ CSV */

const needsQuotes = (v, sep) => v.includes(sep) || v.includes('"') || v.includes('\n') || v.includes('\r') || /^\s|\s$/.test(v);

/** Linhas → texto CSV (com BOM, separador ";" e CRLF, como o Excel em português espera). */
export function toCSV(rows, sep = ';') {
  const body = rows
    .map((row) =>
      row
        .map((cell) => {
          const v = cell == null ? '' : String(cell);
          return needsQuotes(v, sep) ? `"${v.replace(/"/g, '""')}"` : v;
        })
        .join(sep),
    )
    .join('\r\n');
  return `﻿${body}\r\n`;
}

function detectSeparator(text) {
  let semi = 0;
  let comma = 0;
  let quoted = false;
  for (const ch of text) {
    if (ch === '"') quoted = !quoted;
    else if (!quoted && (ch === '\n' || ch === '\r')) break;
    else if (!quoted && ch === ';') semi++;
    else if (!quoted && ch === ',') comma++;
  }
  return semi >= comma ? ';' : ',';
}

/** Texto CSV → linhas (aceita ";" ou ",", aspas e quebras de linha dentro de aspas). */
export function parseCSV(text) {
  const src = String(text).replace(/^﻿/, '');
  const sep = detectSeparator(src);
  const rows = [];
  let row = [];
  let cell = '';
  let quoted = false;
  for (let i = 0; i < src.length; i++) {
    const ch = src[i];
    if (quoted) {
      if (ch === '"') {
        if (src[i + 1] === '"') {
          cell += '"';
          i++;
        } else quoted = false;
      } else cell += ch;
    } else if (ch === '"' && cell === '') quoted = true;
    else if (ch === sep) {
      row.push(cell);
      cell = '';
    } else if (ch === '\n' || ch === '\r') {
      if (ch === '\r' && src[i + 1] === '\n') i++;
      row.push(cell);
      rows.push(row);
      row = [];
      cell = '';
    } else cell += ch;
  }
  if (cell !== '' || row.length) {
    row.push(cell);
    rows.push(row);
  }
  return rows.filter((r) => r.length > 1 || r[0] !== '');
}

/* ----------------------------------------------------------- utilidades */

const songKey = (title, artist) => `${fold(title)}|${fold(artist)}`;
const yes = (v) => ['sim', 's', 'true', '1', 'x', 'yes'].includes(fold(v));
const num = (v) => {
  const n = Number(String(v ?? '').trim().replace(',', '.'));
  return Number.isFinite(n) ? n : null;
};
const decimalBR = (n) => String(n).replace('.', ',');

function dateBR(iso) {
  const m = String(iso || '').match(/^(\d{4})-(\d{2})-(\d{2})$/);
  return m ? `${m[3]}/${m[2]}/${m[1]}` : '';
}
function dateISO(text) {
  const t = String(text || '').trim();
  let m = t.match(/^(\d{1,2})\/(\d{1,2})\/(\d{4})$/);
  if (m) return `${m[3]}-${m[2].padStart(2, '0')}-${m[1].padStart(2, '0')}`;
  m = t.match(/^(\d{4})-(\d{2})-(\d{2})/);
  return m ? `${m[1]}-${m[2]}-${m[3]}` : '';
}

function songIndex(data) {
  const byKey = new Map();
  const byTitle = new Map();
  for (const s of Object.values(data.songs || {})) {
    byKey.set(songKey(s.title, s.artist), s.id);
    const t = fold(s.title);
    byTitle.set(t, byTitle.has(t) ? null : s.id); // null = título ambíguo
  }
  return {
    find(title, artist) {
      return byKey.get(songKey(title, artist)) || (artist ? null : byTitle.get(fold(title))) || null;
    },
  };
}

function header(rows) {
  return (rows[0] || []).map((h) => fold(h).replace(/\s+/g, '_'));
}
function records(rows) {
  const keys = header(rows);
  return rows.slice(1).map((r) => Object.fromEntries(keys.map((k, i) => [k, (r[i] ?? '').trim()])));
}
function rawRecords(rows) {
  const keys = header(rows);
  return rows.slice(1).map((r) => Object.fromEntries(keys.map((k, i) => [k, r[i] ?? ''])));
}

/* ------------------------------------------------------------ exportar */

const SONG_HEADERS = ['titulo', 'artista', 'tom', 'duracao', 'estilo', 'categoria', 'favorita', 'observacoes', 'lembretes', 'ajuste_sincronia', 'modo', 'animacao', 'letra_sincronizada', 'letra_simples', 'id'];

export function songsCSV(data) {
  const rows = [SONG_HEADERS];
  const songs = Object.values(data.songs).sort((a, b) => a.title.localeCompare(b.title, 'pt-BR'));
  for (const s of songs) {
    rows.push([
      s.title,
      s.artist,
      s.key,
      s.duration ? formatClock(s.duration) : '',
      s.style,
      data.categories[s.category]?.name || '',
      s.favorite ? 'sim' : 'não',
      s.notes,
      s.reminders,
      s.offset ? decimalBR(s.offset) : '0',
      s.mode || '',
      s.animation || '',
      s.syncedLyrics || '',
      s.plainLyrics || '',
      s.id,
    ]);
  }
  return toCSV(rows);
}

export function setlistsCSV(data) {
  const rows = [['repertorio', 'descricao', 'principal', 'posicao', 'titulo', 'artista', 'id_musica']];
  for (const sl of Object.values(data.setlists)) {
    sl.songIds.forEach((id, i) => {
      const s = data.songs[id];
      if (s) rows.push([sl.name, sl.description, sl.id === data.mainSetlistId ? 'sim' : 'não', i + 1, s.title, s.artist, s.id]);
    });
  }
  return toCSV(rows);
}

export function historyCSV(data) {
  const rows = [['evento', 'local', 'data', 'hora', 'duracao', 'repertorio', 'musicas_cantadas', 'observacoes']];
  const shows = Object.values(data.shows)
    .filter((s) => s.status === 'realizada')
    .sort((a, b) => `${a.date} ${a.time}`.localeCompare(`${b.date} ${b.time}`));
  for (const s of shows) {
    const played = (s.playedSongIds || []).map((id) => data.songs[id]).filter(Boolean).map((x) => (x.artist ? `${x.title} — ${x.artist}` : x.title));
    rows.push([s.name, s.place, dateBR(s.date), s.time, s.durationSec ? formatClock(s.durationSec) : '', data.setlists[s.setlistId]?.name || '', played.join(' | '), s.notes]);
  }
  return toCSV(rows);
}

/** Backup completo em JSON. */
export function exportBackup(data, { settings = null, images = null, appVersion = '', now = new Date().toISOString() } = {}) {
  return JSON.stringify({ app: 'Letra Palco', kind: 'backup', format: 1, appVersion, exportedAt: now, data, settings, images }, null, 1);
}

/** Lê um arquivo de backup JSON. */
export function parseBackupFile(text) {
  let obj;
  try {
    obj = JSON.parse(String(text).replace(/^﻿/, ''));
  } catch {
    throw new BackupError('Este arquivo não é um backup do Letra Palco (não é um JSON válido).');
  }
  if (obj?.kind === 'backup' && obj.data && typeof obj.data === 'object') {
    return { kind: 'backup', data: obj.data, settings: obj.settings || null, images: obj.images || null, exportedAt: obj.exportedAt || null };
  }
  if (obj && typeof obj.songs === 'object' && obj.songs !== null) return { kind: 'backup', data: obj, settings: null, images: null, exportedAt: null };
  throw new BackupError('Este arquivo não é um backup do Letra Palco.');
}

/* ------------------------------------------------------------ importar */

/**
 * Prepara dados de outro aparelho/backup para juntar sem duplicar músicas:
 * música com outro id mas mesmo título e artista passa a usar o id da que já existe.
 */
export function planJsonImport(current, incoming) {
  const index = songIndex(current);
  const remap = new Map();
  const songs = {};
  let duplicates = 0;
  for (const [id, s] of Object.entries(incoming.songs || {})) {
    if (current.songs?.[id]) {
      songs[id] = s;
      continue;
    }
    const existing = index.find(s.title, s.artist || '');
    if (existing && s.artist !== undefined && songKey(s.title, s.artist) === songKey(current.songs[existing].title, current.songs[existing].artist)) {
      remap.set(id, existing);
      songs[existing] = { ...s, id: existing, createdAt: current.songs[existing].createdAt };
      duplicates++;
    } else songs[id] = s;
  }
  const map = (id) => remap.get(id) || id;
  const setlists = Object.fromEntries(Object.entries(incoming.setlists || {}).map(([id, sl]) => [id, { ...sl, songIds: [...new Set((sl.songIds || []).map(map))] }]));
  const shows = Object.fromEntries(Object.entries(incoming.shows || {}).map(([id, sh]) => [id, { ...sh, playedSongIds: (sh.playedSongIds || []).map(map) }]));
  const tombstones = { ...(incoming.tombstones || {}) };
  if (tombstones.songs) tombstones.songs = Object.fromEntries(Object.entries(tombstones.songs).filter(([id]) => !remap.has(id)));
  return {
    data: { ...incoming, songs, setlists, shows, tombstones },
    duplicates,
    counts: { songs: Object.keys(songs).length, setlists: Object.keys(setlists).length, shows: Object.keys(shows).length },
  };
}

function findOrCreateCategory(name, data, out, now) {
  const clean = String(name || '').trim();
  if (!clean) return null;
  const all = [...Object.values(data.categories || {}), ...Object.values(out.categories)];
  const hit = all.find((c) => fold(c.name) === fold(clean));
  if (hit) return hit.id;
  const id = `cat-${slug(clean)}`;
  out.categories[id] = { id, name: clean, createdAt: now, updatedAt: now };
  return id;
}

/**
 * Importa um CSV (músicas, repertórios ou histórico — detectado pelas colunas).
 * Devolve dados parciais para juntar (store.mergeIn) e um resumo.
 */
export function importCSV(current, text, { now = new Date().toISOString(), uid = (p) => `${p}-${Date.now().toString(36)}${Math.random().toString(36).slice(2, 8)}` } = {}) {
  const rows = parseCSV(text);
  const cols = header(rows);
  const has = (...names) => names.every((n) => cols.includes(n));
  const out = { songs: {}, setlists: {}, shows: {}, categories: {} };
  const result = { data: out, added: 0, duplicates: 0, skipped: 0, missing: 0, type: '' };

  if (has('titulo') && (cols.includes('letra_simples') || cols.includes('letra_sincronizada') || cols.includes('artista')) && !cols.includes('repertorio')) {
    result.type = 'músicas';
    const known = new Set(Object.values(current.songs || {}).map((x) => songKey(x.title, x.artist)));
    const seen = new Set();
    for (const r of rawRecords(rows)) {
      const title = r.titulo.trim();
      if (!title) {
        result.skipped++;
        continue;
      }
      const artist = (r.artista || '').trim();
      const key = songKey(title, artist);
      if (known.has(key) || seen.has(key)) {
        result.duplicates++;
        continue;
      }
      seen.add(key);
      const id = r.id?.trim() && !current.songs[r.id.trim()] ? r.id.trim() : uid('mus');
      const offset = num(r.ajuste_sincronia);
      out.songs[id] = {
        id,
        source: id.startsWith('lrclib:') ? 'lrclib' : id.startsWith('colada:') ? 'colada' : 'manual',
        lrclibId: id.startsWith('lrclib:') ? Number(id.slice(7)) : null,
        title,
        artist,
        key: (r.tom || '').trim(),
        duration: parseClock(r.duracao),
        style: (r.estilo || '').trim(),
        category: findOrCreateCategory(r.categoria, current, out, now),
        favorite: yes(r.favorita),
        notes: r.observacoes || '',
        reminders: r.lembretes || '',
        offset: offset && Math.abs(offset) <= 60 ? offset : 0,
        mode: ['synced', 'scroll'].includes(r.modo?.trim()) ? r.modo.trim() : null,
        animation: ['line', 'word'].includes(r.animacao?.trim()) ? r.animacao.trim() : null,
        syncedLyrics: r.letra_sincronizada || null,
        plainLyrics: r.letra_simples || null,
        createdAt: now,
        updatedAt: now,
      };
      result.added++;
    }
    return result;
  }

  if (has('repertorio', 'titulo')) {
    result.type = 'repertórios';
    const index = songIndex(current);
    const groups = new Map();
    for (const r of records(rows)) {
      if (!r.repertorio) continue;
      const g = groups.get(r.repertorio) || { name: r.repertorio, description: r.descricao || '', items: [] };
      const id = (r.id_musica && current.songs[r.id_musica] && songKey(current.songs[r.id_musica].title, current.songs[r.id_musica].artist) === songKey(r.titulo, r.artista) ? r.id_musica : null) || index.find(r.titulo, r.artista || '');
      if (id) g.items.push({ pos: Number(r.posicao) || g.items.length + 1, id });
      else result.missing++;
      groups.set(r.repertorio, g);
    }
    for (const g of groups.values()) {
      const songIds = [...new Set(g.items.sort((a, b) => a.pos - b.pos).map((x) => x.id))];
      const same = Object.values(current.setlists || {}).find((sl) => fold(sl.name) === fold(g.name));
      if (same && same.songIds.join() === songIds.join()) {
        result.duplicates++;
        continue;
      }
      const id = uid('rep');
      out.setlists[id] = { id, name: same ? `${g.name} (importado)` : g.name, description: g.description, songIds, createdAt: now, updatedAt: now };
      result.added++;
    }
    return result;
  }

  if (has('evento', 'data')) {
    result.type = 'histórico';
    const index = songIndex(current);
    const existing = new Set(Object.values(current.shows || {}).map((s) => `${fold(s.name)}|${s.date}|${s.time || ''}`));
    for (const r of records(rows)) {
      const date = dateISO(r.data);
      if (!r.evento || !date) {
        result.skipped++;
        continue;
      }
      const time = /^\d{1,2}:\d{2}$/.test(r.hora || '') ? r.hora.padStart(5, '0') : '';
      const key = `${fold(r.evento)}|${date}|${time}`;
      if (existing.has(key)) {
        result.duplicates++;
        continue;
      }
      existing.add(key);
      const played = (r.musicas_cantadas || '')
        .split('|')
        .map((x) => x.trim())
        .filter(Boolean)
        .map((x) => {
          const [title, artist = ''] = x.split(' — ');
          const found = index.find(title.trim(), artist.trim());
          if (!found) result.missing++;
          return found;
        })
        .filter(Boolean);
      const setlist = Object.values(current.setlists || {}).find((sl) => r.repertorio && fold(sl.name) === fold(r.repertorio));
      const id = uid('show');
      out.shows[id] = {
        id,
        name: r.evento,
        place: r.local || '',
        date,
        time,
        status: 'realizada',
        durationSec: parseClock(r.duracao),
        setlistId: setlist?.id || null,
        playedSongIds: played,
        notes: r.observacoes || '',
        createdAt: now,
        updatedAt: now,
      };
      result.added++;
    }
    return result;
  }

  throw new BackupError('Não reconheci as colunas deste CSV. Use um arquivo exportado pelo Letra Palco (músicas, repertórios ou histórico).');
}
