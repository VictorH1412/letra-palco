// Testes do repertório salvo no aparelho. Rode com: npm test
import test from 'node:test';
import assert from 'node:assert/strict';
import { createRepertoire, keyForLrclib, newPastedKey, STORAGE_KEY } from '../js/repertoire.js';

function memoryStorage(initial = {}) {
  const data = new Map(Object.entries(initial));
  return {
    data,
    failWrites: false,
    getItem(k) {
      return data.has(k) ? data.get(k) : null;
    },
    setItem(k, v) {
      if (this.failWrites) throw new DOMException('cheio', 'QuotaExceededError');
      data.set(k, String(v));
    },
    removeItem(k) {
      data.delete(k);
    },
  };
}

const song = (id, extra = {}) => ({
  key: keyForLrclib(id),
  source: 'lrclib',
  lrclibId: id,
  title: `Música ${id}`,
  artist: 'Artista',
  duration: 200,
  syncedLyrics: '[00:01.00]Linha',
  plainLyrics: 'Linha',
  ...extra,
});

test('salva, lista na ordem e sobrevive a recarregar a página', () => {
  const storage = memoryStorage();
  const rep = createRepertoire(storage);
  assert.deepEqual(rep.add(song(1)), { ok: true, added: true });
  assert.deepEqual(rep.add(song(2)), { ok: true, added: true });
  assert.deepEqual(rep.list().map((s) => s.key), ['lrclib:1', 'lrclib:2']);

  const again = createRepertoire(storage); // "recarregou a página"
  assert.equal(again.size, 2);
  assert.equal(again.get('lrclib:2').title, 'Música 2');
  assert.equal(JSON.parse(storage.getItem(STORAGE_KEY)).version, 2); // versão 2: com os repertórios por estilo
});

test('salvar de novo a mesma música atualiza em vez de duplicar', () => {
  const rep = createRepertoire(memoryStorage());
  rep.add(song(1));
  const r = rep.add(song(1, { title: 'Nome novo' }));
  assert.deepEqual(r, { ok: true, added: false });
  assert.equal(rep.size, 1);
  assert.equal(rep.get('lrclib:1').title, 'Nome novo');
});

test('recusa música sem letra', () => {
  const rep = createRepertoire(memoryStorage());
  assert.equal(rep.add(song(1, { syncedLyrics: null, plainLyrics: '  ' })).ok, false);
  assert.equal(rep.size, 0);
});

test('reordena, remove e acha a próxima música', () => {
  const rep = createRepertoire(memoryStorage());
  [1, 2, 3].forEach((id) => rep.add(song(id)));
  assert.equal(rep.move('lrclib:3', -1), true);
  assert.deepEqual(rep.list().map((s) => s.lrclibId), [1, 3, 2]);
  assert.equal(rep.move('lrclib:1', -1), false, 'a primeira não sobe');
  assert.equal(rep.next('lrclib:1').lrclibId, 3);
  assert.equal(rep.next('lrclib:2'), null, 'a última não tem próxima');
  assert.equal(rep.position('lrclib:2'), 3);
  assert.equal(rep.remove('lrclib:3'), true);
  assert.deepEqual(rep.list().map((s) => s.lrclibId), [1, 2]);
  assert.equal(rep.remove('lrclib:99'), false);
});

test('lembra o ajuste de sincronia e o modo de cada música', () => {
  const storage = memoryStorage();
  const rep = createRepertoire(storage);
  rep.add(song(1));
  rep.update('lrclib:1', { offset: 0.5, mode: 'scroll', title: 'ignorado' });
  const saved = createRepertoire(storage).get('lrclib:1');
  assert.equal(saved.offset, 0.5);
  assert.equal(saved.mode, 'scroll');
  assert.equal(saved.title, 'Música 1', 'update só mexe em offset e mode');
});

test('lembra a velocidade da letra de cada música', () => {
  const storage = memoryStorage();
  const rep = createRepertoire(storage);
  rep.add(song(1));
  assert.equal(rep.get('lrclib:1').rate, 1, 'sem escolher: 1×');
  rep.add({ ...song(2), rate: 1.25 });
  assert.equal(rep.get('lrclib:2').rate, 1.25, 'salvar já com 1,25×');
  rep.update('lrclib:1', { rate: 1.5 });
  assert.equal(createRepertoire(storage).get('lrclib:1').rate, 1.5, 'continua depois de recarregar');
  rep.update('lrclib:1', { rate: 'rápido' });
  assert.equal(rep.get('lrclib:1').rate, 1.5, 'valor inválido é ignorado');
  rep.add({ ...song(3), rate: 42 });
  assert.equal(rep.get('lrclib:3').rate, 1, 'fora das opções vira 1×');
});

test('letra colada também pode ser salva', () => {
  const rep = createRepertoire(memoryStorage());
  const key = newPastedKey(1765000000000, 0.5);
  assert.match(key, /^colada:/);
  rep.add({ key, source: 'colada', title: 'Música da banda', plainLyrics: 'Verso\n\nRefrão' });
  assert.equal(rep.get(key).source, 'colada');
});

test('armazenamento cheio: avisa e não perde o que já estava salvo', () => {
  const storage = memoryStorage();
  const rep = createRepertoire(storage);
  rep.add(song(1));
  storage.failWrites = true;
  assert.equal(rep.add(song(2)).ok, false);
  assert.equal(rep.size, 1);
  assert.equal(rep.remove('lrclib:1'), false);
  assert.equal(rep.size, 1);
});

test('dados corrompidos não quebram o site', () => {
  const rep = createRepertoire(memoryStorage({ [STORAGE_KEY]: '{isso não é json' }));
  assert.equal(rep.size, 0);
  const rep2 = createRepertoire(
    memoryStorage({ [STORAGE_KEY]: JSON.stringify({ songs: [{ key: 'x' }, song(7)] }) }),
  );
  assert.deepEqual(rep2.list().map((s) => s.key), ['lrclib:7']);
});

test('avisa a tela quando o repertório muda', () => {
  const rep = createRepertoire(memoryStorage());
  const seen = [];
  const off = rep.subscribe((list) => seen.push(list.length));
  rep.add(song(1));
  rep.add(song(2));
  rep.remove('lrclib:1');
  off();
  rep.add(song(3));
  assert.deepEqual(seen, [1, 2, 1]);
});
