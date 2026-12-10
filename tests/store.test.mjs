// Testes da base de dados local (músicas, repertórios, shows, frases...). Rode com: npm test
import test from 'node:test';
import assert from 'node:assert/strict';
import {
  createStore,
  memoryAdapter,
  mergeData,
  emptyData,
  upgradeData,
  DEFAULT_CATEGORIES,
  LEGACY_REPERTOIRE_KEY,
} from '../js/store.js';
import { DEFAULT_PHRASES } from '../js/phrases.js';

/** Relógio controlado: cada chamada avança 1 segundo. */
function clock(start = '2026-12-10T12:00:00.000Z') {
  let t = Date.parse(start);
  const fn = () => new Date((t += 1000)).toISOString();
  fn.jump = (ms) => (t += ms);
  return fn;
}
function ids() {
  let n = 0;
  return (prefix) => `${prefix}-${++n}`;
}
async function newStore(opts = {}) {
  const adapter = opts.adapter || memoryAdapter();
  const store = createStore({ adapter, now: opts.now || clock(), uid: opts.uid || ids(), saveDelay: 0 });
  await store.load({ legacyRepertoire: opts.legacy ?? null });
  return { store, adapter };
}
const lrcSong = (n, extra = {}) => ({
  id: `lrclib:${n}`,
  source: 'lrclib',
  lrclibId: n,
  title: `Música ${n}`,
  artist: 'Artista',
  syncedLyrics: '[00:01.00]Linha',
  plainLyrics: 'Linha',
  ...extra,
});

test('começa com as 9 categorias padrão e mais de 100 frases ativas', async () => {
  const { store } = await newStore();
  assert.deepEqual(
    store.categories().map((c) => c.name).sort(),
    [...DEFAULT_CATEGORIES].sort(),
  );
  assert.ok(DEFAULT_PHRASES.length >= 100, `só ${DEFAULT_PHRASES.length} frases`);
  assert.equal(store.phrases().filter((p) => p.active).length, DEFAULT_PHRASES.length);
  assert.equal(new Set(DEFAULT_PHRASES.map((p) => p.id)).size, DEFAULT_PHRASES.length, 'ids de frase repetidos');
});

test('migra o repertório da versão anterior sem perder ordem, sincronia nem modo', async () => {
  const legacy = JSON.stringify({
    version: 1,
    songs: [
      { key: 'lrclib:2', source: 'lrclib', lrclibId: 2, title: 'Dois', artist: 'B', syncedLyrics: '[00:01.00]x', plainLyrics: 'x', offset: 0.5, mode: 'scroll', savedAt: '2026-12-01T10:00:00.000Z' },
      { key: 'colada:abc', source: 'colada', title: 'Colada', artist: '', syncedLyrics: null, plainLyrics: 'Verso', offset: 0, mode: null },
      { key: 'quebrada', title: 'Sem letra' },
    ],
  });
  const { store, adapter } = await newStore({ legacy });
  const main = store.setlist(store.mainSetlistId);
  assert.equal(main.name, 'Repertório principal');
  assert.deepEqual(main.songIds, ['lrclib:2', 'colada:abc']);
  assert.equal(store.song('lrclib:2').offset, 0.5);
  assert.equal(store.song('lrclib:2').mode, 'scroll');
  assert.equal(store.song('lrclib:2').createdAt, '2026-12-01T10:00:00.000Z');
  assert.equal(store.song('colada:abc').source, 'colada');

  // Recarregar não migra de novo (nem duplica)
  const again = createStore({ adapter, now: clock('2026-12-11T00:00:00.000Z'), uid: ids(), saveDelay: 0 });
  const { migrated } = await again.load({ legacyRepertoire: legacy });
  assert.equal(migrated, 0);
  assert.equal(again.setlists().length, 1);
  assert.equal(again.songs().length, 2);
  assert.ok(LEGACY_REPERTOIRE_KEY.endsWith(':v1'));
});

test('a mesma música pode estar em vários repertórios; excluir a música tira de todos', async () => {
  const { store } = await newStore();
  store.saveSong(lrcSong(1));
  store.saveSong(lrcSong(2));
  const a = store.createSetlist({ name: 'Bar', songIds: ['lrclib:1', 'lrclib:2'] });
  const b = store.createSetlist({ name: 'Casamento', songIds: ['lrclib:2'] });
  assert.deepEqual(store.setlistsWithSong('lrclib:2').map((s) => s.id).sort(), [a, b].sort());
  store.deleteSong('lrclib:2');
  assert.deepEqual(store.setlist(a).songIds, ['lrclib:1']);
  assert.deepEqual(store.setlist(b).songIds, []);
});

