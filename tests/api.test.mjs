// Testes do cliente LRCLIB e do proxy, com fetch simulado. Rode com: npm test
import test from 'node:test';
import assert from 'node:assert/strict';
import { createLrclibClient, parseRetryAfter, sortAndDedupe, normalizeTrack, LrclibError } from '../js/api.js';
import { handleLrclibProxy } from '../proxy/lrclib-proxy.mjs';
import { LRCLIB_CLIENT } from '../js/config.js';
import { SEARCH_EVIDENCIAS, SEARCH_TREM, BY_ID } from './fixtures/lrclib.mjs';

const jsonResponse = (status, body, headers = {}) =>
  new Response(JSON.stringify(body), { status, headers: { 'Content-Type': 'application/json', ...headers } });

function fakeFetch(handler) {
  const calls = [];
  const fn = async (url, init) => {
    calls.push({ url: String(url), init });
    return handler(String(url), init, calls.length);
  };
  fn.calls = calls;
  return fn;
}

const noSleep = async () => {};

test('busca envia o header Lrclib-Client e coloca as sincronizadas primeiro', async () => {
  const fetchImpl = fakeFetch(() => jsonResponse(200, SEARCH_EVIDENCIAS));
  const api = createLrclibClient({ fetchImpl, sleep: noSleep });
  const results = await api.search('evidencias chitaozinho');

  const call = fetchImpl.calls[0];
  assert.equal(call.url, 'https://lrclib.net/api/search?q=evidencias+chitaozinho');
  assert.equal(call.init.headers['Lrclib-Client'], LRCLIB_CLIENT);

  const firstPlain = results.findIndex((r) => !r.hasSynced);
  assert.ok(firstPlain > 0, 'tem resultado sem tempos');
  assert.ok(results.slice(firstPlain).every((r) => !r.hasSynced), 'sincronizadas vêm antes');
  assert.equal(results[0].id, 14962324, 'mantém a relevância do LRCLIB dentro do grupo');
});

test('busca remove versões repetidas (mesmo título, artista, duração e tipo)', () => {
  const tracks = SEARCH_EVIDENCIAS.map(normalizeTrack);
  const unique = sortAndDedupe(tracks);
  // 6633890 e 21429774 são iguais (Evidências, Chitãozinho & Xororó, 296 s, sincronizada)
  assert.ok(unique.some((t) => t.id === 6633890));
  assert.ok(!unique.some((t) => t.id === 21429774));
  assert.ok(unique.length < tracks.length);
});

test('"Trem das Onze": versões sem tempos vão para depois das sincronizadas', async () => {
  const api = createLrclibClient({ fetchImpl: fakeFetch(() => jsonResponse(200, SEARCH_TREM)), sleep: noSleep });
  const results = await api.search('trem das onze adoniran');
  assert.deepEqual(
    results.map((r) => [r.id, r.hasSynced]),
    [
      [2694036, true],
      [24574104, true],
      [10727799, false],
    ],
  );
});

test('instrumentais e registros sem letra ficam por último', () => {
  const list = sortAndDedupe(
    [
      { id: 1, trackName: 'A', artistName: 'X', duration: 100, instrumental: true },
      { id: 2, trackName: 'B', artistName: 'X', duration: 100, plainLyrics: 'oi' },
      { id: 3, trackName: 'C', artistName: 'X', duration: 100 },
      { id: 4, trackName: 'D', artistName: 'X', duration: 100, syncedLyrics: '[00:01.00]oi' },
    ].map(normalizeTrack),
  );
  assert.deepEqual(list.map((t) => t.id), [4, 2, 1, 3]);
});

test('getLyrics usa /api/get/{id} e confere o status antes de ler', async () => {
  const fetchImpl = fakeFetch((url) => {
    const id = url.split('/').pop();
    return BY_ID.has(id)
      ? jsonResponse(200, BY_ID.get(id))
      : jsonResponse(404, { message: 'Failed to find specified track', name: 'TrackNotFound', statusCode: 404 });
  });
  const api = createLrclibClient({ fetchImpl, sleep: noSleep });

  const track = await api.getLyrics(10727799);
  assert.equal(fetchImpl.calls[0].url, 'https://lrclib.net/api/get/10727799');
  assert.equal(track.hasSynced, false);
  assert.equal(track.hasPlain, true);

  await assert.rejects(api.getLyrics(1), (e) => e instanceof LrclibError && e.kind === 'not-found' && e.status === 404);
  await assert.rejects(api.getLyrics('abc'), (e) => e.kind === 'invalid');
});

test('respeita Retry-After em 429/503 e tenta de novo', async () => {
  const waits = [];
  const fetchImpl = fakeFetch((url, init, n) =>
    n === 1
      ? jsonResponse(503, { message: 'The server is busy, please retry in a moment', name: 'ServerOverloaded' }, { 'Retry-After': '1' })
      : n === 2
        ? jsonResponse(429, {}, { 'Retry-After': '2' })
        : jsonResponse(200, SEARCH_TREM),
  );
  const api = createLrclibClient({
    fetchImpl,
    sleep: async (ms) => waits.push(ms),
    onWait: () => {},
  });
  const results = await api.search('trem');
  assert.equal(results.length, 3);
  assert.deepEqual(waits, [1000, 2000]);
});

