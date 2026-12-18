/**
 * Servidor local para testar uma edição já montada (tools/build.mjs), com as
 * funções de verdade (/api/licenca, /api/admin/licencas, /api/nuvem) usando
 * armazenamento em memória no lugar do Netlify Blobs.
 *
 * Uso: node tests/e2e/serve_edicao.mjs <pasta> <porta> [chave-do-painel]
 */
import http from 'node:http';
import { readFileSync, existsSync, statSync } from 'node:fs';
import { join, extname, resolve, dirname } from 'node:path';
import { fileURLToPath } from 'node:url';
import { createHash } from 'node:crypto';
import { handleCheck, handleAdmin } from '../../netlify/lib/licencas.mjs';
import { handle as handleNuvem } from '../../netlify/functions/nuvem.mjs';

const ROOT = join(dirname(fileURLToPath(import.meta.url)), '..', '..');
const dir = resolve(process.argv[2] || 'dist');
const port = Number(process.argv[3] || 8790);
const adminHash = createHash('sha256').update(process.argv[4] || 'chave-de-teste').digest('hex');
const CSP = /Content-Security-Policy = "([^"]+)"/.exec(readFileSync(join(ROOT, 'netlify.toml'), 'utf8'))[1];

function memoryStore() {
  const data = new Map();
  return {
    async get(key, opts) {
      if (!data.has(key)) return null;
      const v = data.get(key);
      return opts?.type === 'json' ? JSON.parse(v) : v;
    },
    async set(key, value) {
      data.set(key, String(value));
    },
    async setJSON(key, value) {
      data.set(key, JSON.stringify(value));
    },
    async list() {
      return { blobs: [...data.keys()].map((key) => ({ key })), directories: [] };
    },
  };
}
const licencas = memoryStore();
const copias = memoryStore();

const TYPES = {
  '.html': 'text/html; charset=utf-8',
  '.js': 'text/javascript',
  '.mjs': 'text/javascript',
  '.css': 'text/css',
  '.json': 'application/json',
  '.webmanifest': 'application/manifest+json',
  '.png': 'image/png',
  '.webp': 'image/webp',
  '.svg': 'image/svg+xml',
  '.woff2': 'font/woff2',
};

async function toRequest(req) {
  const chunks = [];
  for await (const c of req) chunks.push(c);
  const body = chunks.length ? Buffer.concat(chunks) : undefined;
  return new Request(`http://127.0.0.1:${port}${req.url}`, { method: req.method, headers: req.headers, body: req.method === 'GET' || req.method === 'HEAD' ? undefined : body });
}

async function send(res, response) {
  res.writeHead(response.status, Object.fromEntries(response.headers));
  res.end(Buffer.from(await response.arrayBuffer()));
}

http
  .createServer(async (req, res) => {
    const path = decodeURIComponent(new URL(req.url, 'http://x').pathname);
    if (path === '/api/licenca') return send(res, await handleCheck(await toRequest(req), licencas));
    if (path === '/api/admin/licencas') return send(res, await handleAdmin(await toRequest(req), licencas, { adminHash }));
    if (path === '/api/nuvem') return send(res, await handleNuvem(await toRequest(req), copias));
    let file = join(dir, path);
    if (!file.startsWith(dir)) {
      res.writeHead(403).end();
      return;
    }
    if (existsSync(file) && statSync(file).isDirectory()) file = join(file, 'index.html');
    if (!existsSync(file)) {
      res.writeHead(404, { 'content-type': 'text/plain' }).end('404');
      return;
    }
    res.writeHead(200, {
      'content-type': TYPES[extname(file)] || 'application/octet-stream',
      'content-security-policy': CSP,
      'x-content-type-options': 'nosniff',
      'cache-control': 'no-store',
    });
    res.end(readFileSync(file));
  })
  .listen(port, '127.0.0.1', () => console.log(`servindo ${dir} em http://127.0.0.1:${port}`));
