/**
 * financeiro.js — Contas dos shows: o que entrou (cachê + extras), o que saiu
 * (músicos + outros gastos), o lucro e o que ainda falta receber.
 *
 * Valores sempre em CENTAVOS (números inteiros), para não errar centavo em conta.
 * Nada é inventado: tudo sai dos shows registrados.
 */
import { toCSV } from './backup.js';
import { fold } from './store.js';

const MONTHS = ['jan', 'fev', 'mar', 'abr', 'mai', 'jun', 'jul', 'ago', 'set', 'out', 'nov', 'dez'];
const BRL = new Intl.NumberFormat('pt-BR', { style: 'currency', currency: 'BRL' });

/** "1.234,56", "R$ 50,5", "200" → centavos. Vazio → 0. Inválido ou negativo → null. */
export function parseMoney(text) {
  let t = String(text ?? '').replace(/R\$|\s/gi, '');
  if (!t) return 0;
  if (!/^\d[\d.,]*$/.test(t)) return null;
  if (t.includes(',')) t = t.replace(/\./g, '').replace(',', '.');
  else if (/^\d{1,3}(\.\d{3})+$/.test(t)) t = t.replace(/\./g, ''); // 1.500 = mil e quinhentos
  const n = Number(t);
  return Number.isFinite(n) ? Math.round(n * 100) : null;
}

/** 123456 → "R$ 1.234,56". */
export function formatMoney(cents) {
  return BRL.format((Number(cents) || 0) / 100);
}

/** 123456 → "1.234,56" (para preencher campos). */
export function moneyInput(cents) {
  if (!cents) return '';
  return (cents / 100).toLocaleString('pt-BR', { minimumFractionDigits: 2, maximumFractionDigits: 2 });
}

const sum = (list) => (Array.isArray(list) ? list.reduce((a, x) => a + (Number(x?.amount) || 0), 0) : 0);

/** Contas de um show. */
export function showMoney(show) {
  const fee = Number(show?.fee) || 0;
  const income = fee + sum(show?.extras);
  const musicians = sum(show?.musicians);
  const costs = sum(show?.costs);
  const expenses = musicians + costs;
  return { income, musicians, costs, expenses, profit: income - expenses, pending: show?.received === false ? fee : 0 };
}

/** O show tem alguma conta registrada? */
export function hasMoney(show) {
  return Boolean(show?.fee || show?.extras?.length || show?.musicians?.length || show?.costs?.length);
}

const iso = (y, m, d) => `${y}-${String(m).padStart(2, '0')}-${String(d).padStart(2, '0')}`;
const lastDay = (y, m) => new Date(y, m, 0).getDate(); // m = 1..12

/** Período: 'mes' (este mês), 'ano' (este ano), '12m' (últimos 12 meses) ou 'tudo'. */
export function periodRange(kind, now = new Date()) {
  const y = now.getFullYear();
  const m = now.getMonth() + 1;
  switch (kind) {
    case 'mes':
      return { kind, from: iso(y, m, 1), to: iso(y, m, lastDay(y, m)), label: 'este mês' };
    case 'ano':
      return { kind, from: iso(y, 1, 1), to: iso(y, 12, 31), label: `${y}` };
    case '12m': {
      const start = new Date(y, m - 12, 1);
      return { kind, from: iso(start.getFullYear(), start.getMonth() + 1, 1), to: iso(y, m, lastDay(y, m)), label: 'últimos 12 meses' };
    }
    default:
      return { kind: 'tudo', from: null, to: null, label: 'desde o início' };
  }
}

const inRange = (show, r) => Boolean(show?.date) && (!r.from || show.date >= r.from) && (!r.to || show.date <= r.to);

/** Shows do período (mais recentes primeiro). */
export function showsIn(data, range) {
  return Object.values(data.shows || {})
    .filter((s) => inRange(s, range))
    .sort((a, b) => `${b.date} ${b.time || ''}`.localeCompare(`${a.date} ${a.time || ''}`));
}

