/**
 * edicao.js — O que muda de uma versão do app para outra.
 *
 * Esta é a edição da Amanda Lopes (amandalopes-oficial.netlify.app).
 * A edição padrão, vendida por assinatura, troca este arquivo pelo de
 * edicoes/padrao/arquivos/js/edicao.js na hora de publicar (tools/build.mjs).
 */

/** Endereço do site publicado. */
export const APP_URL = 'https://amandalopes-oficial.netlify.app/';

/** Identidade da artista (na edição padrão fica tudo vazio: sem foto e sem nome). */
export const ARTIST = Object.freeze({
  name: 'Amanda Lopes',
  firstName: 'Amanda',
  instagram: 'amandalopescantora_',
});

/** O que esta edição liga ou desliga. */
export const EDITION = Object.freeze({
  id: 'amanda',
  license: false, // pede código de acesso (assinatura)?
  lyricsSearch: true, // busca de letras no LRCLIB na tela inicial?
  demo: false, // começa com músicas de exemplo?
});
