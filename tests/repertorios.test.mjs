// Testes dos repertórios por estilo (Modão, Sofrência...). Rode com: npm test
import test from 'node:test';
import assert from 'node:assert/strict';
import {
  createRepertoire,
  keyForLrclib,
  STORAGE_KEY,
  GERAL_ID,
  DEFAULT_LISTS,
  listDuration,
  formatTotalTime,
  formatSongTime,
  parseSongTime,
  TONS,
} from '../js/repertoire.js';

function memoryStorage(initial = {}) {
  const data = new Map(Object.entries(initial));
  return {
    data,
    failWrites: false,
    getItem: (k) => (data.has(k) ? data.get(k) : null),
    setItem(k, v) {
      if (this.failWrites) throw new DOMException('cheio', 'QuotaExceededError');
      data.set(k, String(v));
    },
    removeItem: (k) => data.delete(k),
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
const k = keyForLrclib;

function withSongs(n, storage = memoryStorage()) {
  const rep = createRepertoire(storage);
  for (let i = 1; i <= n; i++) rep.add(song(i));
  return rep;
}

/* --------------------------------------------------------------- começo */

test('aparelho novo: Geral + os 10 estilos pedidos, na ordem pedida', () => {
  const rep = createRepertoire(memoryStorage());
  const names = rep.lists().map((l) => l.name);
  assert.deepEqual(names, ['Sertanejo', 'Modão', 'Sofrência', 'Sertanejo Universitário', 'Românticas', 'Animadas', 'Acústicas', 'Forró', 'Arrocha', 'Piseiro']);
  assert.equal(DEFAULT_LISTS.length, 10);
  const geral = rep.getList(GERAL_ID);
  assert.equal(geral.name, 'Repertório Geral');
  assert.equal(geral.fixed, true);
  assert.deepEqual(rep.allLists().map((l) => l.id)[0], GERAL_ID);
});

test('quem já tinha músicas (versão antiga) não perde nenhuma: todas ficam no Geral', () => {
  const old = { version: 1, songs: [song(7), song(3), song(9)].map((s) => ({ ...s, offset: 1.5, mode: 'scroll' })) };
  const storage = memoryStorage({ [STORAGE_KEY]: JSON.stringify(old) });
  const rep = createRepertoire(storage);
  assert.deepEqual(rep.getList(GERAL_ID).keys, [k(7), k(3), k(9)]);
  assert.equal(rep.get(k(3)).offset, 1.5, 'a sincronia de cada música continua');
  assert.equal(rep.get(k(3)).mode, 'scroll');
  assert.equal(rep.lists().length, 10, 'ganha os estilos novos (vazios)');
  assert.ok(rep.lists().every((l) => l.keys.length === 0));
});

test('os estilos iniciais têm endereço fixo (o link de um repertório não muda ao recarregar)', () => {
  const a = createRepertoire(memoryStorage()).lists().map((l) => l.id);
  const b = createRepertoire(memoryStorage()).lists().map((l) => l.id);
  assert.deepEqual(a, b);
  assert.ok(a.includes('modao'));
});

/* ---------------------------------------------------- uma música em vários */

test('a mesma música entra em vários repertórios sem ser cadastrada de novo', () => {
  const storage = memoryStorage();
  const rep = withSongs(2, storage);
  assert.equal(rep.addToList('modao', k(1)), true);
  assert.equal(rep.addToList('sofrencia', k(1)), true);
  assert.equal(rep.addToList('modao', k(1)), false, 'não entra duas vezes no mesmo');
  assert.deepEqual(rep.listsOf(k(1)).sort(), ['modao', 'sofrencia']);
  assert.equal(rep.size, 2, 'continua 1 cadastro por música');
  const saved = JSON.parse(storage.getItem(STORAGE_KEY));
  assert.equal(saved.songs.length, 2);
  assert.equal(JSON.stringify(saved).split('[00:01.00]Linha').length - 1, 2, 'a letra fica guardada uma vez só por música');
});

test('só entra música que existe no Geral', () => {
  const rep = withSongs(1);
  assert.equal(rep.addToList('modao', k(99)), false);
  assert.equal(rep.addToList('nao-existe', k(1)), false);
});

test('mudar a letra muda em todos os repertórios onde a música está', () => {
  const rep = withSongs(1);
  rep.addToList('modao', k(1));
  rep.addToList('romanticas', k(1));
  const r = rep.updateSong(k(1), { lyrics: 'Primeira linha nova\nSegunda' });
  assert.equal(r.ok, true);
  for (const id of ['modao', 'romanticas', GERAL_ID]) {
    const keyInList = rep.getList(id).keys[0];
    assert.equal(rep.get(keyInList).plainLyrics, 'Primeira linha nova\nSegunda');
  }
  assert.equal(rep.get(k(1)).syncedLyrics, null, 'texto sem tempos vira letra de rolagem');
  assert.equal(rep.get(k(1)).edited, true);
});

test('letra com tempos [mm:ss] continua sincronizada depois de editar', () => {
  const rep = withSongs(1);
  rep.updateSong(k(1), { lyrics: '[00:02.00]Nova\n[00:05.00]Outra' });
  assert.equal(rep.get(k(1)).syncedLyrics, '[00:02.00]Nova\n[00:05.00]Outra');
  assert.equal(rep.get(k(1)).plainLyrics, null);
});

test('título, artista, tom, duração e observações ficam na música (centralizados)', () => {
  const rep = withSongs(1);
  rep.addToList('modao', k(1));
  const r = rep.updateSong(k(1), { title: '  Evidências ', artist: 'Chitãozinho & Xororó', tom: 'G', duration: 279, notes: 'Começa só voz e violão' });
  assert.equal(r.ok, true);
  const s = rep.get(k(1));
  assert.equal(s.title, 'Evidências');
  assert.equal(s.tom, 'G');
  assert.equal(s.duration, 279);
  assert.equal(s.notes, 'Começa só voz e violão');
  assert.equal(rep.updateSong(k(1), { title: '   ' }).error, 'sem-titulo');
  assert.equal(rep.updateSong(k(1), { tom: 'H#' }).error, 'tom');
  assert.equal(rep.updateSong(k(1), { lyrics: '   ' }).error, 'sem-letra');
  assert.equal(rep.get(k(1)).title, 'Evidências', 'erro não muda nada');
  assert.equal(rep.updateSong(k(1), { tom: '' }).ok, true);
  assert.equal(rep.get(k(1)).tom, '');
});

test('salvar de novo do LRCLIB não apaga tom nem observações', () => {
  const rep = withSongs(1);
  rep.updateSong(k(1), { tom: 'Am', notes: 'capo 2' });
  rep.add(song(1, { title: 'Música 1' }));
  assert.equal(rep.get(k(1)).tom, 'Am');
  assert.equal(rep.get(k(1)).notes, 'capo 2');
});

test('apagar a música do aparelho tira ela de todos os repertórios', () => {
  const rep = withSongs(2);
  rep.addToList('modao', k(1));
  rep.addToList('forro', k(1));
  assert.equal(rep.remove(k(1)), true);
  assert.deepEqual(rep.getList('modao').keys, []);
  assert.deepEqual(rep.getList('forro').keys, []);
  assert.deepEqual(rep.getList(GERAL_ID).keys, [k(2)]);
});

test('tirar de um estilo não apaga a música', () => {
  const rep = withSongs(1);
  rep.addToList('modao', k(1));
  assert.equal(rep.removeFromList('modao', k(1)), true);
  assert.equal(rep.has(k(1)), true);
  assert.deepEqual(rep.getList('modao').keys, []);
});

test('escolher os repertórios de uma música de uma vez', () => {
  const rep = withSongs(1);
  rep.addToList('forro', k(1));
  assert.equal(rep.setMemberships(k(1), ['modao', 'sofrencia', 'inexistente']), true);
  assert.deepEqual(rep.listsOf(k(1)), ['modao', 'sofrencia']);
  rep.setMemberships(k(1), []);
  assert.deepEqual(rep.listsOf(k(1)), []);
  assert.equal(rep.has(k(1)), true, 'continua no Geral');
});

/* ------------------------------------------------------------ categorias */

test('criar repertório novo, com descrição e ícone', () => {
  const rep = createRepertoire(memoryStorage());
  const r = rep.createList({ name: '  Festa junina ', description: 'Só pra junho', icon: 'fogueira' });
  assert.equal(r.ok, true);
  const list = rep.getList(r.id);
  assert.equal(list.name, 'Festa junina');
  assert.equal(list.description, 'Só pra junho');
  assert.equal(list.icon, 'fogueira');
  assert.equal(rep.lists().at(-1).id, r.id, 'entra no fim');
  assert.equal(rep.createList({ name: '' }).error, 'sem-nome');
  assert.equal(rep.createList({ name: 'modão' }).error, 'nome-repetido', 'ignora maiúsculas');
  assert.equal(rep.createList({ name: 'Repertório geral' }).error, 'nome-repetido');
});

test('renomear "Modão" para "Modão Sertanejo" mantém todas as músicas e o endereço', () => {
  const storage = memoryStorage();
  const rep = withSongs(3, storage);
  rep.addToList('modao', k(2));
  rep.addToList('modao', k(3));
  assert.equal(rep.updateList('modao', { name: 'Modão Sertanejo' }).ok, true);
  const again = createRepertoire(storage);
  const list = again.getList('modao');
  assert.equal(list.name, 'Modão Sertanejo');
  assert.deepEqual(list.keys, [k(2), k(3)]);
  assert.equal(again.lists().filter((l) => l.name.startsWith('Modão')).length, 1, 'não cria outro');
  assert.equal(rep.updateList('modao', { name: 'Sofrência' }).error, 'nome-repetido');
  assert.equal(rep.updateList('modao', { name: 'modão sertanejo' }).ok, true, 'pode mudar só maiúsculas do próprio nome');
});

test('o Geral pode trocar nome e descrição, mas não pode ser excluído', () => {
  const rep = withSongs(1);
  assert.equal(rep.updateList(GERAL_ID, { name: 'Todas as músicas', description: 'Tudo que eu canto' }).ok, true);
  assert.equal(rep.getList(GERAL_ID).name, 'Todas as músicas');
  assert.equal(rep.deleteList(GERAL_ID), false);
  assert.equal(rep.has(k(1)), true);
});

test('excluir um estilo não apaga as músicas dele', () => {
  const rep = withSongs(2);
  rep.addToList('forro', k(1));
  assert.equal(rep.deleteList('forro'), true);
  assert.equal(rep.getList('forro'), null);
  assert.equal(rep.has(k(1)), true);
  assert.equal(rep.lists().length, 9);
});

test('apagou todos os estilos: eles não voltam sozinhos', () => {
  const storage = memoryStorage();
  const rep = createRepertoire(storage);
  for (const l of rep.lists()) rep.deleteList(l.id);
  assert.equal(createRepertoire(storage).lists().length, 0);
});

test('mudar a ordem dos repertórios', () => {
  const rep = createRepertoire(memoryStorage());
  assert.equal(rep.moveList('modao', -1), true);
  assert.deepEqual(rep.lists().slice(0, 2).map((l) => l.id), ['modao', 'sertanejo']);
  assert.equal(rep.moveList('modao', -1), false, 'já é o primeiro');
  assert.equal(rep.moveList('piseiro', 1), false, 'já é o último');
  assert.equal(rep.moveList(GERAL_ID, 1), false, 'o Geral fica sempre no topo');
});

test('duplicar copia a ordem e as músicas, sem duplicar os cadastros', () => {
  const rep = withSongs(3);
  rep.addToList('modao', k(3));
  rep.addToList('modao', k(1));
  rep.updateList('modao', { description: 'Clássicos' });
  const r = rep.duplicateList('modao');
  assert.equal(r.ok, true);
  const copy = rep.getList(r.id);
  assert.equal(copy.name, 'Modão (cópia)');
  assert.equal(copy.description, 'Clássicos');
  assert.deepEqual(copy.keys, [k(3), k(1)]);
  assert.equal(rep.size, 3);
  assert.equal(rep.lists().findIndex((l) => l.id === r.id), rep.lists().findIndex((l) => l.id === 'modao') + 1, 'fica logo depois do original');
  assert.equal(rep.getList(rep.duplicateList('modao').id).name, 'Modão (cópia 2)');
  rep.removeFromList(r.id, k(1));
  assert.deepEqual(rep.getList('modao').keys, [k(3), k(1)], 'a cópia é independente');
});

test('duplicar o Geral cria um estilo com todas as músicas', () => {
  const rep = withSongs(2);
  const r = rep.duplicateList(GERAL_ID);
  assert.deepEqual(rep.getList(r.id).keys, [k(1), k(2)]);
  assert.equal(rep.getList(r.id).fixed, false);
});

/* ---------------------------------------------------- ordem dentro de um */

test('ordem das músicas dentro de um estilo é dele (não mexe no Geral)', () => {
  const rep = withSongs(3);
  for (const i of [1, 2, 3]) rep.addToList('modao', k(i));
  assert.equal(rep.moveInList('modao', k(3), -1), true);
  assert.deepEqual(rep.getList('modao').keys, [k(1), k(3), k(2)]);
  assert.deepEqual(rep.getList(GERAL_ID).keys, [k(1), k(2), k(3)]);
  assert.equal(rep.moveInList(GERAL_ID, k(1), 1), true, 'no Geral, mexe na ordem do Geral');
  assert.deepEqual(rep.getList(GERAL_ID).keys, [k(2), k(1), k(3)]);
});

test('ordenar de A a Z por título ou por artista', () => {
  const rep = createRepertoire(memoryStorage());
  rep.add(song(1, { title: 'Zé', artist: 'Bruno' }));
  rep.add(song(2, { title: 'Ana', artist: 'Carla' }));
  rep.add(song(3, { title: 'Évora', artist: 'Alice' }));
  for (const i of [1, 2, 3]) rep.addToList('modao', k(i));
  rep.sortList('modao', 'title');
  assert.deepEqual(rep.getList('modao').keys, [k(2), k(3), k(1)], 'acento não atrapalha');
  rep.sortList('modao', 'artist');
  assert.deepEqual(rep.getList('modao').keys, [k(3), k(1), k(2)]);
});

test('anterior / próxima / posição dentro de um repertório', () => {
  const rep = withSongs(4);
  for (const i of [4, 2]) rep.addToList('modao', k(i));
  assert.equal(rep.nextIn('modao', k(4)).key, k(2));
  assert.equal(rep.nextIn('modao', k(2)), null);
  assert.equal(rep.prevIn('modao', k(2)).key, k(4));
  assert.equal(rep.positionIn('modao', k(2)), 2);
  assert.equal(rep.positionIn('modao', k(1)), 0);
  assert.equal(rep.nextIn(GERAL_ID, k(1)).key, k(2));
});

/* ---------------------------------------------------------- segurança */

test('se o aparelho recusar gravar, nada muda', () => {
  const storage = memoryStorage();
  const rep = withSongs(1, storage);
  storage.failWrites = true;
  assert.equal(rep.addToList('modao', k(1)), false);
  assert.equal(rep.updateList('modao', { name: 'X' }).ok, false);
  assert.equal(rep.createList({ name: 'Nova' }).ok, false);
  assert.equal(rep.deleteList('modao'), false);
  assert.deepEqual(rep.getList('modao').keys, []);
  assert.equal(rep.getList('modao').name, 'Modão');
  assert.equal(rep.lists().length, 10);
});

test('repertório gravado pela versão antiga do app continua sendo lido junto (campo songs)', () => {
  const storage = memoryStorage();
  const rep = withSongs(2, storage);
  rep.addToList('modao', k(2));
  const saved = JSON.parse(storage.getItem(STORAGE_KEY));
  assert.ok(Array.isArray(saved.songs), 'quem ler só "songs" (versão anterior em outra aba) ainda acha as músicas');
  assert.equal(saved.version, 2);
});

test('estilo apontando para música que não existe mais é limpo ao abrir', () => {
  const doc = { version: 2, songs: [song(1)], geral: {}, lists: [{ id: 'x', name: 'X', description: '', icon: 'disco', keys: [k(1), k(55), k(1)] }] };
  const rep = createRepertoire(memoryStorage({ [STORAGE_KEY]: JSON.stringify(doc) }));
  assert.deepEqual(rep.getList('x').keys, [k(1)]);
});

test('avisa quem está ouvindo a cada mudança', () => {
  const rep = withSongs(1);
  let calls = 0;
  rep.subscribe(() => calls++);
  rep.addToList('modao', k(1));
  rep.updateList('modao', { description: 'oi' });
  rep.moveList('modao', 1);
  assert.equal(calls, 3);
});

/* --------------------------------------------------------- duração */

test('duração total: soma as conhecidas e estima as que não têm (média)', () => {
  assert.deepEqual(listDuration([{ duration: 200 }, { duration: 100 }]), { seconds: 300, approx: false });
  assert.deepEqual(listDuration([{ duration: 200 }, { duration: null }]), { seconds: 400, approx: true });
  assert.deepEqual(listDuration([{ duration: null }]), { seconds: 210, approx: true }, 'sem nenhuma: 3 min 30 s por música');
  assert.deepEqual(listDuration([]), { seconds: 0, approx: false });
});

test('formatos de tempo', () => {
  assert.equal(formatTotalTime(0), '0 min');
  assert.equal(formatTotalTime(300), '5 min');
  assert.equal(formatTotalTime(3900), '1 h 05 min');
  assert.equal(formatTotalTime(7200), '2 h');
  assert.equal(formatSongTime(279), '4:39');
  assert.equal(formatSongTime(null), '');
  assert.equal(parseSongTime('4:39'), 279);
  assert.equal(parseSongTime(' 3:05 '), 185);
  assert.equal(parseSongTime(''), null);
  assert.equal(parseSongTime('4:70'), undefined, 'inválido');
  assert.equal(parseSongTime('abc'), undefined);
  assert.ok(TONS.includes('G') && TONS.includes('F#m') && TONS.includes('Bb'));
});

/* ------------------------------------------------------- exemplos */

test('exemplos (edição padrão): entram uma vez, em estilos, e podem ser apagados', async () => {
  const { seedExamples, EXEMPLOS } = await import('../js/exemplos.js');
  const storage = memoryStorage();
  const rep = createRepertoire(storage);
  assert.equal(seedExamples(rep, storage), true);
  assert.equal(rep.size, 3);
  assert.equal(rep.get('exemplo:estrada-de-terra').source, 'exemplo');
  assert.deepEqual(rep.listsOf('exemplo:estrada-de-terra'), ['sertanejo', 'animadas']);
  assert.ok(EXEMPLOS.every((e) => e.syncedLyrics.startsWith('[00:04.00]')));
  rep.remove('exemplo:estrada-de-terra');
  assert.equal(seedExamples(rep, storage), false, 'não volta depois de apagar');
  assert.equal(rep.size, 2);
});

test('exemplos não entram se a pessoa já tem músicas', async () => {
  const { seedExamples } = await import('../js/exemplos.js');
  const storage = memoryStorage();
  const rep = withSongs(1, storage);
  assert.equal(seedExamples(rep, storage), false);
  assert.equal(rep.size, 1);
});
