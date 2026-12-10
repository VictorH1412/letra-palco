// Testes do leitor de LRC. Rode com: npm test
import test from 'node:test';
import assert from 'node:assert/strict';
import {
  parseTimeTag,
  parseLRC,
  parsePlain,
  syncedToPlain,
  looksLikeLRC,
  findCurrentIndex,
  formatTime,
  formatOffset,
} from '../js/lrc.js';
import { EVIDENCIAS_LRC, AQUARELA_LRC, TREM_PLAIN } from './fixtures/lrclib.mjs';

const close = (a, b) => assert.ok(Math.abs(a - b) < 1e-9, `${a} ≠ ${b}`);

test('parseTimeTag aceita os formatos comuns', () => {
  close(parseTimeTag('00:12.28'), 12.28);
  close(parseTimeTag('01:02'), 62);
  close(parseTimeTag('01:02.5'), 62.5);
  close(parseTimeTag('01:02.500'), 62.5);
  close(parseTimeTag('01:02.05'), 62.05);
  close(parseTimeTag('01:02:50'), 62.5); // alguns arquivos usam ":" antes da fração
  close(parseTimeTag('75:00.00'), 4500); // minutos acima de 59
  assert.equal(parseTimeTag('ar:Artista'), null);
  assert.equal(parseTimeTag('00:61.00'), null);
  assert.equal(parseTimeTag('Refrão'), null);
});

test('ignora metadados e lê as linhas com tempo', () => {
  const lrc = [
    '[ar:Artista]',
    '[ti:Título]',
    '[al:Álbum]',
    '[by:Alguém]',
    '[length: 03:20]',
    '[#:comentário]',
    '[00:01.00]Primeira',
    '[00:03.50]Segunda',
  ].join('\n');
  const r = parseLRC(lrc);
  assert.equal(r.synced, true);
  assert.deepEqual(r.lines, [
    { time: 1, text: 'Primeira' },
    { time: 3.5, text: 'Segunda' },
  ]);
  assert.equal(r.meta.ar, 'Artista');
  assert.equal(r.meta.ti, 'Título');
  assert.equal(r.meta.length, '03:20');
});

test('aceita várias marcações na mesma linha e ordena por tempo', () => {
  const r = parseLRC('[00:10.00][01:20.00]Refrão\n[00:30.00]Verso\n[00:05.00]Intro');
  assert.deepEqual(
    r.lines.map((l) => [l.time, l.text]),
    [
      [5, 'Intro'],
      [10, 'Refrão'],
      [30, 'Verso'],
      [80, 'Refrão'],
    ],
  );
});

test('ordenação é estável quando dois versos têm o mesmo tempo', () => {
  const r = parseLRC('[00:10.00]A\n[00:10.00]B\n[00:05.00]C');
  assert.deepEqual(r.lines.map((l) => l.text), ['C', 'A', 'B']);
});

test('linhas vazias com tempo viram pausas; linhas sem tempo são ignoradas', () => {
  const r = parseLRC('[00:01.00]Canto\n[00:04.00]\nTexto solto sem tempo\n\n[00:09.00] Volta ');
  assert.deepEqual(r.lines, [
    { time: 1, text: 'Canto' },
    { time: 4, text: '' },
    { time: 9, text: 'Volta' },
  ]);
});

test('aplica [offset:] em milissegundos (positivo adianta a letra)', () => {
  const r = parseLRC('[offset:+500]\n[00:02.00]A\n[00:00.20]B');
  close(r.lines[0].time, 0); // 0,2 − 0,5 não fica negativo
  close(r.lines[1].time, 1.5);
  const neg = parseLRC('[offset:-1000]\n[00:02.00]A');
  close(neg.lines[0].time, 3);
});

test('remove marcações por palavra e normaliza espaços', () => {
  const r = parseLRC('[00:01.00]<00:01.00>Olá  <00:01.50>mundo');
  assert.equal(r.lines[0].text, 'Olá mundo');
});

