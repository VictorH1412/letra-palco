// Testes do "precisa publicar?" (ignore da Netlify): só publica quando o app muda, para economizar créditos.
import test from 'node:test';
import assert from 'node:assert/strict';
import { spawnSync, execFileSync } from 'node:child_process';
import { mkdtempSync, writeFileSync, mkdirSync } from 'node:fs';
import { join, dirname } from 'node:path';
import { tmpdir } from 'node:os';
import { fileURLToPath } from 'node:url';

const SCRIPT = join(dirname(fileURLToPath(import.meta.url)), '..', 'tools', 'precisa-publicar.sh');

function repo() {
  const dir = mkdtempSync(join(tmpdir(), 'lp-git-'));
  const git = (...args) => execFileSync('git', args, { cwd: dir, stdio: ['ignore', 'pipe', 'ignore'] }).toString().trim();
  git('init', '-q');
  git('config', 'user.email', 't@t');
  git('config', 'user.name', 't');
  const write = (path, text) => {
    mkdirSync(join(dir, dirname(path)), { recursive: true });
    writeFileSync(join(dir, path), text);
  };
  const commit = (files) => {
    for (const [p, t] of Object.entries(files)) write(p, t);
    git('add', '-A');
    git('commit', '-q', '-m', 'x');
    return git('rev-parse', 'HEAD');
  };
  const base = commit({ 'index.html': '<p>1</p>', 'js/app.js': '1', 'README.md': '1', 'tests/a.test.mjs': '1', 'edicoes/padrao/blocos/x.html': '1', 'brand/foto.webp': '1', 'painel/painel.js': '1', 'js/edicao.js': '1' });
  return { dir, commit, base };
}

/** true = publica; false = pula (não gasta crédito). */
function publishes(dir, env) {
  const r = spawnSync('bash', [SCRIPT], { cwd: dir, env: { PATH: process.env.PATH, ...env } });
  return r.status !== 0;
}

test('primeira publicação (sem commit anterior) ou commit repetido: publica', () => {
  const { dir, base } = repo();
  assert.equal(publishes(dir, { COMMIT_REF: base }), true);
  assert.equal(publishes(dir, { COMMIT_REF: base, CACHED_COMMIT_REF: base }), true, 'cache perdido ou publicação manual');
});

test('commit anterior desconhecido: publica (na dúvida, publica)', () => {
  const { dir, base } = repo();
  assert.equal(publishes(dir, { COMMIT_REF: base, CACHED_COMMIT_REF: 'f'.repeat(40) }), true);
});

test('só testes e documentação mudaram: não publica', () => {
  const { dir, base, commit } = repo();
  const head = commit({ 'README.md': '2', 'tests/a.test.mjs': '2', 'tests/e2e/b.py': '2' });
  assert.equal(publishes(dir, { CACHED_COMMIT_REF: base, COMMIT_REF: head }), false);
});

test('o app mudou: publica', () => {
  const { dir, base, commit } = repo();
  const head = commit({ 'js/app.js': '2', 'README.md': '2' });
  assert.equal(publishes(dir, { CACHED_COMMIT_REF: base, COMMIT_REF: head }), true);
});

test('só a edição padrão (ou o painel) mudou: o site da Amanda não publica, o padrão publica', () => {
  const { dir, base, commit } = repo();
  const head = commit({ 'edicoes/padrao/blocos/x.html': '2', 'painel/painel.js': '2' });
  const env = { CACHED_COMMIT_REF: base, COMMIT_REF: head };
  assert.equal(publishes(dir, env), false, 'Amanda (LETRA_EDICAO vazio)');
  assert.equal(publishes(dir, { ...env, LETRA_EDICAO: 'padrao' }), true, 'padrão');
});

test('só a foto/identidade da Amanda mudou: o padrão não publica, o da Amanda publica', () => {
  const { dir, base, commit } = repo();
  const head = commit({ 'brand/foto.webp': '2', 'js/edicao.js': '2' });
  const env = { CACHED_COMMIT_REF: base, COMMIT_REF: head };
  assert.equal(publishes(dir, env), true, 'Amanda');
  assert.equal(publishes(dir, { ...env, LETRA_EDICAO: 'padrao' }), false, 'padrão');
});
