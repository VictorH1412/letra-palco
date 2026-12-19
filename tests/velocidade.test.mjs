// Velocidade da letra (1×, 1,25×...) e o cronômetro que respeita essa velocidade.
import test from 'node:test';
import assert from 'node:assert/strict';
import { RATES, normalizeRate, formatRate, createClock } from '../js/velocidade.js';

function fakeNow(start = 1000) {
  let t = start;
  const now = () => t;
  now.advance = (ms) => {
    t += ms;
  };
  return now;
}

const near = (a, b) => Math.abs(a - b) < 1e-9;

test('opções de velocidade: de 0,75× a 1,5×, com 1× no meio', () => {
  assert.deepEqual(RATES, [0.75, 0.9, 1, 1.1, 1.25, 1.5]);
});

test('formata no jeito brasileiro', () => {
  assert.equal(formatRate(1), '1×');
  assert.equal(formatRate(1.25), '1,25×');
  assert.equal(formatRate(0.9), '0,9×');
  assert.equal(formatRate(0.75), '0,75×');
});

test('valor salvo estranho vira 1×; valor perto de uma opção vira essa opção', () => {
  assert.equal(normalizeRate(1.25), 1.25);
  assert.equal(normalizeRate(1.24), 1.25);
  assert.equal(normalizeRate(1.5), 1.5);
  assert.equal(normalizeRate(undefined), 1);
  assert.equal(normalizeRate(null), 1);
  assert.equal(normalizeRate(NaN), 1);
  assert.equal(normalizeRate('1.25'), 1, 'só aceita número');
  assert.equal(normalizeRate(7), 1, 'fora da faixa');
  assert.equal(normalizeRate(0), 1);
  assert.equal(normalizeRate(-1), 1);
});

test('cronômetro em 1×: parado no zero, anda junto com o relógio', () => {
  const now = fakeNow();
  const c = createClock({ now });
  assert.equal(c.time(), 0);
  assert.equal(c.running, false);
  assert.equal(c.rate, 1);
  c.start();
  now.advance(10_000);
  assert.ok(near(c.time(), 10));
});

test('em 1,25×: 8 s de relógio andam 10 s de letra', () => {
  const now = fakeNow();
  const c = createClock({ now });
  c.setRate(1.25);
  c.start();
  now.advance(8_000);
  assert.ok(near(c.time(), 10), String(c.time()));
});

test('mudar a velocidade no meio da música não pula a letra', () => {
  const now = fakeNow();
  const c = createClock({ now });
  c.start();
  now.advance(10_000); // 10 s em 1×
  c.setRate(1.25);
  assert.ok(near(c.time(), 10), 'continua de onde estava');
  now.advance(8_000); // +10 s em 1,25×
  assert.ok(near(c.time(), 20), String(c.time()));
  c.setRate(1);
  now.advance(5_000);
  assert.ok(near(c.time(), 25), String(c.time()));
});

test('pausar guarda o ponto; continuar segue na velocidade escolhida', () => {
  const now = fakeNow();
  const c = createClock({ now });
  c.setRate(1.5);
  c.start();
  now.advance(4_000); // 6 s
  c.pause();
  assert.equal(c.running, false);
  now.advance(60_000);
  assert.ok(near(c.time(), 6), 'pausado não anda');
  c.start();
  now.advance(2_000); // +3 s
  assert.ok(near(c.time(), 9), String(c.time()));
});

test('pular para um ponto (tocar na linha) mantém a velocidade', () => {
  const now = fakeNow();
  const c = createClock({ now });
  c.setRate(1.25);
  c.start();
  now.advance(3_000);
  c.seek(100);
  assert.ok(near(c.time(), 100));
  now.advance(4_000); // +5 s
  assert.ok(near(c.time(), 105), String(c.time()));
  c.pause();
  c.seek(50);
  assert.ok(near(c.time(), 50), 'pular parado também vale');
});

test('reset volta ao zero e para, sem mudar a velocidade', () => {
  const now = fakeNow();
  const c = createClock({ now });
  c.setRate(0.75);
  c.start();
  now.advance(4_000);
  c.reset();
  assert.equal(c.time(), 0);
  assert.equal(c.running, false);
  assert.equal(c.rate, 0.75);
});

test('velocidade fora das opções é corrigida', () => {
  const c = createClock({ now: fakeNow() });
  c.setRate(99);
  assert.equal(c.rate, 1);
  c.setRate(0.9);
  assert.equal(c.rate, 0.9);
});