/** Totais do período. */
export function financeSummary(data, range) {
  const out = { income: 0, musicians: 0, costs: 0, profit: 0, pending: 0, shows: 0, withMoney: 0 };
  for (const s of showsIn(data, range)) {
    const m = showMoney(s);
    out.shows++;
    if (hasMoney(s)) out.withMoney++;
    out.income += m.income;
    out.musicians += m.musicians;
    out.costs += m.costs;
    out.profit += m.profit;
    out.pending += m.pending;
  }
  return out;
}

/** Lucro de cada um dos últimos `months` meses (meses sem show aparecem zerados). */
export function monthlyProfit(data, months = 12, now = new Date()) {
  const rows = [];
  for (let i = months - 1; i >= 0; i--) {
    const d = new Date(now.getFullYear(), now.getMonth() - i, 1);
    const key = `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}`;
    rows.push({ key, label: `${MONTHS[d.getMonth()]}/${String(d.getFullYear()).slice(2)}`, income: 0, expenses: 0, profit: 0, shows: 0 });
  }
  const byKey = new Map(rows.map((r) => [r.key, r]));
  for (const s of Object.values(data.shows || {})) {
    const r = byKey.get(String(s.date || '').slice(0, 7));
    if (!r) continue;
    const m = showMoney(s);
    r.income += m.income;
    r.expenses += m.expenses;
    r.profit += m.profit;
    r.shows++;
  }
  return rows;
}

/** Quanto foi pago a cada músico no período (maior primeiro). */
export function paymentsByMusician(data, range) {
  const map = new Map();
  for (const s of showsIn(data, range)) {
    const seen = new Set();
    for (const p of s.musicians || []) {
      const roster = p.musicianId && data.musicians?.[p.musicianId];
      const key = p.musicianId || `${fold(p.name)}|${fold(p.role)}`;
      const row = map.get(key) || { key, name: roster?.name || p.name || 'Sem nome', role: roster?.role || p.role || '', total: 0, shows: 0 };
      row.total += Number(p.amount) || 0;
      if (!seen.has(key)) {
        row.shows++;
        seen.add(key);
      }
      map.set(key, row);
    }
  }
  return [...map.values()].sort((a, b) => b.total - a.total || a.name.localeCompare(b.name, 'pt-BR'));
}

/* ----------------------------------------------------------- planilha */

const decimal = (cents) => ((Number(cents) || 0) / 100).toFixed(2).replace('.', ',');

/** Data do show como aparece na planilha (dia, mês ou ano, conforme o que se sabe). */
function csvDate(show) {
  const [y, m, d] = String(show.date || '').split('-');
  if (!y) return '';
  if (show.datePrecision === 'year') return y;
  if (show.datePrecision === 'month') return `${m}/${y}`;
  return `${d}/${m}/${y}`;
}

/** Planilha com uma linha por show (abre no Excel / Google Planilhas). */
export function financeCSV(data) {
  const rows = [['data', 'lugar', 'cidade', 'evento', 'cache', 'outras_entradas', 'musicos', 'outros_gastos', 'lucro', 'cache_recebido', 'musicos_detalhe', 'observacoes']];
  const shows = Object.values(data.shows || {}).sort((a, b) => `${a.date} ${a.time || ''}`.localeCompare(`${b.date} ${b.time || ''}`));
  for (const s of shows) {
    const place = s.placeId && data.places?.[s.placeId];
    const m = showMoney(s);
    rows.push([
      csvDate(s),
      place ? place.name : s.placeName || '',
      place ? `${place.city}${place.uf ? `/${place.uf}` : ''}` : '',
      s.name || '',
      decimal(s.fee),
      decimal(m.income - (Number(s.fee) || 0)),
      decimal(m.musicians),
      decimal(m.costs),
      decimal(m.profit),
      s.received === false ? 'não' : 'sim',
      (s.musicians || []).map((p) => `${p.name}${p.role ? ` (${p.role})` : ''}: ${decimal(p.amount)}`).join(' | '),
      s.notes || '',
    ]);
  }
  return toCSV(rows);
}