test('desiste se o LRCLIB continuar ocupado ou pedir espera longa demais', async () => {
  const api = createLrclibClient({
    fetchImpl: fakeFetch(() => jsonResponse(429, {}, { 'Retry-After': '120' })),
    sleep: noSleep,
  });
  await assert.rejects(api.search('x'), (e) => e.kind === 'busy' && e.retryAfterMs === 120000);

  const api2 = createLrclibClient({ fetchImpl: fakeFetch(() => jsonResponse(503, {})), sleep: noSleep, maxRetries: 2 });
  await assert.rejects(api2.search('x'), (e) => e.kind === 'busy');
});

test('parseRetryAfter entende segundos e datas HTTP', () => {
  assert.equal(parseRetryAfter('3'), 3000);
  assert.equal(parseRetryAfter(null), null);
  assert.equal(parseRetryAfter('abc'), null);
  const now = Date.parse('2026-12-09T22:00:00Z');
  assert.equal(parseRetryAfter('Wed, 09 Dec 2026 22:00:05 GMT', now), 5000);
});

test('se a chamada direta falhar por rede/CORS, usa o proxy e continua nele', async () => {
  const fetchImpl = fakeFetch((url) => {
    if (url.startsWith('https://')) throw new TypeError('Failed to fetch');
    return jsonResponse(200, SEARCH_TREM, { 'X-Letra-Palco-Proxy': '1' });
  });
  const api = createLrclibClient({ fetchImpl, sleep: noSleep });
  const results = await api.search('trem das onze');
  assert.equal(results.length, 3);
  assert.equal(fetchImpl.calls[1].url, '/api/lrclib?endpoint=search&q=trem+das+onze');
  assert.equal(api.route, 'proxy');

  await api.search('outra');
  assert.equal(fetchImpl.calls[2].url, '/api/lrclib?endpoint=search&q=outra');
});

test('sem proxy publicado (ex.: GitHub Pages), mostra erro de rede', async () => {
  const fetchImpl = fakeFetch((url) => {
    if (url.startsWith('https://')) throw new TypeError('Failed to fetch');
    return new Response('<h1>404</h1>', { status: 404, headers: { 'Content-Type': 'text/html' } });
  });
  const api = createLrclibClient({ fetchImpl, sleep: noSleep });
  await assert.rejects(api.search('x'), (e) => e.kind === 'network');
});

test('cancelamento (AbortController) não vira mensagem de erro', async () => {
  const controller = new AbortController();
  const fetchImpl = fakeFetch((url, init) => {
    controller.abort();
    throw init.signal.reason;
  });
  const api = createLrclibClient({ fetchImpl, sleep: noSleep });
  await assert.rejects(api.search('x', { signal: controller.signal }), (e) => e.name === 'AbortError');
  assert.equal(fetchImpl.calls.length, 1, 'não tenta o proxy depois de cancelar');
});

// ---------- proxy ----------

test('proxy: só aceita search e get, com parâmetros válidos', async () => {
  const fetchImpl = fakeFetch(() => jsonResponse(200, []));
  const call = (qs, method = 'GET') => handleLrclibProxy(new Request(`https://site.app/api/lrclib?${qs}`, { method }), { fetchImpl });

  assert.equal((await call('endpoint=outro')).status, 400);
  assert.equal((await call('endpoint=search&q=')).status, 400);
  assert.equal((await call('endpoint=get&id=../../x')).status, 400);
  assert.equal((await call('endpoint=search&q=oi', 'POST')).status, 405);
  assert.equal(fetchImpl.calls.length, 0, 'pedidos inválidos não chegam ao LRCLIB');

  const ok = await call('endpoint=search&q=aquarela toquinho');
  assert.equal(ok.status, 200);
  assert.equal(ok.headers.get('X-Letra-Palco-Proxy'), '1');
  assert.equal(ok.headers.get('Cache-Control'), 'no-store');
  assert.equal(fetchImpl.calls[0].url, 'https://lrclib.net/api/search?q=aquarela+toquinho');
  assert.equal(fetchImpl.calls[0].init.headers['Lrclib-Client'], LRCLIB_CLIENT);
});

test('proxy: repassa status e Retry-After do LRCLIB', async () => {
  const fetchImpl = fakeFetch(() => jsonResponse(503, { message: 'busy' }, { 'Retry-After': '1' }));
  const res = await handleLrclibProxy(new Request('https://site.app/api/lrclib?endpoint=get&id=123'), { fetchImpl });
  assert.equal(res.status, 503);
  assert.equal(res.headers.get('Retry-After'), '1');
  assert.equal(fetchImpl.calls[0].url, 'https://lrclib.net/api/get/123');
});

test('proxy: falha de rede vira 502', async () => {
  const fetchImpl = fakeFetch(() => {
    throw new TypeError('down');
  });
  const res = await handleLrclibProxy(new Request('https://site.app/api/lrclib?endpoint=get&id=1'), { fetchImpl });
  assert.equal(res.status, 502);
});
