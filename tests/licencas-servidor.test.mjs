// Testes do servidor dos códigos de acesso (edição padrão, por assinatura). Rode com: npm test
import test from 'node:test';
import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import { handleCheck, handleAdmin, addMonths } from '../netlify/lib/licencas.mjs';

function fakeStore() {
  const data = new Map();
  return {
    data,
    async get(key, opts) {
      if (!data.has(key)) return null;
      return opts?.type === 'json' ? JSON.parse(data.get(key)) : data.get(key);
    },
    async setJSON(key, value) {
      data.set(key, JSON.stringify(value));
    },
    async list() {
      return { blobs: [...data.keys()].map((key) => ({ key })), directories: [] };
    },
  };
}

const ADMIN_KEY = 'chave-secreta-de-teste-123';
const adminHash = createHash('sha256').update(ADMIN_KEY).digest('hex');
const NOW = new Date('2026-12-18T15:00:00Z');
const DEV1 = 'a'.repeat(32);
const DEV2 = 'b'.repeat(32);

function req(method, { headers = {}, body } = {}) {
  return new Request('https://x.test/api', { method, headers, body: body === undefined ? undefined : JSON.stringify(body) });
}
const admin = (method, body, key = ADMIN_KEY) => req(method, { headers: { 'x-admin': key, 'content-type': 'application/json' }, body });
const check = (code, device = DEV1) => req('GET', { headers: { 'x-licenca': code, 'x-aparelho': device } });

async function create(store, body = { cliente: 'Maria Cantora', contato: '14999990000', validade: 'sem' }, now = NOW) {
  const res = await handleAdmin(admin('POST', body), store, { adminHash, now });
  assert.equal(res.status, 201);
  return (await res.json()).licenca;
}

/* ------------------------------------------------------------ painel */

test('painel: sem a chave configurada na Netlify, fica desligado', async () => {
  const res = await handleAdmin(admin('GET'), fakeStore(), { adminHash: '' });
  assert.equal(res.status, 503);
});

test('painel: chave errada não entra', async () => {
  const res = await handleAdmin(admin('GET', undefined, 'outra-chave'), fakeStore(), { adminHash });
  assert.equal(res.status, 401);
  const none = await handleAdmin(req('GET'), fakeStore(), { adminHash });
  assert.equal(none.status, 401);
});

test('painel: cria código para um cliente (sem vencimento = assinatura)', async () => {
  const store = fakeStore();
  const lic = await create(store);
  assert.match(lic.codigo, /^[23456789ABCDEFGHJKMNPQRSTUVWXYZ]{4}-[23456789ABCDEFGHJKMNPQRSTUVWXYZ]{4}-[23456789ABCDEFGHJKMNPQRSTUVWXYZ]{4}-[23456789ABCDEFGHJKMNPQRSTUVWXYZ]{4}$/);
  assert.equal(lic.cliente, 'Maria Cantora');
  assert.equal(lic.validoAte, null);
  assert.equal(lic.cancelado, false);
  assert.equal(lic.maxAparelhos, 3);
  assert.equal(store.data.size, 1);
});

test('painel: cria com validade em meses (1 mês a partir de hoje)', async () => {
  const lic = await create(fakeStore(), { cliente: 'João', validade: 1 });
  assert.equal(lic.validoAte, '2027-01-18T15:00:00.000Z');
});

test('painel: nome do cliente é obrigatório e validade tem que ser das opções', async () => {
  const store = fakeStore();
  const semNome = await handleAdmin(admin('POST', { cliente: '  ', validade: 'sem' }), store, { adminHash, now: NOW });
  assert.equal(semNome.status, 400);
  const validade = await handleAdmin(admin('POST', { cliente: 'Ana', validade: 7 }), store, { adminHash, now: NOW });
  assert.equal(validade.status, 400);
  assert.equal(store.data.size, 0);
});

test('painel: lista todos, os mais novos primeiro', async () => {
  const store = fakeStore();
  await create(store, { cliente: 'Primeiro', validade: 'sem' }, new Date('2026-12-01T00:00:00Z'));
  await create(store, { cliente: 'Segundo', validade: 'sem' }, new Date('2026-12-10T00:00:00Z'));
  const res = await handleAdmin(admin('GET'), store, { adminHash, now: NOW });
  const { licencas } = await res.json();
  assert.deepEqual(licencas.map((l) => l.cliente), ['Segundo', 'Primeiro']);
});

test('painel: renovar soma meses a partir do vencimento (ou de hoje, se já venceu)', async () => {
  const store = fakeStore();
  const lic = await create(store, { cliente: 'Ana', validade: 1 });
  let res = await handleAdmin(admin('PATCH', { codigo: lic.codigo, acao: 'renovar', meses: 1 }), store, { adminHash, now: NOW });
  assert.equal((await res.json()).licenca.validoAte, '2027-02-18T15:00:00.000Z');
  const depois = new Date('2027-05-01T00:00:00Z'); // já tinha vencido
  res = await handleAdmin(admin('PATCH', { codigo: lic.codigo, acao: 'renovar', meses: 3 }), store, { adminHash, now: depois });
  assert.equal((await res.json()).licenca.validoAte, '2027-08-01T00:00:00.000Z');
});

