/**
 * lrc.js — Leitura de letras (LRC sincronizado e texto simples).
 *
 * Só funções puras: nada aqui mexe na página. Por isso o mesmo arquivo
 * roda no navegador e nos testes do Node (`npm test`).
 *
 * Formato LRC, em resumo:
 *   [ar:Artista]                  ← metadado (ignorado na exibição)
 *   [offset:+250]                 ← ajuste global em milissegundos
 *   [00:12.28]Primeira linha      ← tempo (mm:ss.xx) + texto
 *   [00:30.00][01:45.10]Refrão    ← mesma linha em vários momentos
 *   [00:50.00]                    ← linha vazia = pausa instrumental
 */

/** Uma marcação de tempo: mm:ss, mm:ss.x, mm:ss.xx, mm:ss.xxx (aceita "." "," ou ":" antes da fração). */
const TIME_TAG_INNER = /^\s*(\d{1,3}):(\d{1,2})(?:[.,:](\d{1,3}))?\s*$/;

/** Uma tag qualquer entre colchetes no começo do texto. */
const LEADING_TAG = /^\[([^\]\n]*)\]/;

/** Metadado do LRC: [ar:...], [ti:...], [al:...], [by:...], [offset:...], [length:...], [#:...] etc. */
const META_TAG_INNER = /^\s*([a-zA-Z#][a-zA-Z#]{0,15})\s*:(.*)$/;

/** Marcações por palavra do "LRC aprimorado": <00:12.34> no meio do texto. */
const WORD_TIME_TAG = /<\d{1,3}:\d{1,2}(?:[.,:]\d{1,3})?>/g;
const WORD_TIME_SPLIT = /(<\d{1,3}:\d{1,2}(?:[.,:]\d{1,3})?>)/;

/**
 * Lê as marcações por palavra de um trecho ("<00:12.00>Olá <00:12.50>mundo").
 * Devolve o tempo de cada palavra RELATIVO ao início da linha, ou null se não houver marcações.
 * Marcações no meio de uma palavra (por sílaba: "Ca<00:12.3>sa") não quebram a palavra.
 */
function parseWordTimes(rest, lineTime) {
  if (!rest.includes('<')) return null;
  const parts = rest.split(WORD_TIME_SPLIT);
  if (parts.length < 2) return null;
  const words = [];
  let current = lineTime;
  let glue = false; // o pedaço anterior terminou no meio de uma palavra?
  for (const part of parts) {
    const tag = /^<(.+)>$/.exec(part);
    if (tag) {
      const t = parseTimeTag(tag[1]);
      if (t !== null) current = t;
      continue;
    }
    if (part === '') continue;
    const startsWithSpace = /^\s/.test(part);
    const chunks = part.split(/\s+/).filter(Boolean);
    chunks.forEach((text, k) => {
      if (k === 0 && glue && !startsWithSpace && words.length) words[words.length - 1].text += text;
      else words.push({ text, rel: current - lineTime });
    });
    glue = !/\s$/.test(part);
  }
  return words.length ? words : null;
}

/**
 * Converte o conteúdo de uma marcação de tempo ("01:02.50") em segundos.
 * @param {string} inner texto entre os colchetes
 * @returns {number|null} segundos, ou null se não for uma marcação de tempo
 */
export function parseTimeTag(inner) {
  const m = TIME_TAG_INNER.exec(inner);
  if (!m) return null;
  const minutes = Number(m[1]);
  const seconds = Number(m[2]);
  if (seconds >= 60) return null;
  // A fração pode ter 1, 2 ou 3 dígitos: "5" = 0,5 s; "05" = 0,05 s; "500" = 0,5 s.
  const fraction = m[3] ? Number(m[3]) / 10 ** m[3].length : 0;
  return minutes * 60 + seconds + fraction;
}

/**
 * Lê uma letra no formato LRC.
 *
 * - Ignora tags de metadados ([ar:], [ti:], [al:], [by:], [length:] ...).
 * - Aplica [offset:±ms] (positivo = letra aparece antes, como diz a especificação).
 * - Aceita várias marcações na mesma linha ([00:10.00][01:20.00]Refrão).
 * - Remove marcações por palavra (<00:12.34>).
 * - Mantém linhas vazias com tempo como pausas (text === '').
 * - Ignora linhas sem tempo (texto solto no meio do arquivo).
 * - Devolve as linhas em ordem de tempo (ordenação estável).
 *
 * @param {string} text conteúdo LRC
 * @returns {{ synced: boolean, lines: {time:number, text:string}[], meta: Record<string,string> }}
 */
export function parseLRC(text) {
  const meta = {};
  const lines = [];
  if (typeof text !== 'string' || text.trim() === '') {
    return { synced: false, lines, meta };
  }

  const rawLines = text.replace(/^﻿/, '').split(/\r\n|\r|\n/);

  for (const raw of rawLines) {
    let rest = raw.trim();
    const times = [];
    let sawMeta = false;

    // Consome as tags do começo da linha, uma por uma.
    while (rest.startsWith('[')) {
      const tag = LEADING_TAG.exec(rest);
      if (!tag) break;
      const inner = tag[1];
      const time = parseTimeTag(inner);

      if (time !== null) {
        times.push(time);
      } else if (times.length === 0 && META_TAG_INNER.test(inner)) {
        // Metadado só vale em linha sem tempo. Assim "[00:10.00][Voz: Ana] Olá" continua sendo letra.
        const [, key, value] = META_TAG_INNER.exec(inner);
        meta[key.toLowerCase()] = value.trim();
        sawMeta = true;
      } else {
        break; // "[Refrão]" e afins: é texto da letra, não tag.
      }
      rest = rest.slice(tag[0].length).trimStart();
    }

    if (times.length === 0) continue; // metadado ou linha sem tempo
    if (sawMeta) continue; // segurança: não mistura metadado e letra

    const lineText = rest.replace(WORD_TIME_TAG, '').replace(/\s+/g, ' ').trim();
    const wordTimes = parseWordTimes(rest, times[0]);
    for (const time of times) {
      const line = { time, text: lineText };
      // LRC aprimorado: guarda o tempo de cada palavra (repetições do refrão usam o mesmo ritmo).
      if (wordTimes) line.words = wordTimes.map((w) => ({ text: w.text, time: time + w.rel }));
      lines.push(line);
    }
  }

  // [offset:+500] → a letra aparece 0,5 s antes. Nunca deixa tempo negativo.
  const offsetMs = Number.parseInt(meta.offset ?? '', 10);
  if (Number.isFinite(offsetMs) && offsetMs !== 0) {
    for (const line of lines) {
      line.time = Math.max(0, line.time - offsetMs / 1000);
      if (line.words) for (const w of line.words) w.time = Math.max(0, w.time - offsetMs / 1000);
    }
  }

  lines.sort((a, b) => a.time - b.time); // sort é estável: empates mantêm a ordem do arquivo

  return { synced: lines.length > 0, lines, meta };
}

/**
 * Lê uma letra simples (sem tempos), preservando as estrofes.
 * Linhas em branco seguidas viram uma única quebra de estrofe.
 *
 * @param {string} text
 * @returns {{text:string, stanzaStart:boolean}[]} uma entrada por linha; stanzaStart marca o início de estrofe
 */
export function parsePlain(text) {
  if (typeof text !== 'string') return [];
  const result = [];
  let pendingBreak = false;
  for (const raw of text.replace(/^﻿/, '').split(/\r\n|\r|\n/)) {
    const line = raw.replace(/\s+/g, ' ').trim();
    if (line === '') {
      if (result.length > 0) pendingBreak = true;
      continue;
    }
    result.push({ text: line, stanzaStart: pendingBreak });
    pendingBreak = false;
  }
  return result;
}

/**
 * Transforma linhas sincronizadas em texto simples com estrofes
 * (as pausas instrumentais viram quebras de estrofe).
 * Útil para usar a rolagem livre numa música que tem tempos.
 * @param {{time:number,text:string}[]} lines
 * @returns {{text:string, stanzaStart:boolean}[]}
 */
export function syncedToPlain(lines) {
  return parsePlain(lines.map((l) => l.text).join('\n'));
}

/**
 * Diz se um texto colado parece LRC (tem pelo menos uma linha começando com [mm:ss).
 * @param {string} text
 */
export function looksLikeLRC(text) {
  return typeof text === 'string' && /^\s*(\[[^\]\n]*\]\s*)*\[\d{1,3}:\d{1,2}([.,:]\d{1,3})?\]/m.test(text);
}

/**
 * Índice da linha que deve estar em destaque no tempo t (busca binária).
 * @param {{time:number}[]} lines linhas ordenadas por tempo
 * @param {number} t tempo em segundos
 * @returns {number} índice da última linha com time <= t, ou -1 antes da primeira
 */
export function findCurrentIndex(lines, t) {
  let lo = 0;
  let hi = lines.length - 1;
  let found = -1;
  while (lo <= hi) {
    const mid = (lo + hi) >> 1;
    if (lines[mid].time <= t) {
      found = mid;
      lo = mid + 1;
    } else {
      hi = mid - 1;
    }
  }
  return found;
}

/**
 * Tempo de início de cada palavra da linha i (para a animação "palavra por palavra").
 *
 * - Se o LRC tiver marcações por palavra (LRC aprimorado), usa os tempos reais.
 * - Se não tiver (o mais comum no LRCLIB), estima: as palavras são distribuídas em
 *   90% do tempo até a próxima linha, no máximo 0,6 s por palavra (assim, antes de
 *   um solo longo, a última palavra não fica esperando), e palavras maiores ganham
 *   um pouco mais de tempo.
 *
 * @param {{time:number, text:string, words?:{text:string,time:number}[]}[]} lines linhas ordenadas
 * @param {number} i índice da linha
 * @returns {{text:string, time:number}[]}
 */
export function wordTimings(lines, i, { tail = 4, perWord = 0.6, fill = 0.9 } = {}) {
  const line = lines[i];
  if (!line || !line.text) return [];
  if (line.words?.length) return line.words;
  const words = line.text.split(' ').filter(Boolean);
  const next = i + 1 < lines.length ? lines[i + 1].time : line.time + tail;
  const interval = Math.max(0.2, next - line.time);
  const duration = Math.min(interval * fill, perWord * words.length);
  const weights = words.map((w) => w.length + 2);
  const total = weights.reduce((a, b) => a + b, 0);
  let acc = 0;
  return words.map((text, k) => {
    const time = line.time + (duration * acc) / total;
    acc += weights[k];
    return { text, time };
  });
}

/**
 * Quantas palavras já foram alcançadas no tempo t (0 = nenhuma).
 * @param {{time:number}[]} words
 * @param {number} t
 */
export function wordsReached(words, t) {
  let n = 0;
  while (n < words.length && words[n].time <= t) n++;
  return n;
}

/**
 * Formata segundos como "mm:ss" (ou "h:mm:ss" se passar de uma hora).
 * @param {number} seconds
 */
export function formatTime(seconds) {
  const total = Math.max(0, Math.floor(Number.isFinite(seconds) ? seconds : 0));
  const h = Math.floor(total / 3600);
  const m = Math.floor((total % 3600) / 60);
  const s = total % 60;
  const mm = String(m).padStart(2, '0');
  const ss = String(s).padStart(2, '0');
  return h > 0 ? `${h}:${mm}:${ss}` : `${mm}:${ss}`;
}

/**
 * Formata um ajuste de sincronia no padrão brasileiro: "+0,5 s", "−1,0 s", "0,0 s".
 * @param {number} seconds
 */
export function formatOffset(seconds) {
  const rounded = Math.round(seconds * 100) / 100;
  if (rounded === 0) return '0,0 s';
  const sign = rounded > 0 ? '+' : '−';
  const abs = Math.abs(rounded);
  // 1 casa quando basta (0,5 / 1,0), 2 casas para passos como 0,25
  const digits = Math.abs(abs * 10 - Math.round(abs * 10)) < 1e-9 ? 1 : 2;
  return `${sign}${abs.toFixed(digits).replace('.', ',')} s`;
}

/**
 * Formata um passo de ajuste: 0.1 → "0,1 s", 0.25 → "0,25 s", 2 → "2 s".
 * @param {number} seconds
 */
export function formatStep(seconds) {
  const text = Number.isInteger(seconds) ? String(seconds) : String(seconds).replace('.', ',');
  return `${text} s`;
}
