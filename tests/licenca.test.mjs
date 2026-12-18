// Testes do acesso no app (edição padrão): teste grátis, ativação, vencimento e show sem internet.
import test from 'node:test';
import assert from 'node:assert/strict';
import { createLicense, LICENSE_KEY } from '../js/licenca.js';

const DAY = 86400000;
const T0 = Date.parse('2026-12-18T12:00:00Z');

function memoryStorage(initial = {}) {
  const data = new Map(Object.entries(initial));
  return { data, getItem: (k) => (data.has(k) ? data.get(k) : null), setItem: (k, v) => data.set(k, String(v)), removeItem: (k) => data.delete(k) };
}

/** Servidor de mentira: responde conforme a tabela de códigos. */
function fakeServer(table) {
  const calls = [];
  const fetch = async (url, opts) => {
    calls.push({ url, headers: opts.headers });
    if (table === 'rede') throw new TypeError('Failed to fetch');
    const code = opts.headers['X-Licenca'];
    const r = table[code];
    if (!r) return new Response(JSON.stringify({ erro: 'nao-existe' }), { status: 404 });
    if (r.status) return new Response(JSON.stringify(r.body || {}), { status: r.status });
    return new Response(JSON.stringify({ ok: true, validoAte: r.validoAte ?? null, max: 3, aparelhos: 1 }), { status: 200 });
  };
  return { fetch, calls };
}

function setup({ table = {}, start = T0, storage = memoryStorage(), online = true } = {}) {
  let now = start;
  let isOnline = online;
  const server = fakeServer(table);
  const lic = createLicense({
    storage,
    fetch: server.fetch,
    now: () => now,
    online: () => isOnline,
    trialDays: 7,
    graceDays: 7,
    offlineDays: 30,
    random: (arr) => arr.fill(7),
  });
  return {
    lic,
    storage,
    server,
    advance: (ms) => (now += ms),
    setOnline: (v) => (isOnline = v),
  };
}

const CODE = 'K7QM-3XRA-9PZD-4HTW';
const NORM = 'K7QM3XRA9PZD4HTW';

test('primeira vez: 7 dias de teste grátis, liberado', () => {
  const { lic } = setup();
  assert.deepEqual(lic.status(), { kind: 'teste', daysLeft: 7 });
  assert.equal(lic.allowed(), true);
});

test('o teste acaba depois de 7 dias (e não reinicia ao abrir de novo)', () => {
  const { lic, storage, advance } = setup();
  advance(6 * DAY + 1);
  assert.equal(lic.status().daysLeft, 1);
  advance(DAY);
  assert.equal(lic.status().kind, 'bloqueada');
  assert.equal(lic.allowed(), false);
  const again = createLicense({ storage, fetch: async () => {}, now: () => T0 + 8 * DAY, online: () => true });
  assert.equal(again.status().kind, 'bloqueada', 'o começo do teste fica guardado');
});

test('ativar com código certo (assinatura sem vencimento): liberado', async () => {
  const { lic, server } = setup({ table: { [NORM]: {} } });
  const r = await lic.activate(` ${CODE.toLowerCase()} `);
  assert.deepEqual(r, { ok: true });
  assert.equal(lic.status().kind, 'ativa');
  assert.equal(lic.code, CODE);
  assert.equal(server.calls[0].headers['X-Licenca'], NORM);
  assert.match(server.calls[0].headers['X-Aparelho'], /^[a-f0-9]{32}$/);
});

test('ativar: formato errado nem consulta o servidor', async () => {
  const { lic, server } = setup();
  assert.deepEqual(await lic.activate('ABC'), { ok: false, error: 'formato' });
  assert.equal(server.calls.length, 0);
});

test('ativar: código que não existe, cancelado, aparelhos demais, sem internet', async () => {
  const table = { AAAAAAAAAAAAAAAA: { status: 403, body: { erro: 'cancelado' } }, BBBBBBBBBBBBBBBB: { status: 403, body: { erro: 'aparelhos', max: 3 } } };
  const { lic, setOnline } = setup({ table });
  assert.deepEqual(await lic.activate('ZZZZ-ZZZZ-ZZZZ-ZZZZ'), { ok: false, error: 'nao-existe' });
  assert.deepEqual(await lic.activate('AAAA-AAAA-AAAA-AAAA'), { ok: false, error: 'cancelado' });
  assert.deepEqual(await lic.activate('BBBB-BBBB-BBBB-BBBB'), { ok: false, error: 'aparelhos', max: 3 });
  setOnline(false);
  assert.deepEqual(await lic.activate(CODE), { ok: false, error: 'offline' });
  assert.equal(lic.status().kind, 'teste', 'erro não muda nada');
});

