/**
 * sw.js — Service worker do Letra Palco: deixa o SITE funcionando sem internet.
 *
 * - Guarda no aparelho os arquivos do site (HTML, CSS, JS, fontes, ícones).
 * - NÃO guarda respostas do LRCLIB nem do proxy: as letras só ficam no aparelho
 *   quando a cantora toca em "Salvar" (repertório, em js/repertoire.js).
 * - Abre na hora com a cópia guardada e, se houver internet, atualiza a cópia
 *   em segundo plano (a versão nova aparece na próxima vez que abrir).
 *
 * Ao publicar uma versão nova, troque VERSION para limpar a cópia antiga.
 */
const VERSION = '2026-12-19a';
const CACHE = `letra-palco-${VERSION}`;

const SHELL = [
  './',
  'index.html',
  'manifest.webmanifest',
  'css/styles.css',
  'js/boot.js',
  'js/app.js',
  'js/api.js',
  'js/backup.js',
  'js/config.js',
  'js/dom.js',
  'js/edicao.js',
  'js/estrada.js',
  'js/financeiro.js',
  'js/icons.js',
  'js/exemplos.js',
  'js/install.js',
  'js/licenca.js',
  'js/licenca-ui.js',
  'js/lrc.js',
  'js/lugares.js',
  'js/mapa.js',
  'js/nuvem.js',
  'js/nuvem-ui.js',
  'js/phrases.js',
  'js/repertoire.js',
  'js/repertorios-ui.js',
  'js/saudacoes.js',
  'js/tocadas.js',
  'js/velocidade.js',
  'js/search.js',
  'js/settings.js',
  'js/stage.js',
  'js/stats.js',
  'js/store.js',
  'js/ui.js',
  'data/brasil.json',
  'data/municipios.json',
  'fonts/atkinson-hyperlegible-next-latin-wght-normal.woff2',
  'fonts/cormorant-garamond-latin-600-italic.woff2',
  'fonts/opendyslexic-latin-400-normal.woff2',
  'fonts/opendyslexic-latin-700-normal.woff2',
  'icons/icon-192.png',
  'icons/icon-512.png',
  'icons/icon-maskable-512.png',
  'icons/apple-touch-icon.png',
  'icons/favicon-64.png',
  'brand/logo-amanda-lopes.webp',
  'brand/al-mark.webp',
  'brand/amanda.webp',
];

const INDEX_URL = new URL('index.html', self.registration.scope).href;

self.addEventListener('install', (event) => {
  event.waitUntil(
    caches
      .open(CACHE)
      // cache: 'reload' pega os arquivos novos do servidor, não do cache do navegador
      .then((cache) => cache.addAll(SHELL.map((url) => new Request(url, { cache: 'reload' }))))
      .then(() => self.skipWaiting()),
  );
});

self.addEventListener('activate', (event) => {
  event.waitUntil(
    caches
      .keys()
      .then((keys) => Promise.all(keys.filter((k) => k.startsWith('letra-palco-') && k !== CACHE).map((k) => caches.delete(k))))
      .then(() => self.clients.claim()),
  );
});

self.addEventListener('fetch', (event) => {
  const request = event.request;
  if (request.method !== 'GET') return;
  const url = new URL(request.url);
  if (url.origin !== self.location.origin) return; // LRCLIB e outros sites: rede normal, nada guardado
  if (url.pathname.includes('/api/')) return; // proxy opcional: nunca guardado
  event.respondWith(fromCacheThenUpdate(event, request));
});

/** Responde com a cópia guardada (rápido e sem internet) e atualiza a cópia por trás. */
async function fromCacheThenUpdate(event, request) {
  const cache = await caches.open(CACHE);
  const isPage = request.mode === 'navigate';
  const key = isPage ? INDEX_URL : request;
  const cached = await cache.match(key, { ignoreSearch: true });

  const network = fetch(request)
    .then((response) => {
      if (response.ok && response.type === 'basic') cache.put(key, response.clone());
      return response;
    })
    .catch(() => null);

  if (cached) {
    event.waitUntil(network);
    return cached;
  }
  const response = await network;
  if (response) return response;
  if (isPage) {
    const index = await cache.match(INDEX_URL);
    if (index) return index;
  }
  return Response.error();
}
