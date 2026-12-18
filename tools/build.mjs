#!/usr/bin/env node
/**
 * build.mjs — Monta a pasta que vai para a Netlify, na edição pedida.
 *
 *   node tools/build.mjs                         edição da Amanda → dist/
 *   LETRA_EDICAO=padrao node tools/build.mjs     edição padrão (assinatura) → dist/
 *   node tools/build.mjs padrao pasta-saida      (edição e pasta pela linha de comando)
 *
 * A edição da Amanda é o site como está no repositório, sem mudar nada.
 * Outra edição (pasta edicoes/<nome>/):
 *   - arquivos/     sobrescrevem os do site (ex.: js/edicao.js, ícones, manifest);
 *   - blocos/X.html trocam o trecho de index.html entre <!-- edicao:X --> e <!-- /edicao:X -->;
 *   - edicao.json   { "remover": [arquivos que não vão] };
 *   - a lista de arquivos do sw.js é refeita com o que realmente foi para a pasta.
 */
import { cpSync, rmSync, mkdirSync, readdirSync, readFileSync, writeFileSync, existsSync, statSync } from 'node:fs';
import { join, dirname, relative, resolve, sep } from 'node:path';
import { fileURLToPath } from 'node:url';

export const ROOT = join(dirname(fileURLToPath(import.meta.url)), '..');
export const DEFAULT_EDITION = 'amanda';

/** O que é o site (o resto do repositório — testes, ferramentas, funções — não vai). */
export const SITE_ENTRIES = ['index.html', 'manifest.webmanifest', 'sw.js', 'css', 'js', 'fonts', 'icons', 'brand', 'data', 'painel'];

/** Arquivos guardados pelo service worker para funcionar sem internet. */
const SHELL_DIRS = [
  ['css', () => true],
  ['js', () => true],
  ['data', (f) => f.endsWith('.json')],
  ['fonts', (f) => f.endsWith('.woff2')],
  ['icons', () => true],
  ['brand', () => true],
];

function walk(dir) {
  if (!existsSync(dir)) return [];
  return readdirSync(dir).flatMap((name) => {
    const p = join(dir, name);
    return statSync(p).isDirectory() ? walk(p) : [p];
  });
}

const posix = (p) => p.split(sep).join('/');

/** Troca os blocos <!-- edicao:X --> … <!-- /edicao:X --> pelos da edição. */
export function replaceBlocks(html, blocks) {
  let out = html;
  for (const [name, content] of Object.entries(blocks)) {
    const re = new RegExp(`<!-- edicao:${name} -->[\\s\\S]*?<!-- /edicao:${name} -->`);
    if (!re.test(out)) throw new Error(`index.html não tem o bloco "${name}"`);
    out = out.replace(re, () => `<!-- edicao:${name} -->\n${content.replace(/\s+$/, '')}\n<!-- /edicao:${name} -->`);
  }
  return out;
}

/** Refaz a lista SHELL do sw.js com os arquivos que estão na pasta, e muda a versão. */
export function rewriteShell(sw, outDir, edition) {
  const files = ['./', 'index.html', 'manifest.webmanifest'];
  for (const [dir, keep] of SHELL_DIRS) {
    for (const p of walk(join(outDir, dir)).sort()) {
      const rel = posix(relative(outDir, p));
      if (keep(rel)) files.push(rel);
    }
  }
  const list = files.map((f) => `  '${f}',`).join('\n');
  return sw
    .replace(/const SHELL = \[[\s\S]*?\];/, `const SHELL = [\n${list}\n];`)
    .replace(/const VERSION = '([^']+)';/, (_, v) => `const VERSION = '${v}-${edition}';`);
}

export function build(edition = DEFAULT_EDITION, outDir = join(ROOT, 'dist')) {
  rmSync(outDir, { recursive: true, force: true });
  mkdirSync(outDir, { recursive: true });
  for (const entry of SITE_ENTRIES) {
    const from = join(ROOT, entry);
    if (existsSync(from)) cpSync(from, join(outDir, entry), { recursive: true });
  }
  if (edition === DEFAULT_EDITION) return { edition, outDir };

  const edDir = join(ROOT, 'edicoes', edition);
  if (!existsSync(edDir)) throw new Error(`Edição desconhecida: ${edition}`);
  const conf = JSON.parse(readFileSync(join(edDir, 'edicao.json'), 'utf8'));

  if (existsSync(join(edDir, 'arquivos'))) cpSync(join(edDir, 'arquivos'), outDir, { recursive: true });
  for (const f of conf.remover || []) rmSync(join(outDir, f), { recursive: true, force: true });

  const blocks = {};
  for (const p of walk(join(edDir, 'blocos'))) {
    if (p.endsWith('.html')) blocks[p.slice(p.lastIndexOf(sep) + 1, -5)] = readFileSync(p, 'utf8');
  }
  const indexPath = join(outDir, 'index.html');
  writeFileSync(indexPath, replaceBlocks(readFileSync(indexPath, 'utf8'), blocks));

  const swPath = join(outDir, 'sw.js');
  writeFileSync(swPath, rewriteShell(readFileSync(swPath, 'utf8'), outDir, edition));
  return { edition, outDir };
}

// Rodando pela linha de comando (Netlify: "node tools/build.mjs").
if (process.argv[1] && fileURLToPath(import.meta.url) === process.argv[1]) {
  const edition = process.argv[2] || process.env.LETRA_EDICAO || DEFAULT_EDITION;
  const out = process.argv[3] ? resolve(process.argv[3]) : join(ROOT, 'dist');
  const r = build(edition, out);
  console.log(`Letra Palco: edição "${r.edition}" montada em ${posix(relative(process.cwd(), r.outDir)) || '.'}`);
}
