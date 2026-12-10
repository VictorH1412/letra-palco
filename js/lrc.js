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
    for (const time of times) lines.push({ time, text: lineText });
  }

  // [offset:+500] → a letra aparece 0,5 s antes. Nunca deixa tempo negativo.
  const offsetMs = Number.parseInt(meta.offset ?? '', 10);
  if (Number.isFinite(offsetMs) && offsetMs !== 0) {
    for (const line of lines) line.time = Math.max(0, line.time - offsetMs / 1000);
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
  const rounded = Math.round(seconds * 10) / 10;
  if (rounded === 0) return '0,0 s';
  const sign = rounded > 0 ? '+' : '−';
  return `${sign}${Math.abs(rounded).toFixed(1).replace('.', ',')} s`;
}
