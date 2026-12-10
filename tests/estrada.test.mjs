// Testes de Shows, Lugares, Músicos e Financeiro. Rode com: npm test
import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { createStore, memoryAdapter, emptyData } from '../js/store.js';
import { parseMoney, formatMoney, showMoney, periodRange, financeSummary, monthlyProfit, paymentsByMusician, financeCSV } from '../js/financeiro.js';
import { placeStats, mapStats, stalePlaces, parsePlaceList, createCityIndex, showDateLabel, whatsappLink, mapsLink, UFS } from '../js/lugares.js';

function clock(start = '2026-12-10T12:00:00.000Z') {
  let t = Date.parse(start);
  return () => new Date((t += 1000)).toISOString();
}
async function newStore() {
  let n = 0;
  const store = createStore({ adapter: memoryAdapter(), now: clock(), uid: (p) => `${p}-${++n}`, saveDelay: 0 });
  await store.load();
  return store;
}
const cities = JSON.parse(readFileSync(new URL('../data/municipios.json', import.meta.url), 'utf8'));

/* ------------------------------------------------------------- dinheiro */

test('lê valores em reais do jeito que a gente digita', () => {
  assert.equal(parseMoney('200'), 20000);
  assert.equal(parseMoney('1.234,56'), 123456);
  assert.equal(parseMoney('R$ 50,5'), 5050);
  assert.equal(parseMoney('  80,00 '), 8000);
  assert.equal(parseMoney('1234.5'), 123450, 'ponto como decimal também vale');
  assert.equal(parseMoney('1.500'), 150000, 'ponto de milhar');
  assert.equal(parseMoney(''), 0);
  assert.equal(parseMoney('abc'), null);
  assert.equal(parseMoney('-5'), null, 'valor negativo não entra');
});

test('mostra valores em reais', () => {
  assert.equal(formatMoney(123456).replace(/\s/g, ' '), 'R$ 1.234,56');
  assert.equal(formatMoney(0).replace(/\s/g, ' '), 'R$ 0,00');
  assert.equal(formatMoney(-5000).replace(/\s/g, ' '), '-R$ 50,00');
});

/* ------------------------------------------------------------- shows */

function sample() {
  const d = emptyData('2026-12-10T00:00:00.000Z');
  d.places.bar = { id: 'bar', name: 'Bar do Zé', city: 'Ourinhos', uf: 'SP', type: 'bar', phone: '14 99999-0000' };
  d.places.clube = { id: 'clube', name: 'Clube', city: 'Ourinhos', uf: 'SP', type: 'evento' };
  d.places.festa = { id: 'festa', name: 'Festa do Peão', city: 'Jacarezinho', uf: 'PR', type: 'evento', lat: -23.16, lng: -49.97 };
  d.musicians.joao = { id: 'joao', name: 'João', role: 'Violeiro', fee: 20000 };
  const show = (id, extra) => (d.shows[id] = { id, status: 'realizada', date: '2026-12-01', datePrecision: 'day', placeId: 'bar', fee: 0, received: true, extras: [], musicians: [], costs: [], ...extra });
  show('s1', { date: '2026-11-07', fee: 60000, extras: [{ label: 'Pix', amount: 8000 }], musicians: [{ musicianId: 'joao', name: 'João', role: 'Violeiro', amount: 20000 }, { name: 'Zeca', role: 'Baterista', amount: 15000 }], costs: [{ label: 'Gasolina', amount: 5000 }] });
  show('s2', { date: '2026-12-05', fee: 50000, received: false, musicians: [{ musicianId: 'joao', name: 'João', role: 'Violeiro', amount: 20000 }] });
  show('s3', { date: '2026-08-15', placeId: 'festa', fee: 20000, costs: [{ label: 'Som', amount: 30000 }] });
  show('s4', { date: '2025-03-01', datePrecision: 'month', placeId: 'clube' });
  return d;
}

test('contas de um show: recebido, músicos, gastos e lucro', () => {
  const d = sample();
  assert.deepEqual(showMoney(d.shows.s1), { income: 68000, musicians: 35000, costs: 5000, expenses: 40000, profit: 28000, pending: 0 });
  assert.deepEqual(showMoney(d.shows.s2), { income: 50000, musicians: 20000, costs: 0, expenses: 20000, profit: 30000, pending: 50000 });
  assert.equal(showMoney(d.shows.s3).profit, -10000, 'show no prejuízo');
});

