// Confere a lista de arquivos guardados pelo service worker (sw.js). Rode com: npm test
import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync, readdirSync, existsSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { join, dirname } from 'node:path';

const root = join(dirname(fileURLToPath(import.meta.url)), '..');
const sw = readFileSync(join(root, 'sw.js'), 'utf8');
const shell = JSON.parse(
  `[${/const SHELL = \[([\s\S]*?)\];/.exec(sw)[1].replace(/'/g, '"').replace(/,\s*$/, '')}]`,
);

test('todo arquivo da lista existe', () => {
  for (const file of shell.filter((f) => f !== './')) {
    assert.ok(existsSync(join(root, file)), `sw.js lista um arquivo que não existe: ${file}`);
  }
});

test('nenhum arquivo do site ficou fora da lista (senão quebra sem internet)', () => {
  const expected = [
    'index.html',
    'manifest.webmanifest',
    ...readdirSync(join(root, 'css')).map((f) => `css/${f}`),
    ...readdirSync(join(root, 'js')).map((f) => `js/${f}`),
    ...readdirSync(join(root, 'fonts')).filter((f) => f.endsWith('.woff2')).map((f) => `fonts/${f}`),
    ...readdirSync(join(root, 'icons')).map((f) => `icons/${f}`),
    ...readdirSync(join(root, 'brand')).map((f) => `brand/${f}`),
    ...readdirSync(join(root, 'data')).filter((f) => f.endsWith('.json')).map((f) => `data/${f}`),
  ];
  for (const file of expected) assert.ok(shell.includes(file), `falta no sw.js: ${file}`);
});

test('o service worker não guarda respostas do LRCLIB nem do proxy', () => {
  assert.match(sw, /url\.origin !== self\.location\.origin\) return/);
  assert.match(sw, /\/api\/'\)\) return/);
});
