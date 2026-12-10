/**
 * lrclib-proxy.mjs — Proxy mínimo e OPCIONAL para o LRCLIB.
 *
 * O LRCLIB libera CORS, então o site chama a API direto do navegador.
 * Este proxy só entra em ação se a chamada direta falhar (rede da casa de show
 * bloqueando, extensão do navegador etc.). Ele:
 *   - aceita apenas dois pedidos: ?endpoint=search&q=... e ?endpoint=get&id=123
 *     (não é um proxy aberto para qualquer site);
 *   - repassa o header Lrclib-Client e o status/Retry-After do LRCLIB;
 *   - NÃO guarda nada (Cache-Control: no-store).
 *
 * Usa Request/Response padrão da web, então serve para Vercel e Netlify.
 */
import { LRCLIB_BASE, LRCLIB_CLIENT } from '../js/config.js';

const MAX_QUERY = 200;

function json(status, body, extra = {}) {
  return new Response(JSON.stringify(body), {
    status,
    headers: {
      'Content-Type': 'application/json; charset=utf-8',
      'Cache-Control': 'no-store',
      'X-Letra-Palco-Proxy': '1',
      ...extra,
    },
  });
}

/**
 * @param {Request} request
 * @param {{fetchImpl?: typeof fetch}} [options]
 * @returns {Promise<Response>}
 */
export async function handleLrclibProxy(request, { fetchImpl = (...a) => globalThis.fetch(...a) } = {}) {
  if (request.method !== 'GET') {
    return json(405, { message: 'Use GET.' }, { Allow: 'GET' });
  }

  const url = new URL(request.url);
  const endpoint = url.searchParams.get('endpoint');
  let target;

  if (endpoint === 'search') {
    const q = (url.searchParams.get('q') ?? '').trim();
    if (q === '' || q.length > MAX_QUERY) return json(400, { message: 'Parâmetro q inválido.' });
    target = `${LRCLIB_BASE}/search?${new URLSearchParams({ q })}`;
  } else if (endpoint === 'get') {
    const id = url.searchParams.get('id') ?? '';
    if (!/^\d{1,12}$/.test(id)) return json(400, { message: 'Parâmetro id inválido.' });
    target = `${LRCLIB_BASE}/get/${id}`;
  } else {
    return json(400, { message: 'Use endpoint=search ou endpoint=get.' });
  }

  let upstream;
  try {
    upstream = await fetchImpl(target, {
      headers: {
        Accept: 'application/json',
        'Lrclib-Client': LRCLIB_CLIENT,
        'User-Agent': LRCLIB_CLIENT,
      },
    });
  } catch {
    return json(502, { message: 'Não foi possível falar com o LRCLIB.' });
  }

  const headers = {
    'Content-Type': upstream.headers.get('Content-Type') || 'application/json; charset=utf-8',
    'Cache-Control': 'no-store',
    'X-Letra-Palco-Proxy': '1',
  };
  const retryAfter = upstream.headers.get('Retry-After');
  if (retryAfter) headers['Retry-After'] = retryAfter;

  return new Response(await upstream.text(), { status: upstream.status, headers });
}
