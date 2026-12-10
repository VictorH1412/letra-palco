/**
 * /api/nuvem — Cópia de segurança na nuvem (Netlify Blobs), sem login.
 *
 * O app manda o código de recuperação no cabeçalho "X-Codigo" (16 caracteres).
 * A cópia é guardada com a chave = SHA-256 do código: nem o código nem nada que
 * identifique a pessoa fica gravado em aberto. Quem não tem o código não acha a cópia.
 *
 *   GET /api/nuvem   → devolve a cópia (404 se não houver)
 *   PUT /api/nuvem   → guarda a cópia (JSON até 5 MB; a mais nova substitui a anterior)
 */
import { getStore } from '@netlify/blobs';

const VALID = /^[23456789ABCDEFGHJKMNPQRSTUVWXYZ]{16}$/;
const MAX_BYTES = 5 * 1024 * 1024;

const json = (body, status = 200) =>
  new Response(JSON.stringify(body), { status, headers: { 'content-type': 'application/json; charset=utf-8', 'cache-control': 'no-store' } });

async function keyFor(code) {
  const hash = await crypto.subtle.digest('SHA-256', new TextEncoder().encode(`letra-palco:${code}`));
  return [...new Uint8Array(hash)].map((b) => b.toString(16).padStart(2, '0')).join('');
}

/** Lógica da função (o armazenamento vem de fora, para dar para testar). */
export async function handle(req, store) {
  const code = String(req.headers.get('x-codigo') || '')
    .toUpperCase()
    .replace(/[^0-9A-Z]/g, '');
  if (!VALID.test(code)) return json({ error: 'codigo-invalido' }, 400);
  const key = await keyFor(code);

  if (req.method === 'GET') {
    const data = await store.get(key, { type: 'text' });
    if (data === null) return json({ error: 'nao-encontrado' }, 404);
    return new Response(data, { headers: { 'content-type': 'application/json; charset=utf-8', 'cache-control': 'no-store' } });
  }
  if (req.method === 'PUT') {
    const body = await req.text();
    if (new TextEncoder().encode(body).length > MAX_BYTES) return json({ error: 'grande-demais' }, 413);
    try {
      JSON.parse(body);
    } catch {
      return json({ error: 'json-invalido' }, 400);
    }
    await store.set(key, body);
    return json({ ok: true, savedAt: new Date().toISOString() });
  }
  return json({ error: 'metodo' }, 405);
}

export default async (req) => handle(req, getStore({ name: 'copias-letra-palco', consistency: 'strong' }));

export const config = { path: '/api/nuvem' };