test('painel: cancelar bloqueia; reativar volta', async () => {
  const store = fakeStore();
  const lic = await create(store);
  await handleAdmin(admin('PATCH', { codigo: lic.codigo, acao: 'cancelar' }), store, { adminHash, now: NOW });
  assert.equal((await handleCheck(check(lic.codigo), store, { now: NOW })).status, 403);
  await handleAdmin(admin('PATCH', { codigo: lic.codigo, acao: 'reativar' }), store, { adminHash, now: NOW });
  assert.equal((await handleCheck(check(lic.codigo), store, { now: NOW })).status, 200);
});

test('painel: código que não existe e ação desconhecida', async () => {
  const store = fakeStore();
  const lic = await create(store);
  const naoExiste = await handleAdmin(admin('PATCH', { codigo: 'ZZZZ-ZZZZ-ZZZZ-ZZZZ', acao: 'cancelar' }), store, { adminHash, now: NOW });
  assert.equal(naoExiste.status, 404);
  const acao = await handleAdmin(admin('PATCH', { codigo: lic.codigo, acao: 'apagar-tudo' }), store, { adminHash, now: NOW });
  assert.equal(acao.status, 400);
});

/* ----------------------------------------------------------- app */

test('app: código válido libera (e aceita com traço, espaço ou minúsculas)', async () => {
  const store = fakeStore();
  const lic = await create(store, { cliente: 'Ana', validade: 1 });
  const res = await handleCheck(check(` ${lic.codigo.toLowerCase()} `), store, { now: NOW });
  assert.equal(res.status, 200);
  const body = await res.json();
  assert.equal(body.validoAte, '2027-01-18T15:00:00.000Z');
  assert.equal(body.aparelhos, 1);
  assert.equal(body.max, 3);
});

test('app: código com formato errado ou que não existe', async () => {
  const store = fakeStore();
  assert.equal((await handleCheck(check('ABC'), store, { now: NOW })).status, 400);
  assert.equal((await handleCheck(check('ZZZZ-ZZZZ-ZZZZ-ZZZZ'), store, { now: NOW })).status, 404);
  assert.equal((await handleCheck(req('GET', { headers: { 'x-licenca': 'ZZZZ-ZZZZ-ZZZZ-ZZZZ' } }), store, { now: NOW })).status, 400, 'sem identificação do aparelho');
});

test('app: vencido ainda responde (o app decide a tolerância), com a data', async () => {
  const store = fakeStore();
  const lic = await create(store, { cliente: 'Ana', validade: 1 });
  const res = await handleCheck(check(lic.codigo), store, { now: new Date('2027-03-01T00:00:00Z') });
  assert.equal(res.status, 200);
  assert.equal((await res.json()).validoAte, '2027-01-18T15:00:00.000Z');
});

test('app: até 3 aparelhos por código; o 4º é recusado; o mesmo aparelho volta sem contar de novo', async () => {
  const store = fakeStore();
  const lic = await create(store);
  for (const d of ['1', '2', '3']) assert.equal((await handleCheck(check(lic.codigo, d.repeat(32)), store, { now: NOW })).status, 200);
  assert.equal((await handleCheck(check(lic.codigo, '1'.repeat(32)), store, { now: NOW })).status, 200, 'o mesmo aparelho de novo');
  const quarto = await handleCheck(check(lic.codigo, '4'.repeat(32)), store, { now: NOW });
  assert.equal(quarto.status, 403);
  assert.equal((await quarto.json()).erro, 'aparelhos');
  // Victor libera os aparelhos no painel (ex.: cantor trocou de tablet)
  await handleAdmin(admin('PATCH', { codigo: lic.codigo, acao: 'liberar-aparelhos' }), store, { adminHash, now: NOW });
  assert.equal((await handleCheck(check(lic.codigo, '4'.repeat(32)), store, { now: NOW })).status, 200);
});

test('app: o painel mostra quantos aparelhos e o último uso', async () => {
  const store = fakeStore();
  const lic = await create(store);
  await handleCheck(check(lic.codigo, DEV1), store, { now: NOW });
  await handleCheck(check(lic.codigo, DEV2), store, { now: new Date('2026-12-19T10:00:00Z') });
  const { licencas } = await (await handleAdmin(admin('GET'), store, { adminHash, now: NOW })).json();
  assert.equal(licencas[0].aparelhos.length, 2);
  assert.equal(licencas[0].ultimoUso, '2026-12-19T10:00:00.000Z');
});

test('meses no fim do mês não pulam (31/jan + 1 mês = 28/fev)', () => {
  assert.equal(addMonths(new Date('2027-01-31T12:00:00Z'), 1).toISOString(), '2027-02-28T12:00:00.000Z');
  assert.equal(addMonths(new Date('2026-12-18T15:00:00Z'), 12).toISOString(), '2027-12-18T15:00:00.000Z');
});
