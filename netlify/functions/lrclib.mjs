/**
 * Netlify Function (opcional) — responde em /api/lrclib.
 * Toda a lógica está em proxy/lrclib-proxy.mjs.
 */
import { handleLrclibProxy } from '../../proxy/lrclib-proxy.mjs';

export default (request) => handleLrclibProxy(request);

export const config = { path: '/api/lrclib' };
