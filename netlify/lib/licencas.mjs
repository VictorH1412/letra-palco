/**
 * licencas.mjs — Códigos de acesso da edição padrão (assinatura), guardados no Netlify Blobs.
 *
 * Um registro por código (a chave é o próprio código, sem traços):
 *   { codigo, cliente, contato, criadoEm, validoAte (ISO ou null = até cancelar),
 *     cancelado, maxAparelhos, aparelhos: [{ id, primeiro, ultimo }], ultimoUso }
 *
 * App:    GET /api/licenca         (X-Licenca: código, X-Aparelho: id do aparelho)
 * Painel: /api/admin/licencas      (X-Admin: chave do painel; a Netlify guarda só o SHA-256 dela)
 *   GET   → lista            POST  { cliente, contato, validade: 'sem' | 1 | 3 | 6 | 12 }
 *   PATCH { codigo, acao: 'renovar' (meses) | 'cancelar' | 'reativar' | 'liberar-aparelhos' | 'sem-vencimento' | 'editar' }
 */
import { createHash, timingSafeEqual } from 'node:crypto';
import { newCode, normalizeCode, formatCode } from '../../js/nuvem.js';

export const LICENSE_STORE = 'licencas-letra-palco';
export const MAX_DEVICES = 3;
const MONTH_OPTIONS = [1, 3, 6, 12];
const DEVICE_RE = /^[a-f0-9]{16,64}$/;
const TOUCH_EVERY_MS = 60 * 60 * 1000; // grava o "último uso" no máximo 1 vez por hora por aparelho

const json = (body, status = 200) =>
  new Response(JSON.stringify(body), { status, headers: { 'content-type': 'application/json; charset=utf-8', 'cache-control': 'no-store' } });

/** Soma meses sem pular mês curto (31/jan + 1 = 28/fev). */
export function addMonths(date, months) {
  const d = new Date(date);
  const day = d.getUTCDate();
  d.setUTCDate(1);
  d.setUTCMonth(d.getUTCMonth() + months);
  const last = new Date(Date.UTC(d.getUTCFullYear(), d.getUTCMonth() + 1, 0)).getUTCDate();
  d.setUTCDate(Math.min(day, last));
  return d;
}

/** O que o painel vê de um registro. */
const view = (r) => ({ ...r, codigo: formatCode(r.codigo) });

/* --------------------------------------------------------------- app */

export async function handleCheck(req, store, { now = new Date() } = {}) {
  if (req.method !== 'GET') return json({ erro: 'metodo' }, 405);
  const code = normalizeCode(req.headers.get('x-licenca'));
  if (!code) return json({ erro: 'formato' }, 400);
  const device = String(req.headers.get('x-aparelho') || '').toLowerCase();
  if (!DEVICE_RE.test(device)) return json({ erro: 'aparelho' }, 400);

  const rec = await store.get(code, { type: 'json' });
  if (!rec) return json({ erro: 'nao-existe' }, 404);
  if (rec.cancelado) return json({ erro: 'cancelado' }, 403);

  const max = rec.maxAparelhos || MAX_DEVICES;
  const devices = Array.isArray(rec.aparelhos) ? rec.aparelhos : [];
  const known = devices.find((d) => d.id === device);
  if (!known && devices.length >= max) return json({ erro: 'aparelhos', max }, 403);

  const iso = now.toISOString();
  if (!known || now - new Date(known.ultimo) > TOUCH_EVERY_MS) {
    const aparelhos = known ? devices.map((d) => (d.id === device ? { ...d, ultimo: iso } : d)) : [...devices, { id: device, primeiro: iso, ultimo: iso }];
    await store.setJSON(code, { ...rec, aparelhos, ultimoUso: iso });
    return json({ ok: true, validoAte: rec.validoAte, max, aparelhos: aparelhos.length });
  }
  return json({ ok: true, validoAte: rec.validoAte, max, aparelhos: devices.length });
}

/* ------------------------------------------------------------- painel */

function sameHash(key, expectedHex) {
  const got = createHash('sha256').update(String(key)).digest();
  let want;
  try {
    want = Buffer.from(expectedHex, 'hex');
  } catch {
    return false;
  }
  return want.length === got.length && timingSafeEqual(got, want);
}

async function readBody(req) {
  try {
    return await req.json();
  } catch {
    return null;
  }
}

const clip = (s, max) => String(s ?? '').trim().replace(/\s+/g, ' ').slice(0, max);

export async function handleAdmin(req, store, { adminHash = '', now = new Date() } = {}) {
  const expected = String(adminHash || '').trim().toLowerCase();
  if (!/^[a-f0-9]{64}$/.test(expected)) return json({ erro: 'painel-desligado' }, 503);
  const key = req.headers.get('x-admin');
  if (!key || !sameHash(key, expected)) return json({ erro: 'chave' }, 401);

  if (req.method === 'GET') {
    const { blobs } = await store.list();
    const all = (await Promise.all(blobs.map((b) => store.get(b.key, { type: 'json' })))).filter(Boolean);
    all.sort((a, b) => String(b.criadoEm).localeCompare(String(a.criadoEm)));
    return json({ licencas: all.map(view) });
  }

  const body = await readBody(req);
  if (!body || typeof body !== 'object') return json({ erro: 'json' }, 400);

  if (req.method === 'POST') {
    const cliente = clip(body.cliente, 80);
    if (!cliente) return json({ erro: 'sem-cliente' }, 400);
    const validade = body.validade;
    if (validade !== 'sem' && !MONTH_OPTIONS.includes(validade)) return json({ erro: 'validade' }, 400);
    let code;
    do code = normalizeCode(newCode());
    while (await store.get(code, { type: 'json' }));
    const rec = {
      codigo: code,
      cliente,
      contato: clip(body.contato, 40),
      criadoEm: now.toISOString(),
      validoAte: validade === 'sem' ? null : addMonths(now, validade).toISOString(),
      cancelado: false,
      maxAparelhos: MAX_DEVICES,
      aparelhos: [],
      ultimoUso: null,
    };
    await store.setJSON(code, rec);
    return json({ licenca: view(rec) }, 201);
  }

  if (req.method === 'PATCH') {
    const code = normalizeCode(body.codigo);
    const rec = code && (await store.get(code, { type: 'json' }));
    if (!rec) return json({ erro: 'nao-existe' }, 404);
    let next;
    switch (body.acao) {
      case 'renovar': {
        if (!MONTH_OPTIONS.includes(body.meses)) return json({ erro: 'meses' }, 400);
        const current = rec.validoAte ? new Date(rec.validoAte) : now;
        const base = current > now ? current : now;
        next = { ...rec, validoAte: addMonths(base, body.meses).toISOString(), cancelado: false };
        break;
      }
      case 'cancelar':
        next = { ...rec, cancelado: true };
        break;
      case 'reativar':
        next = { ...rec, cancelado: false };
        break;
      case 'liberar-aparelhos':
        next = { ...rec, aparelhos: [] };
        break;
      case 'sem-vencimento':
        next = { ...rec, validoAte: null };
        break;
      case 'editar': {
        const cliente = 'cliente' in body ? clip(body.cliente, 80) : rec.cliente;
        if (!cliente) return json({ erro: 'sem-cliente' }, 400);
        next = { ...rec, cliente, contato: 'contato' in body ? clip(body.contato, 40) : rec.contato };
        break;
      }
      default:
        return json({ erro: 'acao' }, 400);
    }
    await store.setJSON(code, next);
    return json({ licenca: view(next) });
  }

  return json({ erro: 'metodo' }, 405);
}
