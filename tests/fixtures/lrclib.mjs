/**
 * Respostas no formato do LRCLIB para os testes automáticos.
 *
 * Os ids, nomes, durações, quais versões têm tempos e a ESTRUTURA das letras
 * (marcações de tempo, nº de palavras por linha, linhas vazias, estrofes) foram
 * conferidos na API real em 09/12/2026. O TEXTO das letras foi trocado por
 * palavras inventadas: o projeto não guarda letras de ninguém.
 */

const WORDS = ['luz', 'palco', 'voz', 'canto', 'noite', 'verso', 'sol', 'mar', 'tempo', 'rua', 'céu', 'ponte', 'flor', 'vento', 'samba', 'trilho'];

function fakeLine(n, seed) {
  const out = [];
  for (let i = 0; i < n; i++) out.push(WORDS[(seed * 7 + i * 3) % WORDS.length]);
  if (out.length) out[0] = out[0][0].toUpperCase() + out[0].slice(1);
  return out.join(' ');
}

/** "[00:12.28] {8}" → "[00:12.28]Luz voz ..." */
function buildLrc(structure) {
  return structure
    .trim()
    .split('\n')
    .map((row, i) => {
      const [, tag, n] = /^(\[[^\]]+\])\s*\{(\d+)\}$/.exec(row.trim());
      return `${tag}${fakeLine(Number(n), i)}`;
    })
    .join('\n');
}

/** "{9}" / "(blank)" → texto simples com estrofes */
function buildPlain(structure) {
  return structure
    .trim()
    .split('\n')
    .map((row, i) => (row.trim() === '(blank)' ? '' : fakeLine(Number(/\{(\d+)\}/.exec(row)[1]), i)))
    .join('\n');
}

function plainFromLrc(lrc) {
  return lrc
    .split('\n')
    .map((l) => l.replace(/^\[[^\]]+\]/, ''))
    .join('\n');
}

// Evidências — id 14962324 (estrutura real: 53 linhas, termina com linha vazia)
const EVIDENCIAS_STRUCT = `
[00:12.28] {8}
[00:16.99] {9}
[00:21.97] {8}
[00:27.10] {5}
[00:30.53] {8}
[00:36.11] {8}
[00:41.21] {11}
[00:45.78] {6}
[00:51.20] {9}
[00:56.45] {4}
[01:01.05] {8}
[01:06.05] {4}
[01:09.45] {11}
[01:14.98] {9}
[01:20.42] {8}
[01:24.82] {5}
[01:30.03] {10}
[01:34.58] {7}
[01:39.43] {5}
[01:41.70] {9}
[01:46.92] {5}
[01:49.33] {8}
[01:53.98] {11}
[01:58.67] {5}
[02:01.35] {8}
[02:06.09] {7}
[02:09.93] {7}
[02:15.77] {7}
[02:19.66] {7}
[02:25.65] {7}
[02:42.43] {9}
[02:47.65] {6}
[02:52.34] {8}
[02:57.10] {6}
[03:01.06] {11}
[03:06.57] {9}
[03:11.81] {8}
[03:16.28] {5}
[03:21.55] {9}
[03:25.91] {7}
[03:30.93] {5}
[03:33.21] {7}
[03:38.27] {5}
[03:40.89] {8}
[03:45.09] {11}
[03:50.29] {5}
[03:52.72] {8}
[03:57.53] {7}
[04:01.68] {7}
[04:07.25] {7}
[04:11.14] {7}
[04:17.10] {7}
[04:29.40] {0}`;

// Aquarela — id 6886694 (estrutura real: 64 linhas, com pausas instrumentais)
const AQUARELA_STRUCT = `
[00:13.44] {3}
[00:14.40] {5}
[00:15.29] {6}
[00:16.70] {5}
[00:17.76] {7}
[00:21.81] {0}
[00:27.76] {5}
[00:32.54] {4}
[00:34.24] {6}
[00:38.24] {5}
[00:41.02] {6}
[00:44.97] {3}
[00:47.09] {7}
[00:51.01] {2}
[00:54.24] {6}
[00:57.60] {4}
[01:01.67] {4}
[01:04.37] {7}
[01:07.57] {8}
[01:13.18] {5}
[01:16.64] {6}
[01:20.81] {4}
[01:23.63] {5}
[01:27.51] {7}
[01:30.82] {2}
[01:32.53] {5}
[01:35.85] {3}
[01:39.24] {0}
[01:49.34] {3}
[01:51.61] {6}
[01:56.17] {4}
[01:59.18] {7}
[02:02.46] {5}
[02:04.59] {6}
[02:08.78] {4}
[02:10.96] {7}
[02:15.39] {3}
[02:17.35] {6}
[02:22.02] {5}
[02:23.63] {7}
[02:28.28] {6}
[02:32.07] {3}
[02:35.64] {5}
[02:38.56] {5}
[02:42.06] {7}
[02:45.24] {8}
[02:50.31] {5}
[02:54.26] {6}
[02:57.31] {6}
[03:00.98] {6}
[03:03.43] {6}
[03:06.59] {3}
[03:09.70] {0}
[03:15.11] {5}
[03:16.25] {3}
[03:18.22] {7}
[03:19.31] {6}
[03:21.97] {7}
[03:25.87] {4}
[03:28.15] {8}
[03:31.32] {0}`;

