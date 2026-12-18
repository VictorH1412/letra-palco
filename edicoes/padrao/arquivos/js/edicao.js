/**
 * edicao.js — Edição PADRÃO do Letra Palco (letrapalco.netlify.app), vendida por assinatura.
 *
 * Igual para qualquer cantor: sem foto e sem nome. Pede código de acesso
 * (com 7 dias de teste grátis), começa com músicas de exemplo e não busca
 * letras na internet: o cantor cola a própria letra.
 */

/** Endereço do site publicado. */
export const APP_URL = 'https://letrapalco.netlify.app/';

/** Sem artista fixo: cada cantor usa do seu jeito. */
export const ARTIST = Object.freeze({
  name: null,
  firstName: null,
  instagram: null,
});

/** O que esta edição liga ou desliga. */
export const EDITION = Object.freeze({
  id: 'padrao',
  license: true, // pede código de acesso
  lyricsSearch: false, // o cantor cola a própria letra (sem busca no LRCLIB)
  demo: true, // começa com músicas de exemplo
  trialDays: 7, // teste grátis, contado a partir da 1ª vez que abre
  graceDays: 7, // tolerância depois do vencimento (show sem internet, pagamento atrasado)
  offlineDays: 30, // assinatura sem data de vencimento: confere online pelo menos a cada 30 dias
  maxDevices: 3, // aparelhos por código (o servidor é quem manda; aqui é só para o texto)
  buyUrl: '', // link para assinar (ex.: plano do Mercado Pago). Vazio: o botão não aparece.
  whatsapp: '', // WhatsApp de atendimento, só números com DDI e DDD (ex.: 5514999999999). Vazio: não aparece.
});