test('resumo do período só com dados reais', () => {
  const d = sample();
  const now = new Date(2026, 11, 10);
  const all = financeSummary(d, periodRange('tudo', now));
  assert.equal(all.income, 68000 + 50000 + 20000);
  assert.equal(all.musicians, 55000);
  assert.equal(all.costs, 35000);
  assert.equal(all.profit, 138000 - 90000);
  assert.equal(all.pending, 50000, 'cachê ainda não recebido');
  assert.equal(all.shows, 4);
  const month = financeSummary(d, periodRange('mes', now));
  assert.equal(month.shows, 1);
  assert.equal(month.profit, 30000);
  const year = financeSummary(d, periodRange('ano', now));
  assert.equal(year.shows, 3);
});

test('lucro mês a mês, com os meses sem show zerados', () => {
  const d = sample();
  const rows = monthlyProfit(d, 6, new Date(2026, 11, 10));
  assert.deepEqual(rows.map((r) => r.key), ['2026-07', '2026-08', '2026-09', '2026-10', '2026-11', '2026-12']);
  assert.deepEqual(rows.map((r) => r.profit), [0, -10000, 0, 0, 28000, 30000]);
  assert.equal(rows[5].label, 'dez/26');
  assert.equal(rows[1].shows, 1);
});

test('quanto foi pago a cada músico', () => {
  const d = sample();
  const rows = paymentsByMusician(d, periodRange('tudo', new Date(2026, 11, 10)));
  assert.deepEqual(rows.map((r) => [r.name, r.role, r.total, r.shows]), [['João', 'Violeiro', 40000, 2], ['Zeca', 'Baterista', 15000, 1]]);
});

test('planilha do financeiro (CSV) com uma linha por show', () => {
  const csv = financeCSV(sample());
  const lines = csv.replace(/^﻿/, '').trim().split('\r\n');
  assert.equal(lines.length, 5);
  assert.match(lines[0], /^data;lugar;cidade;evento;cache;outras_entradas;musicos;outros_gastos;lucro;cache_recebido/);
  assert.match(csv, /07\/11\/2026;Bar do Zé;Ourinhos\/SP;;600,00;80,00;350,00;50,00;280,00;sim/);
  assert.match(csv, /03\/2025;Clube/);
});

/* ------------------------------------------------------------- lugares */

test('estatísticas de cada lugar', () => {
  const d = sample();
  const rows = placeStats(d, new Date(2026, 11, 10));
  const bar = rows.find((r) => r.place.id === 'bar');
  assert.equal(bar.shows, 2);
  assert.equal(bar.first, '2026-11-07');
  assert.equal(bar.last, '2026-12-05');
  assert.equal(bar.daysSince, 5);
  assert.equal(bar.profit, 58000);
  const clube = rows.find((r) => r.place.id === 'clube');
  assert.equal(clube.shows, 1);
});

test('mapa: cidades, estados e totais', () => {
  const d = sample();
  const s = mapStats(d);
  assert.equal(s.places, 3);
  assert.equal(s.cities, 2);
  assert.deepEqual(s.states, ['PR', 'SP']);
  const ourinhos = s.byCity.find((c) => c.city === 'Ourinhos');
  assert.deepEqual([ourinhos.uf, ourinhos.places, ourinhos.shows], ['SP', 2, 3]);
});

test('lugares onde não canta faz tempo (para chamar de novo)', () => {
  const d = sample();
  d.places.adega = { id: 'adega', name: 'Adega', city: 'Ourinhos', uf: 'SP', type: 'bar' };
  d.shows.s5 = { id: 's5', status: 'realizada', date: '2026-06-01', placeId: 'adega' };
  const rows = stalePlaces(d, new Date(2026, 11, 10), 90);
  assert.deepEqual(rows.map((r) => r.place.id), ['clube', 'adega', 'festa'], 'mais antigo primeiro; o Bar do Zé foi há 5 dias');
});

test('músico pago duas vezes no mesmo show conta um show só', () => {
  const d = emptyData('2026-12-10T00:00:00.000Z');
  d.shows.a = { id: 'a', date: '2026-12-01', musicians: [{ name: 'Zeca', role: 'Baterista', amount: 15000 }, { name: 'zeca', role: 'baterista', amount: 3000 }] };
  d.shows.b = { id: 'b', date: '2026-12-02', musicians: [{ name: 'Zeca', role: 'Baterista', amount: 15000 }] };
  const [row] = paymentsByMusician(d, periodRange('tudo'));
  assert.deepEqual([row.total, row.shows], [33000, 2]);
});

