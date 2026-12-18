/**
 * exemplos.js — Músicas de exemplo da edição padrão.
 *
 * As letras foram escritas para o Letra Palco (não são de nenhum artista), só para
 * quem está testando ver o modo palco, a sincronia e os repertórios funcionando.
 * Entram uma vez só, no primeiro uso, e podem ser apagadas como qualquer música.
 */
export const EXEMPLOS_KEY = 'letra-palco:exemplos:v1';

/** Monta a letra no formato LRC: uma linha a cada `step` segundos, a partir de `start`. */
function lrc(lines, start = 4, step = 3.6) {
  return lines
    .map((text, i) => {
      const t = start + i * step;
      const m = String(Math.floor(t / 60)).padStart(2, '0');
      const s = (t % 60).toFixed(2).padStart(5, '0');
      return `[${m}:${s}]${text}`;
    })
    .join('\n');
}

const ESTRADA = [
  'Peguei a estrada de terra batida',
  'Com a viola no banco de trás',
  'O sol se pondo pintou minha vida',
  'De um jeito que a cidade não faz',
  'Ô, poeira que sobe no vento',
  'Leva embora o que me fez chorar',
  'Cada curva é um novo momento',
  'E o coração aprende a cantar',
  'Ô, ô, estrada de terra',
  'Me leva pra quem me espera',
  'Ô, ô, estrada de terra',
  'Hoje a noite é primavera',
];

const RETROVISOR = [
  'Olhei no retrovisor e vi seu nome',
  'Escrito na poeira do para-brisa',
  'Liguei o rádio pra matar a fome',
  'De ouvir a sua voz, que ainda me avisa',
  'Que amor de verdade não se apaga',
  'Só muda de endereço e de canção',
  'E a saudade, essa estrada sem placa,',
  'Me leva de volta pro seu coração',
  'Saudade no retrovisor',
  'Quanto mais eu acelero, mais perto ela fica',
  'Saudade no retrovisor',
  'Não tem freio pra esse amor',
];

const MODA = [
  'Quando a tarde cai devagarinho',
  'E o gado volta lá pro curral',
  'Eu pego a viola num cantinho',
  'Pra cantar a moda mais natural',
  'Fala de rio, de lua e de serra',
  'De um amor que ficou no sertão',
  'Toda moda que nasce da terra',
  'Volta pra casa no meu coração',
];

export const EXEMPLOS = [
  {
    key: 'exemplo:estrada-de-terra',
    title: 'Estrada de Terra',
    tom: 'G',
    lines: ESTRADA,
    step: 3.4,
    lists: ['sertanejo', 'animadas'],
  },
  {
    key: 'exemplo:saudade-no-retrovisor',
    title: 'Saudade no Retrovisor',
    tom: 'Am',
    lines: RETROVISOR,
    step: 3.8,
    lists: ['sofrencia', 'romanticas'],
  },
  {
    key: 'exemplo:moda-de-fim-de-tarde',
    title: 'Moda de Fim de Tarde',
    tom: 'D',
    lines: MODA,
    step: 4.2,
    lists: ['modao', 'acusticas'],
  },
].map((e) => ({
  key: e.key,
  source: 'exemplo',
  title: e.title,
  artist: 'Exemplo do Letra Palco',
  tom: e.tom,
  notes: 'Música de exemplo. Apague quando quiser.',
  syncedLyrics: lrc(e.lines, 4, e.step),
  duration: Math.round(4 + e.lines.length * e.step + 4),
  lists: e.lists,
}));

/**
 * Coloca os exemplos no repertório na primeira vez (se ele estiver vazio).
 * @returns {boolean} se colocou
 */
export function seedExamples(repertoire, storage = globalThis.localStorage) {
  try {
    if (storage.getItem(EXEMPLOS_KEY)) return false;
    storage.setItem(EXEMPLOS_KEY, new Date().toISOString());
  } catch {
    return false;
  }
  if (repertoire.size > 0) return false;
  const existing = new Set(repertoire.lists().map((l) => l.id));
  for (const { lists, ...song } of EXEMPLOS) {
    if (!repertoire.add(song).ok) return false;
    repertoire.setMemberships(song.key, lists.filter((id) => existing.has(id)));
  }
  return true;
}
