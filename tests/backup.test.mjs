// Testes de exportar/importar (JSON e CSV) e backup. Rode com: npm test
import test from 'node:test';
import assert from 'node:assert/strict';
import { toCSV, parseCSV, exportBackup, parseBackupFile, songsCSV, setlistsCSV, historyCSV, importCSV, planJsonImport, BackupError } from '../js/backup.js';
import { createStore, memoryAdapter } from '../js/store.js';

function clock(start = '2026-12-10T12:00:00.000Z') {
  let t = Date.parse(start);
  return () => new Date((t += 1000)).toISOString();
}
async function store(now = clock()) {
  let n = 0;
  const s = createStore({ adapter: memoryAdapter(), now, uid: (p) => `${p}-${++n}`, saveDelay: 0 });
  await s.load();
  return s;
}

test('CSV: aspas, ponto e vírgula, quebras de linha e acentos ida e volta', () => {
  const rows = [
    ['título', 'letra'],
    ['Evidências', 'linha 1\nlinha "2"; fim'],
    ['', 'só letra'],
  ];
  const csv = toCSV(rows);
  assert.ok(csv.startsWith('﻿'), 'BOM para o Excel abrir com acentos');
  assert.deepEqual(parseCSV(csv), rows);
  assert.deepEqual(parseCSV('a,b\r\n1,"x,y"\r\n'), [['a', 'b'], ['1', 'x,y']], 'aceita vírgula também');
});

test('backup completo: exporta tudo e lê de volta', async () => {
  const s = await store();
  s.saveSong({ id: 'lrclib:1', source: 'lrclib', title: 'Um', artist: 'A', syncedLyrics: '[00:01.00]x', offset: 0.75, animation: 'word' });
  const rep = s.createSetlist({ name: 'Show', songIds: ['lrclib:1'] });
  s.saveShow({ name: 'Bar', status: 'realizada', date: '2026-12-01', playedSongIds: ['lrclib:1'], durationSec: 3000 });
  const text = exportBackup(s.snapshot(), { settings: { fontSize: 60 }, appVersion: '2.0.0', now: '2026-12-10T12:00:00.000Z' });
  const parsed = parseBackupFile(text);
  assert.equal(parsed.kind, 'backup');
  assert.equal(parsed.settings.fontSize, 60);
  assert.equal(parsed.data.songs['lrclib:1'].offset, 0.75);
  assert.equal(parsed.data.songs['lrclib:1'].animation, 'word');
  assert.deepEqual(parsed.data.setlists[rep].songIds, ['lrclib:1']);
});

test('arquivo inválido gera mensagem clara', () => {
  assert.throws(() => parseBackupFile('isso não é json'), (e) => e instanceof BackupError && /não é um backup/i.test(e.message));
  assert.throws(() => parseBackupFile('{"oi":1}'), BackupError);
});

test('importar JSON de outro aparelho: música igual com outro id é unificada, não duplicada', async () => {
  const s = await store();
  s.saveSong({ id: 'colada:aaa', source: 'colada', title: 'Evidências', artist: 'Chitãozinho & Xororó', plainLyrics: 'x' });
  const other = await store(clock('2026-12-11T00:00:00.000Z'));
  other.saveSong({ id: 'colada:bbb', source: 'colada', title: ' evidencias ', artist: 'Chitãozinho & Xororó', plainLyrics: 'x nova' });
  other.saveSong({ id: 'lrclib:9', source: 'lrclib', title: 'Nova', artist: 'B', plainLyrics: 'y' });
  other.createSetlist({ name: 'Do outro', songIds: ['colada:bbb', 'lrclib:9'] });
  const plan = planJsonImport(s.snapshot(), other.snapshot());
  assert.equal(plan.duplicates, 1);
  const summary = s.mergeIn(plan.data);
  assert.equal(s.songs().length, 2, 'sem duplicata');
  assert.equal(s.song('colada:aaa').plainLyrics, 'x nova', 'vale a versão mais recente');
  const imported = s.setlists().find((r) => r.name === 'Do outro');
  assert.deepEqual(imported.songIds, ['colada:aaa', 'lrclib:9'], 'repertório aponta para a música existente');
  assert.ok(summary.added >= 2);
});

