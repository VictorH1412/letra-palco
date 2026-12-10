/**
 * stats.js — Números do painel, das estatísticas e das conquistas.
 * Tudo calculado a partir dos dados reais salvos no aparelho (nada é inventado).
 */

/** "Bom dia" (5h–11h), "Boa tarde" (12h–17h) ou "Boa noite". */
export function greetingFor(date = new Date()) {
  const h = date.getHours();
  if (h >= 5 && h < 12) return 'Bom dia';
  if (h >= 12 && h < 18) return 'Boa tarde';
  return 'Boa noite';
}

/** 380 → "6 min"; 3720 → "1 h 2 min". */
export function formatDuration(sec) {
  if (!Number.isFinite(sec) || sec <= 0) return '0 min';
  const total = Math.max(1, Math.round(sec / 60));
  const h = Math.floor(total / 60);
  const m = total % 60;
  if (!h) return `${m} min`;
  return m ? `${h} h ${m} min` : `${h} h`;
}

/** 215 → "3:35". */
export function formatClock(sec) {
  if (!Number.isFinite(sec) || sec < 0) return '';
  const s = Math.round(sec);
  const h = Math.floor(s / 3600);
  const m = Math.floor((s % 3600) / 60);
  const r = String(s % 60).padStart(2, '0');
  return h ? `${h}:${String(m).padStart(2, '0')}:${r}` : `${m}:${r}`;
}

/** "3:35" ou "215" → 215. Vazio/ inválido → null. */
export function parseClock(text) {
  const t = String(text ?? '').trim();
  if (!t) return null;
  if (/^\d+$/.test(t)) return Number(t);
  const m = t.match(/^(?:(\d+):)?(\d{1,2}):(\d{2})$/);
  if (!m) return null;
  return Number(m[1] || 0) * 3600 + Number(m[2]) * 60 + Number(m[3]);
}

/** Data e hora de um show como Date (hora local). */
export function showDate(show) {
  if (!show?.date) return null;
  const [y, mo, d] = show.date.split('-').map(Number);
  const [h, mi] = (show.time || '00:00').split(':').map(Number);
  const dt = new Date(y, (mo || 1) - 1, d || 1, h || 0, mi || 0);
  return Number.isNaN(dt.getTime()) ? null : dt;
}

const done = (data) => Object.values(data.shows || {}).filter((s) => s.status === 'realizada');

/** Duração estimada do repertório: soma das durações conhecidas (as sem duração são contadas à parte). */
export function setlistDuration(data, setlistId) {
  const sl = data.setlists?.[setlistId];
  const out = { totalSec: 0, known: 0, unknown: 0, count: 0 };
  if (!sl) return out;
  for (const id of sl.songIds) {
    const s = data.songs[id];
    if (!s) continue;
    out.count++;
    if (s.duration > 0) {
      out.totalSec += s.duration;
      out.known++;
    } else out.unknown++;
  }
  return out;
}

/** Quantas vezes cada música foi cantada em shows realizados. */
export function playCounts(data) {
  const counts = new Map();
  for (const show of done(data)) {
    for (const id of show.playedSongIds || []) counts.set(id, (counts.get(id) || 0) + 1);
  }
  return counts;
}

/** Próximo show da agenda (inclui o de hoje até 6 h depois do horário marcado). */
export function nextShow(data, now = new Date()) {
  const limit = now.getTime() - 6 * 3600e3;
  return (
    Object.values(data.shows || {})
      .filter((s) => s.status === 'agendada')
      .map((s) => ({ s, t: showDate(s)?.getTime() ?? NaN }))
      .filter((x) => x.t >= limit)
      .sort((a, b) => a.t - b.t)[0]?.s || null
  );
}

/** Agenda (futuros primeiro, por data). */
export function upcomingShows(data, now = new Date()) {
  const limit = now.getTime() - 6 * 3600e3;
  return Object.values(data.shows || {})
    .filter((s) => s.status === 'agendada' && (showDate(s)?.getTime() ?? 0) >= limit)
    .sort((a, b) => showDate(a) - showDate(b));
}

/** Shows agendados cuja data já passou (para lembrar de registrar ou apagar). */
export function overdueShows(data, now = new Date()) {
  const limit = now.getTime() - 6 * 3600e3;
  return Object.values(data.shows || {})
    .filter((s) => s.status === 'agendada' && (showDate(s)?.getTime() ?? 0) < limit)
    .sort((a, b) => showDate(b) - showDate(a));
}

/** Histórico (mais recente primeiro). */
export function history(data) {
  return done(data).sort((a, b) => (showDate(b)?.getTime() ?? 0) - (showDate(a)?.getTime() ?? 0));
}

export function lastShow(data) {
  return history(data)[0] || null;
}

function categoryName(data, id) {
  if (!id) return 'Sem categoria';
  return data.categories?.[id]?.name || 'Sem categoria';
}

function groupCount(entries) {
  const map = new Map();
  for (const [id, name, n] of entries) {
    const key = id || null;
    const cur = map.get(key) || { id: key, name, count: 0 };
    cur.count += n;
    map.set(key, cur);
  }
  return [...map.values()].sort((a, b) => b.count - a.count || a.name.localeCompare(b.name, 'pt-BR'));
}

/** Tudo o que a tela de estatísticas mostra. */
export function computeStats(data) {
  const songs = Object.values(data.songs || {});
  const shows = history(data);
  const counts = playCounts(data);
  const withDuration = shows.filter((s) => s.durationSec > 0);
  const row = (s) => ({ id: s.id, title: s.title, artist: s.artist || '', count: counts.get(s.id) || 0 });
  const byTitle = (a, b) => a.title.localeCompare(b.title, 'pt-BR');

  const validCat = (id) => (id && data.categories?.[id] ? id : null);
  return {
    totalSongs: songs.length,
    totalSetlists: Object.keys(data.setlists || {}).length,
    favorites: songs.filter((s) => s.favorite).length,
    synced: songs.filter((s) => s.syncedLyrics).length,
    showsDone: shows.length,
    showsScheduled: Object.values(data.shows || {}).filter((s) => s.status === 'agendada').length,
    totalPlayed: [...counts.values()].reduce((a, b) => a + b, 0),
    distinctPlayed: [...counts.keys()].filter((id) => data.songs[id]).length,
    avgShowSec: withDuration.length ? Math.round(withDuration.reduce((a, s) => a + s.durationSec, 0) / withDuration.length) : null,
    totalShowSec: withDuration.reduce((a, s) => a + s.durationSec, 0),
    mostPlayed: songs
      .map(row)
      .filter((r) => r.count > 0)
      .sort((a, b) => b.count - a.count || byTitle(a, b))
      .slice(0, 10),
    leastPlayed: songs
      .map(row)
      .sort((a, b) => a.count - b.count || byTitle(a, b))
      .slice(0, 5),
    byCategory: groupCount(songs.map((s) => [validCat(s.category), categoryName(data, validCat(s.category)), 1])),
    playedByCategory: groupCount(
      [...counts.entries()]
        .filter(([id]) => data.songs[id])
        .map(([id, n]) => {
          const c = validCat(data.songs[id].category);
          return [c, categoryName(data, c), n];
        }),
    ),
    recentShows: shows.slice(0, 8).reverse(),
  };
}