test('ativar: falha de rede', async () => {
  const { lic } = setup({ table: 'rede' });
  assert.deepEqual(await lic.activate(CODE), { ok: false, error: 'rede' });
});

test('com data: ativa até vencer, depois 7 dias de tolerância, depois vencida', async () => {
  const until = T0 + 30 * DAY;
  const { lic, advance } = setup({ table: { [NORM]: { validoAte: new Date(until).toISOString() } } });
  await lic.activate(CODE);
  assert.deepEqual(lic.status(), { kind: 'ativa', until, daysLeft: 30 });
  advance(31 * DAY);
  const st = lic.status();
  assert.equal(st.kind, 'tolerancia');
  assert.equal(lic.allowed(), true, 'show sem internet ou pagamento atrasado: ainda funciona');
  advance(7 * DAY);
  assert.equal(lic.status().kind, 'vencida');
  assert.equal(lic.allowed(), false);
});

test('ativar código já vencido: guarda, mas avisa que venceu', async () => {
  const { lic } = setup({ table: { [NORM]: { validoAte: new Date(T0 - 30 * DAY).toISOString() } } });
  const r = await lic.activate(CODE);
  assert.deepEqual(r, { ok: true });
  assert.equal(lic.status().kind, 'vencida');
});

test('assinatura sem vencimento e sem internet por mais de 30 dias: pede para conectar uma vez', async () => {
  const { lic, advance, setOnline } = setup({ table: { [NORM]: {} } });
  await lic.activate(CODE);
  setOnline(false);
  advance(29 * DAY);
  assert.equal(lic.status().kind, 'ativa');
  advance(2 * DAY);
  assert.equal(lic.status().kind, 'conferir');
  assert.equal(lic.allowed(), false);
  setOnline(true);
  assert.equal(await lic.refresh(), 'ok');
  assert.equal(lic.status().kind, 'ativa');
});

test('conferir de novo: no máximo a cada 6 h (a não ser que force); sem internet não faz nada', async () => {
  const { lic, server, advance, setOnline } = setup({ table: { [NORM]: {} } });
  await lic.activate(CODE);
  assert.equal(await lic.refresh(), 'cedo');
  advance(7 * 3600 * 1000);
  setOnline(false);
  assert.equal(await lic.refresh(), 'offline');
  setOnline(true);
  assert.equal(await lic.refresh(), 'ok');
  assert.equal(await lic.refresh({ force: true }), 'ok');
  assert.equal(server.calls.length, 3);
});

test('renovou no painel: o app pega a data nova', async () => {
  const table = { [NORM]: { validoAte: new Date(T0 + 10 * DAY).toISOString() } };
  const { lic, advance } = setup({ table });
  await lic.activate(CODE);
  table[NORM] = { validoAte: new Date(T0 + 40 * DAY).toISOString() };
  advance(9 * DAY);
  await lic.refresh();
  assert.equal(lic.status().until, T0 + 40 * DAY);
});

test('cancelado no painel: bloqueia na próxima conferida', async () => {
  const table = { [NORM]: {} };
  const { lic, advance } = setup({ table });
  await lic.activate(CODE);
  table[NORM] = { status: 403, body: { erro: 'cancelado' } };
  advance(7 * 3600 * 1000);
  assert.equal(await lic.refresh(), 'revogado');
  assert.deepEqual(lic.status(), { kind: 'vencida', reason: 'cancelado' });
});

test('servidor fora do ar na conferida: não bloqueia ninguém', async () => {
  const table = { [NORM]: {} };
  const { lic, advance, server } = setup({ table });
  await lic.activate(CODE);
  server.calls.length = 0;
  advance(7 * 3600 * 1000);
  table[NORM] = { status: 500 };
  assert.equal(await lic.refresh(), 'rede');
  assert.equal(lic.status().kind, 'ativa');
});

test('guarda no aparelho; trocar código volta para o teste', async () => {
  const storage = memoryStorage();
  const { lic } = setup({ storage, table: { [NORM]: {} } });
  await lic.activate(CODE);
  const again = createLicense({ storage, fetch: async () => {}, now: () => T0 + DAY, online: () => true });
  assert.equal(again.status().kind, 'ativa');
  again.forget();
  assert.equal(again.status().kind, 'teste');
  assert.equal(again.code, null);
});

test('armazenamento estragado: começa do zero sem quebrar', () => {
  const { lic } = setup({ storage: memoryStorage({ [LICENSE_KEY]: '{oops' }) });
  assert.equal(lic.status().kind, 'teste');
});

test('avisa quem está ouvindo quando muda', async () => {
  const { lic } = setup({ table: { [NORM]: {} } });
  let calls = 0;
  lic.subscribe(() => calls++);
  await lic.activate(CODE);
  lic.forget();
  assert.equal(calls, 2);
});
