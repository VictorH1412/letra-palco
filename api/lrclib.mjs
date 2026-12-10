/**
 * Vercel Function (opcional) — responde em /api/lrclib.
 * Toda a lógica está em proxy/lrclib-proxy.mjs.
 */
import { handleLrclibProxy } from '../proxy/lrclib-proxy.mjs';

export function GET(request) {
  return handleLrclibProxy(request);
}