test('"[Refrão]" depois do tempo é texto, não metadado', () => {
  const r = parseLRC('[00:01.00][Refrão] Lá vem\n[00:02.00][Voz: Ana] Oi');
  assert.equal(r.lines[0].text, '[Refrão] Lá vem');
  assert.equal(r.lines[1].text, '[Voz: Ana] Oi');
});

test('aceita CRLF, BOM e entrada vazia ou sem tempos', () => {
  const r = parseLRC('﻿[00:01.00]A\r\n[00:02.00]B\r\n');
  assert.equal(r.lines.length, 2);
  assert.equal(parseLRC('').synced, false);
  assert.equal(parseLRC(null).synced, false);
  assert.equal(parseLRC('só texto\nsem tempo').synced, false);
});

test('estrutura real de "Evidências": 53 linhas, a última vazia, de 00:12 a 04:29', () => {
  const r = parseLRC(EVIDENCIAS_LRC);
  assert.equal(r.lines.length, 53);
  close(r.lines[0].time, 12.28);
  close(r.lines.at(-1).time, 269.4);
  assert.equal(r.lines.at(-1).text, '');
  for (let i = 1; i < r.lines.length; i++) assert.ok(r.lines[i].time >= r.lines[i - 1].time);
});

test('estrutura real de "Aquarela": 61 linhas com 4 pausas instrumentais', () => {
  const r = parseLRC(AQUARELA_LRC);
  assert.equal(r.lines.length, 61);
  assert.equal(r.lines.filter((l) => l.text === '').length, 4);
});

test('parsePlain preserva estrofes (estrutura real de "Trem das Onze")', () => {
  const lines = parsePlain(TREM_PLAIN);
  assert.equal(lines.length, 22); // 28 linhas − 6 em branco
  assert.equal(lines.filter((l) => l.stanzaStart).length, 6);
  assert.equal(lines[0].stanzaStart, false);
  assert.equal(lines[4].stanzaStart, true);
});

test('parsePlain junta várias linhas em branco numa quebra só', () => {
  const lines = parsePlain('\n\nA\nB\n\n\n\nC\n\n');
  assert.deepEqual(lines, [
    { text: 'A', stanzaStart: false },
    { text: 'B', stanzaStart: false },
    { text: 'C', stanzaStart: true },
  ]);
});

test('syncedToPlain transforma pausas em quebras de estrofe', () => {
  const r = parseLRC('[00:01.00]A\n[00:02.00]\n[00:03.00]B');
  assert.deepEqual(syncedToPlain(r.lines), [
    { text: 'A', stanzaStart: false },
    { text: 'B', stanzaStart: true },
  ]);
});

test('looksLikeLRC reconhece texto colado com tempos', () => {
  assert.equal(looksLikeLRC('[00:12.34]Oi'), true);
  assert.equal(looksLikeLRC('[ar:X]\n[00:12]Oi'), true);
  assert.equal(looksLikeLRC('Oi\ntudo bem'), false);
  assert.equal(looksLikeLRC('[Refrão]\nOi'), false);
});

test('findCurrentIndex acha a linha certa por busca binária', () => {
  const lines = [{ time: 2 }, { time: 5 }, { time: 5 }, { time: 9 }];
  assert.equal(findCurrentIndex(lines, 0), -1);
  assert.equal(findCurrentIndex(lines, 2), 0);
  assert.equal(findCurrentIndex(lines, 4.99), 0);
  assert.equal(findCurrentIndex(lines, 5), 2);
  assert.equal(findCurrentIndex(lines, 100), 3);
  assert.equal(findCurrentIndex([], 3), -1);
});

test('formatTime e formatOffset', () => {
  assert.equal(formatTime(0), '00:00');
  assert.equal(formatTime(65.9), '01:05');
  assert.equal(formatTime(3725), '1:02:05');
  assert.equal(formatTime(-3), '00:00');
  assert.equal(formatOffset(0.5), '+0,5 s');
  assert.equal(formatOffset(-1), '−1,0 s');
  assert.equal(formatOffset(0.04), '0,0 s');
});
