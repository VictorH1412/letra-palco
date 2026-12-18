/**
 * saudacoes.js — A frase em cima da busca muda a cada vez que o site abre.
 *
 * Sorteia sem repetir: só volta a mostrar uma frase depois de passar por todas,
 * e nunca a mesma duas vezes seguidas. {nome} vira o nome da artista;
 * {hora} vira "Bom dia", "Boa tarde" ou "Boa noite".
 */

export const STORAGE_KEY = 'letra-palco:saudacoes:v1';

export const SAUDACOES = [
  'Hoje a giripoca vai piar, {nome}?',
  '{hora}, {nome}!',
  'Bora soltar a voz, {nome}?',
  'Ê trem bão! Hoje tem show, {nome}?',
  'Hoje tem modão, {nome}?',
  'Prepara o coração que hoje tem sofrência, {nome}!',
  'Hoje o povo vai cantar junto, {nome}!',
  'Uai, bora pro palco, {nome}?',
  'Hoje o bicho vai pegar, {nome}!',
  'Segura, peão! Hoje tem {nome} no palco!',
  'Arreda que lá vem a {nome}!',
  'Hoje o chão vai tremer, {nome}!',
  'É hoje que o povo chora no refrão, {nome}?',
  'Bão demais da conta! Bora, {nome}?',
  'Chama o violeiro que hoje tem show, {nome}!',
  'Aquece a garganta que a moda é boa, {nome}!',
  'Hoje é dia de lavar a alma, {nome}!',
  'Hoje a sanfona vai chorar, {nome}!',
  'Tá com a moda na ponta da língua, {nome}?',
  'Que a sofrência seja das boas, {nome}!',
  'Hoje o modão vai ecoar longe, {nome}!',
  'Pega o microfone e vem, {nome}!',
  'Esse palco é seu, {nome}!',
  'Sô, hoje vai ser bonito, {nome}!',
];

/** As mesmas frases, sem nome (edição padrão, usada por qualquer cantor). */
export const SAUDACOES_SEM_NOME = [
  'Hoje a giripoca vai piar?',
  '{hora}! Bora pro palco?',
  'Bora soltar a voz?',
  'Ê trem bão! Hoje tem show?',
  'Hoje tem modão?',
  'Prepara o coração que hoje tem sofrência!',
  'Hoje o povo vai cantar junto!',
  'Uai, bora pro palco?',
  'Hoje o bicho vai pegar!',
  'Segura, peão! Hoje tem show!',
  'Arreda que a voz chegou!',
  'Hoje o chão vai tremer!',
  'É hoje que o povo chora no refrão?',
  'Bão demais da conta! Bora?',
  'Chama o violeiro que hoje tem show!',
  'Aquece a garganta que a moda é boa!',
  'Hoje é dia de lavar a alma!',
  'Hoje a sanfona vai chorar!',
  'Tá com a moda na ponta da língua?',
  'Que a sofrência seja das boas!',
  'Hoje o modão vai ecoar longe!',
  'Pega o microfone e vem!',
  'Esse palco é seu!',
  'Sô, hoje vai ser bonito!',
];

/** "Bom dia" (5h–11h), "Boa tarde" (12h–17h) ou "Boa noite". */
function partOfDay(hour) {
  if (hour >= 5 && hour < 12) return 'Bom dia';
  if (hour >= 12 && hour < 18) return 'Boa tarde';
  return 'Boa noite';
}

export function fillGreeting(template, { name, hour = new Date().getHours() } = {}) {
  return template.replaceAll('{nome}', name).replaceAll('{hora}', partOfDay(hour));
}

function shuffle(list, random) {
  const a = [...list];
  for (let i = a.length - 1; i > 0; i--) {
    const j = Math.floor(random() * (i + 1));
    [a[i], a[j]] = [a[j], a[i]];
  }
  return a;
}

/**
 * Próxima frase (ainda com {nome}/{hora}). Guarda no aparelho o que falta mostrar.
 * @param {{storage?: {getItem(k:string):string|null, setItem(k:string,v:string):void}, random?: ()=>number, list?: string[]}} [o]
 */
export function nextGreeting({ storage = globalThis.localStorage, random = Math.random, list = SAUDACOES, key = STORAGE_KEY } = {}) {
  const valid = (i) => Number.isInteger(i) && i >= 0 && i < list.length;
  let saved = null;
  try {
    saved = JSON.parse(storage?.getItem(key) || 'null');
  } catch {
    saved = null;
  }
  const last = valid(saved?.last) ? saved.last : null;
  let bag = Array.isArray(saved?.bag) ? [...new Set(saved.bag.filter(valid))] : [];

  if (bag.length === 0) {
    // Nova rodada com todas; a última mostrada não pode abrir a rodada.
    bag = shuffle(list.map((_, i) => i), random);
    if (bag[0] === last && bag.length > 1) bag.push(bag.shift());
  }
  const index = bag.shift();
  try {
    storage?.setItem(key, JSON.stringify({ bag, last: index }));
  } catch {
    /* sem armazenamento: só não lembra a ordem */
  }
  return list[index];
}