// Trem das Onze — id 10727799 (estrutura real: sem tempos, 28 linhas com 6 quebras de estrofe)
const TREM_PLAIN_STRUCT = `
{9}
{7}
{8}
{10}
(blank)
{9}
{7}
{8}
{10}
(blank)
{6}
{8}
(blank)
{3}
{5}
{3}
(blank)
{9}
{7}
{8}
{10}
(blank)
{6}
{8}
(blank)
{3}
{5}
{3}`;

export const EVIDENCIAS_LRC = buildLrc(EVIDENCIAS_STRUCT);
export const AQUARELA_LRC = buildLrc(AQUARELA_STRUCT);
export const TREM_PLAIN = buildPlain(TREM_PLAIN_STRUCT);

function track(id, trackName, artistName, duration, { synced = null, plain = null, instrumental = false, album = '' } = {}) {
  return {
    id,
    name: trackName,
    trackName,
    artistName,
    albumName: album,
    duration,
    instrumental,
    hasWordSync: false,
    plainLyrics: plain,
    syncedLyrics: synced,
    lyricsfile: null,
  };
}

const evPlain = plainFromLrc(EVIDENCIAS_LRC);
const aqPlain = plainFromLrc(AQUARELA_LRC);

/** Resultados de /api/search?q=evidencias chitaozinho (10 primeiros, na ordem da API). */
export const SEARCH_EVIDENCIAS = [
  track(14962324, 'Evidências', 'Chitãozinho E Xororó', 280.0, { synced: EVIDENCIAS_LRC, plain: evPlain }),
  track(34574286, 'Evidências', 'Chitãozinho', 332.0, { synced: EVIDENCIAS_LRC, plain: evPlain }),
  track(12610558, 'Evidências', 'Chitãozinho & Xororó', 281.0, { plain: evPlain }),
  track(6633890, 'Evidências', 'Chitãozinho & Xororó', 296.0, { synced: EVIDENCIAS_LRC, plain: evPlain }),
  track(38815817, 'Evidências', 'Chitãozinho & Xororó', 266.0, { synced: EVIDENCIAS_LRC, plain: evPlain }),
  track(11461541, 'Evidências (Remastered 2020)', 'Chitãozinho & Xororó', 299.0, { synced: EVIDENCIAS_LRC, plain: evPlain }),
  track(36372934, 'Evidências (Remastered 2020)', 'Chitãozinho & Xororó', 299.0, { synced: EVIDENCIAS_LRC, plain: evPlain }),
  track(32322878, 'Evidências', 'Chitãozinho e Xororó', 296.0, { synced: EVIDENCIAS_LRC, plain: evPlain }),
  track(21429774, 'Evidências', 'Chitãozinho & Xororó', 296.0, { synced: EVIDENCIAS_LRC, plain: evPlain }),
  track(22378840, 'Evidências - Ao Vivo', 'Chitãozinho & Xororó', 332.0, { synced: EVIDENCIAS_LRC, plain: evPlain }),
];

/** Resultados de /api/search?q=aquarela toquinho (primeiros, na ordem da API). */
export const SEARCH_AQUARELA = [
  track(6886694, 'Aquarela', 'Toquinho', 259.0, { synced: AQUARELA_LRC, plain: aqPlain }),
  track(11169676, 'Aquarela', 'Toquinho', 256.0, { synced: AQUARELA_LRC, plain: aqPlain }),
  track(35708851, 'Aquarela', 'Toquinho', 214.0, { synced: AQUARELA_LRC, plain: aqPlain }),
  track(14263271, 'Aquarela (Acquarello)', 'Toquinho', 259.0, { synced: AQUARELA_LRC, plain: aqPlain }),
];

/** Resultados de /api/search?q=trem das onze adoniran: as 2 primeiras versões NÃO têm tempos. */
export const SEARCH_TREM = [
  track(10727799, 'Adoniran Barbosa   O trem das onze', 'Adoniran Barbosa', 186.0, { plain: TREM_PLAIN }),
  track(22636763, 'Adoniran Barbosa   O trem das onze', 'Adoniran Barbosa', 186.0, { plain: TREM_PLAIN }),
  track(2694036, 'Trem Das Onze', 'Adoniran Barbosa', 184.0, { synced: '[00:10.00]' + fakeLine(5, 1), plain: TREM_PLAIN }),
  track(24574104, 'Trem das onze', 'Adoniran Barbosa', 188.49955, { synced: '[00:10.00]' + fakeLine(5, 2), plain: TREM_PLAIN }),
];

/** Mapa id → registro, para simular /api/get/{id}. */
export const BY_ID = new Map(
  [...SEARCH_EVIDENCIAS, ...SEARCH_AQUARELA, ...SEARCH_TREM].map((t) => [String(t.id), t]),
);
