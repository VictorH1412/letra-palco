// Testes das músicas marcadas como "já tocada" no show. Rode com: npm test
import test from 'node:test';
import assert from 'node:assert/strict';
import { createPlayed, STORAGE_KEY, EXPIRE_HOURS } from '../js/tocadas.js';

function memoryStorage(initial = {}) {
  const data = new Map(Object.entries(initial));
  return { data, getItem: (k) => (data.has(k) ? data.get(k) : null), setItem: (k, v) => data.set(k, String(v)), removeItem: (k) => data.delete(k) };
}
const HOUR = 3600 * 1000;

test('marca, desmarca e lembra depois de recarregar', () => {
  const storage = memoryStorage();
  let now = Date.parse('2026-12-11T22:00:00Z');
  const played = createPlayed({ storage, now: () => now });
  assert.equal(played.has('lrclib:1'), false);
  assert.equal(played.mark('lrclib:1'), true);
  assert.equal(played.mark('lrclib:1'), false, 'já estava marcada: não muda nada');
  played.mark('lrclib:2');
  assert.equal(played.has('lrclib:1'), true);
  const again = createPlayed({ storage, now: () => now });
  assert.equal(again.has('lrclib:2'), true);
  assert.equal(again.unmark('lrclib:2'), true);
  assert.equal(again.has('lrclib:2'), false);
  assert.equal(again.unmark('lrclib:2'), false);
});

test('conta quantas de uma lista já foram tocadas', () => {
  const played = createPlayed({ storage: memoryStorage() });
  played.mark('a');
  played.mark('c');
  assert.equal(played.countIn(['a', 'b', 'c', 'd']), 2);
  assert.equal(played.countIn([]), 0);
});

test('limpar tira todas as marcas (para o próximo show)', () => {
  const storage = memoryStorage();
  const played = createPlayed({ storage });
  played.mark('a');
  played.mark('b');
  assert.equal(played.clear(), true);
  assert.equal(played.size, 0);
  assert.equal(createPlayed({ storage }).size, 0);
  assert.equal(played.clear(), false, 'nada para limpar');
});

test(`as marcas somem sozinhas ${EXPIRE_HOURS} h depois da última música marcada (show seguinte começa limpo)`, () => {
  const storage = memoryStorage();
  let now = Date.parse('2026-12-11T22:00:00Z');
  const played = createPlayed({ storage, now: () => now });
  played.mark('a');
  now += 3 * HOUR; // show passando da meia-noite: continua marcado
  played.mark('b');
  assert.equal(played.has('a'), true, 'a 1ª continua: o show ainda está rolando');
  now += (EXPIRE_HOURS - 1) * HOUR;
  assert.equal(played.has('a'), true);
  now += 2 * HOUR;
  assert.equal(played.has('a'), false);
  assert.equal(played.has('b'), false);
  assert.equal(createPlayed({ storage, now: () => now }).size, 0, 'ao abrir no outro dia, começa limpo');
});

test('avisa quem está ouvindo quando muda', () => {
  const played = createPlayed({ storage: memoryStorage() });
  let calls = 0;
  played.subscribe(() => calls++);
  played.mark('a');
  played.mark('a');
  played.unmark('a');
  played.clear();
  assert.equal(calls, 2, 'só quando muda de verdade');
});

test('armazenamento estragado ou bloqueado não quebra', () => {
  const broken = createPlayed({ storage: memoryStorage({ [STORAGE_KEY]: '{nada' }) });
  assert.equal(broken.size, 0);
  broken.mark('a');
  assert.equal(broken.has('a'), true);
  const blocked = createPlayed({
    storage: {
      getItem() {
        throw new Error('x');
      },
      setItem() {
        throw new Error('x');
      },
      removeItem() {},
    },
  });
  assert.equal(blocked.mark('a'), true, 'funciona só na memória');
  assert.equal(blocked.has('a'), true);
});