test('colar uma lista de lugares, um por linha', () => {
  const index = createCityIndex(cities);
  const { places, errors } = parsePlaceList(
    ['Bar do Zé - Ourinhos/SP', 'Espaço Villa Verde, Londrina - PR', 'Restaurante Sabor; jacarezinho; pr', '', 'Só o nome', 'Casa X - Cidade Inventada/SP'].join('\n'),
    index,
  );
  assert.deepEqual(
    places.map((p) => [p.name, p.city, p.uf]),
    [['Bar do Zé', 'Ourinhos', 'SP'], ['Espaço Villa Verde', 'Londrina', 'PR'], ['Restaurante Sabor', 'Jacarezinho', 'PR']],
  );
  assert.deepEqual(errors.map((e) => e.line), [5, 6]);
  assert.match(errors[0].reason, /cidade/i);
  assert.match(errors[1].reason, /não encontrei/i);
});

test('cidades do IBGE: acha sem acento e dá as coordenadas', () => {
  const index = createCityIndex(cities);
  const c = index.find('sao paulo', 'sp');
  assert.equal(c.name, 'São Paulo');
  assert.ok(Math.abs(c.lat + 23.55) < 0.1 && Math.abs(c.lng + 46.63) < 0.1);
  assert.equal(index.find('Ourinhos', 'PR'), null, 'cidade no estado errado');
  assert.ok(index.list('SP').length > 600);
  assert.equal(UFS.length, 27);
});

test('data aproximada aparece como mês ou ano', () => {
  assert.equal(showDateLabel({ date: '2025-03-01', datePrecision: 'month' }), 'mar/2025');
  assert.equal(showDateLabel({ date: '2024-01-01', datePrecision: 'year' }), '2024');
  assert.equal(showDateLabel({ date: '2026-12-05', datePrecision: 'day' }), '05/12/2026');
});

test('links de WhatsApp e mapa', () => {
  assert.equal(whatsappLink('(14) 99999-0000', 'Oi'), 'https://wa.me/5514999990000?text=Oi');
  assert.equal(whatsappLink('+55 14 99999-0000'), 'https://wa.me/5514999990000');
  assert.equal(whatsappLink('123'), null);
  assert.equal(mapsLink({ lat: -23.16, lng: -49.97 }), 'https://www.google.com/maps/search/?api=1&query=-23.16%2C-49.97');
  assert.equal(mapsLink({ name: 'Bar do Zé', address: 'Rua 1', city: 'Ourinhos', uf: 'SP' }), 'https://www.google.com/maps/search/?api=1&query=Bar%20do%20Z%C3%A9%2C%20Rua%201%2C%20Ourinhos%20-%20SP');
});

/* ------------------------------------------------------- guardado no aparelho */

test('lugares e músicos ficam salvos; excluir um lugar mantém os shows (com o nome)', async () => {
  const store = await newStore();
  const place = store.savePlace({ name: '  Bar do Zé ', city: 'Ourinhos', uf: 'sp', type: 'bar' });
  assert.equal(store.place(place).name, 'Bar do Zé');
  assert.equal(store.place(place).uf, 'SP');
  const m = store.saveMusician({ name: 'João', role: 'Violeiro', fee: 20000 });
  assert.equal(store.musicians()[0].id, m);
  const s = store.saveShow({ status: 'realizada', date: '2026-12-01', placeId: place, fee: 50000 });
  store.deletePlace(place);
  assert.equal(store.place(place), null);
  assert.equal(store.show(s).placeId, null);
  assert.equal(store.show(s).placeName, 'Bar do Zé · Ourinhos/SP', 'o show lembra onde foi');
  store.deleteMusician(m);
  assert.equal(store.musicians().length, 0);
});

test('sem repertório antigo, a base não se marca como migrada (a versão nova ainda poderá trazê-lo)', async () => {
  const adapter = memoryAdapter();
  const a = createStore({ adapter, now: clock(), saveDelay: 0 });
  await a.load();
  await a.flush();
  const legacy = JSON.stringify({ version: 1, songs: [{ key: 'colada:x', title: 'X', plainLyrics: 'y' }] });
  const b = createStore({ adapter, now: clock(), saveDelay: 0 });
  const { migrated } = await b.load({ legacyRepertoire: legacy });
  assert.equal(migrated, 1);
});