test('repertórios: criar, renomear, duplicar, principal, reordenar e excluir', async () => {
  const { store } = await newStore();
  for (const n of [1, 2, 3]) store.saveSong(lrcSong(n));
  const id = store.createSetlist({ name: '  Show do sábado ', description: 'Bar do Zé', songIds: ['lrclib:1', 'lrclib:2', 'lrclib:3', 'lrclib:1', 'nao-existe'] });
  assert.equal(store.setlist(id).name, 'Show do sábado');
  assert.deepEqual(store.setlist(id).songIds, ['lrclib:1', 'lrclib:2', 'lrclib:3'], 'sem repetidas nem inexistentes');
  assert.equal(store.mainSetlistId, id, 'o primeiro vira o principal');

  assert.ok(store.moveInSetlist(id, 0, 2));
  assert.deepEqual(store.setlist(id).songIds, ['lrclib:2', 'lrclib:3', 'lrclib:1']);
  assert.equal(store.moveInSetlist(id, 0, 9), false);

  const before = store.setlist(id).updatedAt;
  store.updateSetlist(id, { name: 'Sábado' });
  assert.notEqual(store.setlist(id).updatedAt, before, 'data de atualização muda');

  const copy = store.duplicateSetlist(id);
  assert.equal(store.setlist(copy).name, 'Sábado (cópia)');
  assert.deepEqual(store.setlist(copy).songIds, store.setlist(id).songIds);
  store.setMainSetlist(copy);
  assert.equal(store.setlists()[0].id, copy, 'o principal aparece primeiro');

  assert.equal(store.addToSetlist(id, ['lrclib:1', 'lrclib:9']), 0);
  store.removeFromSetlist(id, 'lrclib:3');
  assert.deepEqual(store.setlist(id).songIds, ['lrclib:2', 'lrclib:1']);
  assert.equal(store.addToSetlist(id, ['lrclib:3']), 1, 'adiciona música já cadastrada no fim');
  assert.deepEqual(store.setlist(id).songIds, ['lrclib:2', 'lrclib:1', 'lrclib:3']);

  store.deleteSetlist(copy);
  assert.equal(store.setlist(copy), null);
  assert.equal(store.mainSetlistId, id, 'outro repertório vira o principal');
});

test('ajustes de sincronia ficam em cada música sem mexer nas outras', async () => {
  const { store } = await newStore();
  store.saveSong(lrcSong(1));
  store.saveSong(lrcSong(2));
  store.updateSong('lrclib:1', { offset: 1.25, animation: 'word', mode: 'synced' });
  assert.equal(store.song('lrclib:1').offset, 1.25);
  assert.equal(store.song('lrclib:1').animation, 'word');
  assert.equal(store.song('lrclib:2').offset, 0);
  assert.equal(store.song('lrclib:2').animation, null);
});

test('dados extras da música são opcionais e salvos', async () => {
  const { store } = await newStore();
  const id = store.saveSong({ title: 'Autoral', artist: 'Amanda Lopes', plainLyrics: 'Verso', key: 'Sol maior', duration: '215', style: 'Sofrência', category: 'cat-autorais', notes: 'Abrir com voz e violão', reminders: 'Respirar no refrão' });
  const s = store.song(id);
  assert.equal(s.source, 'manual');
  assert.equal(s.duration, 215);
  assert.equal(s.key, 'Sol maior');
  assert.equal(s.reminders, 'Respirar no refrão');
  assert.equal(store.toggleFavorite(id), true);
  assert.equal(store.song(id).favorite, true);
});

test('salva no aparelho e recarrega igual (persistência após recarregar)', async () => {
  const adapter = memoryAdapter();
  const { store } = await newStore({ adapter });
  store.saveSong(lrcSong(7, { favorite: true }));
  const rep = store.createSetlist({ name: 'Teste', songIds: ['lrclib:7'] });
  store.saveShow({ name: 'Festa', date: '2026-12-20', time: '21:00', setlistId: rep });
  await store.flush();
  const reloaded = createStore({ adapter, now: clock(), uid: ids(), saveDelay: 0 });
  await reloaded.load();
  assert.equal(reloaded.song('lrclib:7').favorite, true);
  assert.deepEqual(reloaded.setlist(rep).songIds, ['lrclib:7']);
  assert.equal(reloaded.shows()[0].name, 'Festa');
});

test('se o aparelho recusar gravar, avisa e tenta de novo depois', async () => {
  const adapter = memoryAdapter();
  let fail = false;
  const flaky = { load: adapter.load, save: (d) => (fail ? Promise.reject(new Error('cheio')) : adapter.save(d)) };
  const store = createStore({ adapter: flaky, now: clock(), uid: ids(), saveDelay: 0 });
  await store.load();
  const reasons = [];
  store.subscribe((r) => reasons.push(r));
  fail = true;
  store.saveSong(lrcSong(1));
  await store.flush();
  assert.ok(store.error, 'erro guardado');
  assert.ok(reasons.includes('save-error'));
  fail = false;
  await store.flush();
  assert.equal(store.error, null);
  assert.ok((await adapter.load()).songs['lrclib:1'], 'gravou na segunda tentativa');
});

test('duas abas: a gravação de uma não apaga a da outra', async () => {
  const adapter = memoryAdapter();
  const now = clock();
  const a = createStore({ adapter, now, uid: ids(), saveDelay: 0 });
  await a.load();
  const b = createStore({ adapter, now, uid: (p) => `${p}-b${Math.random()}`, saveDelay: 0 });
  await b.load();
  a.saveSong(lrcSong(1));
  await a.flush();
  b.saveSong(lrcSong(2));
  await b.flush();
  const saved = await adapter.load();
  assert.ok(saved.songs['lrclib:1'], 'música da aba A continua');
  assert.ok(saved.songs['lrclib:2']);
});

