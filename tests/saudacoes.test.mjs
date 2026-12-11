// Testes das saudações que mudam a cada vez que o site abre. Rode com: npm test
import test from 'node:test';
import assert from 'node:assert/strict';
import { SAUDACOES, nextGreeting, fillGreeting, STORAGE_KEY } from '../js/saudacoes.js';

function memoryStorage(initial = {}) {
  const data = new Map(Object.entries(initial));
  return { data, getItem: (k) => (data.has(k) ? data.get(k) : null), setItem: (k, v) => data.set(k, String(v)) };
}

test('tem a da giripoca e várias outras', () => {
  assert.ok(SAUDACOES.includes('Hoje a giripoca vai piar, {nome}?'));
  assert.ok(SAUDACOES.length >= 20);
  assert.equal(new Set(SAUDACOES).size, SAUDACOES.length, 'nenhuma repetida na lista');
  assert.ok(SAUDACOES.every((s) => s.includes('{nome}')), 'todas falam com ela pelo nome');
});

test('põe o nome e o "bom dia / boa tarde / boa noite" certo', () => {
  assert.equal(fillGreeting('Hoje a giripoca vai piar, {nome}?', { name: 'Amanda' }), 'Hoje a giripoca vai piar, Amanda?');
  assert.equal(fillGreeting('{hora}, {nome}!', { name: 'Amanda', hour: 8 }), 'Bom dia, Amanda!');
  assert.equal(fillGreeting('{hora}, {nome}!', { name: 'Amanda', hour: 15 }), 'Boa tarde, Amanda!');
  assert.equal(fillGreeting('{hora}, {nome}!', { name: 'Amanda', hour: 23 }), 'Boa noite, Amanda!');
  assert.equal(fillGreeting('{hora}, {nome}!', { name: 'Amanda', hour: 3 }), 'Boa noite, Amanda!');
});

test('cada abertura mostra uma diferente: só repete depois de passar por todas', () => {
  const storage = memoryStorage();
  const seen = [];
  for (let i = 0; i < SAUDACOES.length; i++) seen.push(nextGreeting({ storage }));
  assert.equal(new Set(seen).size, SAUDACOES.length);
});

test('nunca repete a mesma duas vezes seguidas (nem na virada da rodada)', () => {
  const storage = memoryStorage();
  let last = null;
  let rand = 0;
  const random = () => ((rand = (rand * 9301 + 49297) % 233280) / 233280);
  for (let i = 0; i < SAUDACOES.length * 6; i++) {
    const g = nextGreeting({ storage, random });
    assert.notEqual(g, last, `repetiu na abertura ${i}`);
    last = g;
  }
});

test('armazenamento estragado ou bloqueado não quebra a tela', () => {
  const broken = memoryStorage({ [STORAGE_KEY]: '{isso não é json' });
  assert.ok(SAUDACOES.includes(nextGreeting({ storage: broken })));
  const blocked = {
    getItem() {
      throw new Error('bloqueado');
    },
    setItem() {
      throw new Error('bloqueado');
    },
  };
  assert.ok(SAUDACOES.includes(nextGreeting({ storage: blocked })));
  const weird = memoryStorage({ [STORAGE_KEY]: JSON.stringify({ bag: [999, -1, 'x'], last: 2 }) });
  assert.ok(SAUDACOES.includes(nextGreeting({ storage: weird })));
});