test('CSV de músicas: exporta e importa, ignorando as repetidas', async () => {
  const s = await store();
  s.saveSong({ id: 'x', title: 'Modão', artist: 'Dupla', plainLyrics: 'Verso 1\n\nVerso 2', key: 'Ré', duration: 215, category: 'cat-modao', notes: 'n; "aspas"' });
  const csv = songsCSV(s.snapshot());
  const target = await store();
  target.saveSong({ id: 'ja', title: 'modao', artist: 'dupla', plainLyrics: 'outra' });
  const r = importCSV(target.snapshot(), csv, { now: '2026-12-10T12:00:00.000Z', uid: () => 'novo-1' });
  assert.equal(r.type, 'músicas');
  assert.equal(r.duplicates, 1);
  assert.equal(Object.keys(r.data.songs).length, 0);

  const empty = await store();
  const r2 = importCSV(empty.snapshot(), csv, { now: '2026-12-10T12:00:00.000Z', uid: () => 'novo-1' });
  assert.equal(r2.added, 1);
  const song = Object.values(r2.data.songs)[0];
  assert.equal(song.plainLyrics, 'Verso 1\n\nVerso 2');
  assert.equal(song.duration, 215);
  assert.equal(song.category, 'cat-modao');
  assert.equal(song.notes, 'n; "aspas"');
});

test('CSV de repertórios e histórico: exporta com nomes legíveis e importa ligando às músicas', async () => {
  const s = await store();
  s.saveSong({ id: 'a', title: 'Primeira', artist: 'X', plainLyrics: '1' });
  s.saveSong({ id: 'b', title: 'Segunda', artist: 'Y', plainLyrics: '2' });
  const rep = s.createSetlist({ name: 'Sábado', songIds: ['b', 'a'] });
  s.saveShow({ name: 'Festa', place: 'Clube', date: '2026-12-01', time: '21:00', status: 'realizada', durationSec: 3725, setlistId: rep, playedSongIds: ['b'], notes: 'ótimo' });

  const repCsv = setlistsCSV(s.snapshot());
  assert.match(repCsv, /Sábado;;sim;1;Segunda;Y/);
  const histCsv = historyCSV(s.snapshot());
  assert.match(histCsv, /Festa;Clube;01\/12\/2026;21:00;1:02:05/);

  const fresh = await store();
  fresh.saveSong({ id: 'a2', title: 'Primeira', artist: 'X', plainLyrics: '1' });
  fresh.saveSong({ id: 'b2', title: 'Segunda', artist: 'Y', plainLyrics: '2' });
  let n = 0;
  const r = importCSV(fresh.snapshot(), repCsv, { now: '2026-12-10T12:00:00.000Z', uid: (p) => `${p}-${++n}` });
  assert.equal(r.type, 'repertórios');
  const imported = Object.values(r.data.setlists)[0];
  assert.deepEqual(imported.songIds, ['b2', 'a2']);

  const h = importCSV(fresh.snapshot(), histCsv, { now: '2026-12-10T12:00:00.000Z', uid: (p) => `${p}-${++n}` });
  assert.equal(h.type, 'histórico');
  const show = Object.values(h.data.shows)[0];
  assert.equal(show.durationSec, 3725);
  assert.equal(show.date, '2026-12-01');
  assert.deepEqual(show.playedSongIds, ['b2']);

  const again = importCSV({ ...fresh.snapshot(), shows: h.data.shows }, histCsv, { now: '2026-12-10T12:00:00.000Z', uid: (p) => `${p}-${++n}` });
  assert.equal(again.duplicates, 1, 'mesmo show (nome+data+hora) não entra duas vezes');
});

test('CSV desconhecido é recusado com explicação', async () => {
  const s = await store();
  assert.throws(() => importCSV(s.snapshot(), 'coluna;outra\n1;2'), (e) => e instanceof BackupError && /colunas/i.test(e.message));
});

test('importar não desfaz frases e categorias padrão que a usuária editou ou apagou', async () => {
  const s = await store(clock('2026-12-10T12:00:00.000Z'));
  s.savePhrase({ ...s.phrases().find((p) => p.id === 'frase-001'), text: 'Minha versão' });
  s.deletePhrase('frase-002');
  s.saveSong({ id: 'x', title: 'X', artist: 'Y', plainLyrics: 'z' });
  const csv = songsCSV(s.snapshot());
  const empty = await store(clock('2026-12-12T00:00:00.000Z'));
  const r = importCSV(empty.snapshot(), csv, { now: '2026-12-12T00:00:00.000Z', uid: () => 'novo' });
  s.mergeIn(r.data);
  assert.equal(s.phrases().find((p) => p.id === 'frase-001').text, 'Minha versão');
  assert.equal(s.phrases().find((p) => p.id === 'frase-002'), undefined);
});