test('juntar dados: vale a versão mais recente e exclusões não voltam', () => {
  const t0 = '2026-12-01T00:00:00.000Z';
  const base = emptyData(t0);
  const other = emptyData(t0);
  base.songs.a = { id: 'a', title: 'Velha', updatedAt: '2026-12-02T00:00:00.000Z' };
  other.songs.a = { id: 'a', title: 'Nova', updatedAt: '2026-12-03T00:00:00.000Z' };
  base.songs.b = { id: 'b', title: 'Apagada depois', updatedAt: '2026-12-02T00:00:00.000Z' };
  other.tombstones.songs.b = '2026-12-04T00:00:00.000Z';
  other.songs.c = { id: 'c', title: 'Só no backup', updatedAt: '2026-12-02T00:00:00.000Z' };
  base.setlists.r = { id: 'r', name: 'R', songIds: ['a', 'b', 'c'], updatedAt: '2026-12-05T00:00:00.000Z' };
  const { data, summary } = mergeData(base, other, '2026-12-10T00:00:00.000Z');
  assert.equal(data.songs.a.title, 'Nova');
  assert.equal(data.songs.b, undefined);
  assert.equal(data.songs.c.title, 'Só no backup');
  assert.deepEqual(data.setlists.r.songIds, ['a', 'c']);
  assert.equal(summary.updated >= 1, true);
  assert.equal(summary.removed, 1);
});

test('recriar uma música apagada vale (a lápide é mais antiga)', async () => {
  const { store } = await newStore();
  store.saveSong(lrcSong(1));
  store.deleteSong('lrclib:1');
  store.saveSong(lrcSong(1));
  const merged = mergeData(store.snapshot(), store.snapshot());
  assert.ok(merged.data.songs['lrclib:1']);
});

test('excluir categoria deixa as músicas sem categoria; nome repetido não duplica', async () => {
  const { store } = await newStore();
  const cat = store.saveCategory({ name: 'Forró' });
  assert.equal(store.saveCategory({ name: 'forro' }), cat);
  const id = store.saveSong({ title: 'X', plainLyrics: 'y', category: cat });
  store.deleteCategory(cat);
  assert.equal(store.song(id).category, null);
});

test('frases: criar, desativar, excluir e categorias próprias', async () => {
  const { store } = await newStore();
  const cat = store.savePhraseCategory({ name: 'Do palco' });
  const id = store.savePhrase({ text: '  Bora, {nome}!  ', categoryId: cat });
  assert.equal(store.phrases().find((p) => p.id === id).text, 'Bora, {nome}!');
  store.setPhraseActive(id, false);
  assert.equal(store.phrases().find((p) => p.id === id).active, false);
  store.deletePhraseCategory(cat);
  assert.equal(store.phrases().find((p) => p.id === id).categoryId, null);
  store.deletePhrase(id);
  assert.equal(store.phrases().find((p) => p.id === id), undefined);
  assert.equal(store.savePhrase({ text: '   ' }), null, 'frase vazia não entra');
});

test('apresentação em andamento: estados das músicas e cronômetro ficam salvos', async () => {
  const adapter = memoryAdapter();
  const { store } = await newStore({ adapter });
  store.saveSong(lrcSong(1));
  const rep = store.createSetlist({ name: 'Show', songIds: ['lrclib:1'] });
  store.startSession({ setlistId: rep });
  store.setSongState('lrclib:1', 'done');
  store.updateSession({ timer: { running: true, startedAtMs: 1000, accumulatedMs: 5000 } });
  await store.flush();
  const reloaded = createStore({ adapter, now: clock(), uid: ids(), saveDelay: 0 });
  await reloaded.load();
  assert.equal(reloaded.session.states['lrclib:1'], 'done');
  assert.equal(reloaded.session.timer.accumulatedMs, 5000);
  reloaded.setSongState('lrclib:1', 'pending');
  assert.equal(reloaded.session.states['lrclib:1'], undefined);
});

test('backup incompleto ou antigo é completado ao carregar', () => {
  const data = upgradeData({ songs: { x: { title: 'Só título', plainLyrics: 'a' } }, setlists: { r: { name: 'R', songIds: ['x', 'y'] } } }, '2026-12-10T00:00:00.000Z');
  assert.equal(data.songs.x.id, 'x');
  assert.equal(data.songs.x.offset, 0);
  assert.deepEqual(data.setlists.r.songIds, ['x']);
  assert.ok(Object.keys(data.categories).length >= 9);
});

test('conquistas: cada uma é registrada uma vez só, com a data', async () => {
  const { store } = await newStore();
  assert.deepEqual(store.unlockAchievements(['primeira-musica']), ['primeira-musica']);
  assert.deepEqual(store.unlockAchievements(['primeira-musica', 'primeiro-show']), ['primeiro-show']);
  assert.ok(store.data.achievements['primeira-musica']);
});
