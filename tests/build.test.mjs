// Testes do build por edição (tools/build.mjs). Rode com: npm test
import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync, readdirSync, statSync, existsSync, mkdtempSync } from 'node:fs';
import { join, relative } from 'node:path';
import { tmpdir } from 'node:os';
import { build, replaceBlocks, ROOT, SITE_ENTRIES } from '../tools/build.mjs';

function walk(dir) {
  return readdirSync(dir).flatMap((n) => {
    const p = join(dir, n);
    return statSync(p).isDirectory() ? walk(p) : [p];
  });
}

const shellOf = (sw) => JSON.parse(`[${/const SHELL = \[([\s\S]*?)\];/.exec(sw)[1].replace(/'/g, '"').replace(/,\s*$/, '')}]`);

test('edição da Amanda: sai idêntica ao site do repositório (nada muda para ela)', () => {
  const out = mkdtempSync(join(tmpdir(), 'lp-amanda-'));
  build('amanda', out);
  for (const entry of SITE_ENTRIES) {
    const src = join(ROOT, entry);
    if (!existsSync(src)) continue;
    const files = statSync(src).isDirectory() ? walk(src) : [src];
    for (const f of files) {
      const rel = relative(ROOT, f);
      assert.ok(readFileSync(join(out, rel)).equals(readFileSync(f)), `mudou: ${rel}`);
    }
  }
});

test('edição padrão: sem nada da Amanda (nome, foto, logo, Instagram)', () => {
  const out = mkdtempSync(join(tmpdir(), 'lp-padrao-'));
  build('padrao', out);
  const index = readFileSync(join(out, 'index.html'), 'utf8');
  assert.doesNotMatch(index, /amanda/i);
  assert.doesNotMatch(index, /brand\//, 'nenhuma imagem da pasta brand/');
  assert.doesNotMatch(index, /instagram/i);
  assert.doesNotMatch(readFileSync(join(out, 'manifest.webmanifest'), 'utf8'), /amanda/i);
  assert.match(readFileSync(join(out, 'js/edicao.js'), 'utf8'), /id: 'padrao'/);
  assert.equal(existsSync(join(out, 'brand/amanda.webp')), false);
  assert.match(index, /<title>Letra Palco<\/title>/);
});

test('edição padrão: a lista do modo sem internet bate com os arquivos que foram', () => {
  const out = mkdtempSync(join(tmpdir(), 'lp-padrao-'));
  build('padrao', out);
  const sw = readFileSync(join(out, 'sw.js'), 'utf8');
  const shell = shellOf(sw);
  for (const f of shell.filter((x) => x !== './')) assert.ok(existsSync(join(out, f)), `sw.js lista e não existe: ${f}`);
  for (const f of readdirSync(join(out, 'js'))) assert.ok(shell.includes(`js/${f}`), `falta no sw.js: js/${f}`);
  assert.match(sw, /const VERSION = '[^']+-padrao';/);
});

test('edição padrão: todo elemento que o app procura existe na página', () => {
  const out = mkdtempSync(join(tmpdir(), 'lp-padrao-'));
  build('padrao', out);
  const index = readFileSync(join(out, 'index.html'), 'utf8');
  const app = readFileSync(join(ROOT, 'js/app.js'), 'utf8');
  // Só usados quando a edição busca letras na internet (lyricsSearch):
  const onlyWithSearch = new Set(['search-form', 'search-input', 'search-clear', 'search-status', 'search-retry', 'results']);
  // A abertura com logo é opcional (o app confere se existe); o título da Minha estrada é criado na hora.
  const optional = new Set(['splash', 'area-title']);
  const ids = [...app.matchAll(/\$\('#([a-z0-9-]+)'\)/g)].map((m) => m[1]);
  const missing = [...new Set(ids)].filter((id) => !onlyWithSearch.has(id) && !optional.has(id) && !index.includes(`id="${id}"`));
  assert.deepEqual(missing, []);
});

test('bloco que não existe na página dá erro (em vez de sumir calado)', () => {
  assert.throws(() => replaceBlocks('<p>oi</p>', { inexistente: 'x' }), /inexistente/);
  assert.equal(replaceBlocks('a<!-- edicao:x -->velho<!-- /edicao:x -->b', { x: 'novo' }), 'a<!-- edicao:x -->\nnovo\n<!-- /edicao:x -->b');
});
