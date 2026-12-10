// Testes da cópia na nuvem (função da Netlify e código de recuperação). Rode com: npm test
import test from 'node:test';
import assert from 'node:assert/strict';
import { handle } from '../netlify/functions/nuvem.mjs';
import { newCode, normalizeCode, formatCode, makeBackup, backupSummary, createCloud, CODE_ALPHABET } from '../js/nuvem.js';

/** Armazenamento de mentira, igual ao do Netlify Blobs (get/set). */
function fakeStore() {
  const map = new Map();
  return {
    map,
    async get(key) {
      return map.has(key) ? map.get(key) : null;
    },
    async set(key, value) {
      map.set(key, value);
      return { modified: true };
    },
  };
}
const req = (method, code, body) => new Request('https://x.test/api/nuvem', { method, headers: code ? { 'x-codigo': code } : {}, body });

/* ---------------------------------------------------- função da Netlify */

test('função: sem código válido, recusa', async () => {
  const store = fakeStore();
  assert.equal((await handle(req('GET', null), store)).status, 400);
  assert.equal((await handle(req('GET', 'ABC'), store)).status, 400);
  assert.equal((await handle(req('GET', 'OOOO-IIII-1111-0000'), store)).status, 400, 'letras confusas não existem no código');
});

test('função: guarda e devolve a cópia; a chave guardada não é o código', async () => {
  const store = fakeStore();
  const code = 'K7QM-3XRA-9PZD-4HTW';
  assert.equal((await handle(req('GET', code), store)).status, 404);
  const put = await handle(req('PUT', code, JSON.stringify({ oi: 1 })), store);
  assert.equal(put.status, 200);
  assert.ok((await put.json()).savedAt);
  const [key] = [...store.map.keys()];
  assert.match(key, /^[0-9a-f]{64}$/, 'chave é o hash do código');
  assert.ok(!key.includes('K7QM'));
  const get = await handle(req('GET', 'k7qm 3xra 9pzd 4htw'), store);
  assert.equal(get.status, 200, 'código digitado em minúsculas e com espaços também vale');
  assert.deepEqual(await get.json(), { oi: 1 });
  assert.equal(get.headers.get('cache-control'), 'no-store');
});

test('função: recusa conteúdo que não é JSON, grande demais ou método estranho', async () => {
  const store = fakeStore();
  const code = 'K7QM-3XRA-9PZD-4HTW';
  assert.equal((await handle(req('PUT', code, 'não é json'), store)).status, 400);
  assert.equal((await handle(req('PUT', code, JSON.stringify({ x: 'a'.repeat(6 * 1024 * 1024) })), store)).status, 413);
  assert.equal((await handle(req('DELETE', code), store)).status, 405);
  assert.equal(store.map.size, 0);
});

/* ------------------------------------------------- código de recuperação */

test('código novo: 16 caracteres sem letras confusas, em grupos de 4', () => {
  const codes = new Set();
  for (let i = 0; i < 200; i++) {
    const c = newCode();
    assert.match(c, /^[23456789ABCDEFGHJKMNPQRSTUVWXYZ]{4}(-[23456789ABCDEFGHJKMNPQRSTUVWXYZ]{4}){3}$/);
    codes.add(c);
  }
  assert.equal(codes.size, 200, 'não repete');
  assert.equal(CODE_ALPHABET.length, 31);
});

test('código digitado de qualquer jeito é entendido', () => {
  assert.equal(normalizeCode(' k7qm-3xra 9pzd.4htw '), 'K7QM3XRA9PZD4HTW');
  assert.equal(normalizeCode('K7QM3XRA9PZD4HT'), null, 'faltando caractere');
  assert.equal(normalizeCode('K7QM-3XRA-9PZD-4HT0'), null, 'zero não existe no código');
  assert.equal(formatCode('K7QM3XRA9PZD4HTW'), 'K7QM-3XRA-9PZD-4HTW');
});

/* --------------------------------------------------------- a cópia */

const sampleBackup = () =>
  makeBackup({
    repertoire: JSON.stringify({ version: 1, songs: [{ key: 'lrclib:1', title: 'Um' }, { key: 'lrclib:2', title: 'Dois' }] }),
    settings: JSON.stringify({ fontSize: 60 }),
    estrada: { shows: { a: {}, b: {} }, places: { p: {} } },
    now: '2026-12-10T18:00:00.000Z',
  });

test('a cópia leva repertório, ajustes e Minha estrada; o resumo conta certo', () => {
  const b = sampleBackup();
  assert.equal(b.kind, 'nuvem');
  assert.deepEqual(backupSummary(b), { songs: 2, shows: 2, places: 1, savedAt: '2026-12-10T18:00:00.000Z' });
  assert.equal(backupSummary({}).songs, 0);
});

function fakeLocal() {
  const m = new Map();
  return { getItem: (k) => (m.has(k) ? m.get(k) : null), setItem: (k, v) => m.set(k, String(v)), removeItem: (k) => m.delete(k), m };
}

test('cópia automática: só envia quando algo mudou, e não antes de ligar', async () => {
  const sent = [];
  let data = { n: 1 };
  const fetch = async (url, opts) => {
    sent.push(opts);
    return new Response(JSON.stringify({ ok: true, savedAt: '2026-12-10T18:00:00.000Z' }), { status: 200 });
  };
  const cloud = createCloud({ fetch, storage: fakeLocal(), collect: () => ({ ...data }), online: () => true });
  assert.equal(await cloud.save(), 'off', 'desligada não envia nada');
  const code = cloud.enable();
  assert.match(code, /^\w{4}-\w{4}-\w{4}-\w{4}$/);
  assert.equal(await cloud.save(), 'saved');
  assert.equal(sent[0].method, 'PUT');
  assert.equal(sent[0].headers['X-Codigo'], code);
  assert.equal(await cloud.save(), 'same', 'sem mudança, não reenvia');
  data = { n: 2 };
  assert.equal(await cloud.save(), 'saved');
  assert.equal(sent.length, 2);
  assert.equal(cloud.state.lastSavedAt, '2026-12-10T18:00:00.000Z');
});

test('cópia automática: sem internet espera; erro do servidor é avisado', async () => {
  let online = false;
  let status = 500;
  const cloud = createCloud({ fetch: async () => new Response('{}', { status }), storage: fakeLocal(), collect: () => ({ a: 1 }), online: () => online });
  cloud.enable();
  assert.equal(await cloud.save(), 'offline');
  online = true;
  assert.equal(await cloud.save(), 'error');
  status = 200;
  assert.equal(await cloud.save(), 'saved');
});

test('recuperar: código errado avisa; certo devolve a cópia e passa a usar o código', async () => {
  const store = fakeStore();
  const good = 'K7QM-3XRA-9PZD-4HTW';
  await handle(req('PUT', good, JSON.stringify(sampleBackup())), store);
  const fetch = async (url, opts) => handle(new Request('https://x.test/api/nuvem', { method: opts.method, headers: opts.headers, body: opts.body }), store);
  const local = fakeLocal();
  const cloud = createCloud({ fetch, storage: local, collect: () => ({}), online: () => true });
  await assert.rejects(cloud.fetchBackup('22222222'), /código/i);
  await assert.rejects(cloud.fetchBackup('2222-2222-2222-2222'), /não encontrei/i);
  const b = await cloud.fetchBackup('k7qm3xra9pzd4htw');
  assert.equal(backupSummary(b).songs, 2);
  cloud.useCode('k7qm3xra9pzd4htw', b);
  assert.equal(cloud.state.code, good);
  assert.equal(await cloud.save(), 'saved', 'depois de recuperar, continua salvando com o mesmo código');
});
