/**
 * phrases.js — Frases de boas-vindas (sertanejas, de resenha, sofrência...).
 * {nome} vira o primeiro nome da artista (config.js). As frases são originais.
 */

export const DEFAULT_PHRASE_CATEGORIES = [
  { id: 'fc-sertanejo', name: 'Expressões sertanejas' },
  { id: 'fc-resenha', name: 'Humor e resenha' },
  { id: 'fc-sofrencia', name: 'Sofrência' },
  { id: 'fc-modao', name: 'Modões' },
  { id: 'fc-motivacao', name: 'Motivacionais' },
  { id: 'fc-apresentacao', name: 'Frases de apresentação' },
  { id: 'fc-curtas', name: 'Frases curtas' },
];

const BANK = {
  'fc-sertanejo': [
    'É hoje que a giripoca vai piar, {nome}?',
    'Bora cantar, patroa?',
    'Chama na sanfona que o show vai começar!',
    'Hoje é dia de levantar poeira!',
    'Arreda o chapéu que lá vem a {nome}!',
    'Puxa o berrante, {nome}: a boiada tá esperando o show!',
    'Bota a bota, ajeita o chapéu e vamo que vamo!',
    'Ô trem bão de ver você no palco, {nome}!',
    'Hoje tem viola chorando e público cantando junto.',
    'Esquenta a garganta que a noite promete, {nome}!',
    'Lá vem a dona do palco, abre a porteira!',
    'Sertanejo bom é sertanejo ao vivo, e ao vivo é com você!',
    'Hoje o rodeio é de música, e a peoa é você!',
    'Segura o chapéu que a {nome} chegou!',
    'Prepara o laço, que hoje você vai laçar o público.',
  ],
  'fc-resenha': [
    'Se desafinar, fala que foi emoção!',
    'Hoje o ex vai sentir até de longe!',
    'Água do lado, letra na tela e o resto é com você, {nome}.',
    'Se o som falhar, canta mais alto que ninguém percebe!',
    'Lembrete oficial: quem pede "Evidências" é sempre o mais animado da mesa.',
    'Respira, sorri e finge que o ensaio foi perfeito.',
    'O público pede, a {nome} entrega e o garçom agradece.',
    'Hoje tem até tio dançando sozinho na pista.',
    'Se esquecer a letra, o Letra Palco segura a bronca.',
    'Afinação em dia, autoestima em 100% e o batom no lugar.',
    'Atenção, galera: a dona do microfone chegou!',
    'Se alguém pedir "toca Raul", manda o modão que dá certo.',
    'Hoje a resenha começa no primeiro acorde.',
    'Quem chega atrasado no show perde a sofrência de entrada!',
    'O Wi-Fi pode cair, mas o seu show não cai, {nome}!',
  ],
  'fc-sofrencia': [
    'Prepara o lencinho que hoje tem sofrência de primeira!',
    'Hoje é dia de cantar pra quem foi embora ouvir de longe.',
    'Dor de cotovelo tratada com música boa, receita da {nome}.',
    'Bora transformar coração partido em refrão cantado!',
    'Hoje a mesa do fundo vai chorar no copo, e vai ser lindo.',
    'Sofrência boa é aquela que a gente canta de olho fechado.',
    'Quem ama canta, quem sofre canta mais alto!',
    'Coração apertado, voz solta: hoje é noite de sofrência.',
    'A saudade pediu música, e você tem o repertório certo.',
    'Hoje tem gente mandando mensagem pro ex no meio do show.',
    'Alerta de sofrência: público emocionado à vista!',
    'Sofrer com estilo é com a {nome} no palco.',
    'Pode chorar, mas chora no ritmo!',
    'Hoje o refrão vai doer bonito.',
  ],
  'fc-modao': [
    'Hoje tem modão do jeito que o povo gosta!',
    'Viola caipira, voz de ouro e modão raiz: combinação perfeita.',
    'Modão bom é aquele que até o garçom canta junto.',
    'Pode pedir moda antiga que a {nome} tem na ponta da língua.',
    'Hoje é dia de honrar os clássicos, {nome}!',
    'O modão não envelhece, só fica mais bonito na sua voz.',
    'Uma moda de viola pra abrir o coração da galera.',
    'Hoje a saudade da roça vai bater forte no salão.',
    'Modão no repertório, público cantando do começo ao fim.',
    'Raiz forte, voz firme: hoje o modão é seu.',
    'Os clássicos estão afinados e esperando por você.',
    'Quem sabe cantar modão sabe emocionar, e você sabe.',
    'Hoje tem moda pra dançar agarradinho.',
  ],
  'fc-motivacao': [
    'O palco é seu, {nome}!',
    'Cada show é uma história nova. Bora escrever mais uma?',
    'Sua voz já fez muita gente sorrir. Hoje vai fazer de novo.',
    'Confia no ensaio, confia na voz e confia em você.',
    'Grandes cantoras também sentem frio na barriga. Bora!',
    'Hoje alguém vai guardar o seu show na memória.',
    'Você nasceu pra isso, {nome}. Solta essa voz!',
    'Um passo de cada vez, uma música de cada vez.',
    'O sucesso é a soma de cada noite bem cantada.',
    'Brilha, {nome}. O dourado combina com você!',
    'Quem canta com o coração nunca canta sozinha.',
    'Seu talento abre portas que nenhuma chave abre.',
    'Respira fundo: o melhor show é sempre o próximo.',
    'A plateia não quer perfeição, quer verdade. E isso você tem de sobra.',
    'Mais um show, mais uma conquista. Vai com tudo!',
  ],
  'fc-apresentacao': [
    'Boa noite, galera! Hoje a noite é nossa!',
    'Quem aí tá pronto pra cantar junto comigo?',
    'Levanta a mão quem veio pra sofrer cantando!',
    'Essa próxima é pra quem tá apaixonado!',
    'Quero ouvir vocês cantando bem alto agora!',
    'Brinda comigo, galera, que a noite tá só começando!',
    'Essa é pra quem tem saudade de alguém!',
    'Palmas pra banda, que sem ela não tem show!',
    'Obrigada por estarem aqui. Bora pra mais uma!',
    'Agora é o momento modão. Quem conhece canta!',
    'Essa música é especial: canta comigo, do jeitinho de vocês!',
    'Já que vocês tão animados, vou caprichar ainda mais!',
    'Bora acender a lanterna do celular nessa próxima?',
    'Quem aí tá com o coração partido? Essa é pra você!',
  ],
  'fc-curtas': [
    'Bora, {nome}!',
    'Hoje tem show!',
    'Voz afinada, coração aberto.',
    'Brilha, estrela!',
    'Que noite, hein?',
    'Partiu palco!',
    'É hoje!',
    'Solta a voz!',
    'Show de bola, {nome}!',
    'Tá pronta?',
    'Rainha do palco.',
    'Dourada e afinada.',
    'Bora fazer história!',
    'Respira e arrasa.',
    'Aplausos garantidos.',
    'Voz de ouro em ação.',
    'Microfone na mão, emoção no coração.',
    'Bora brilhar!',
    'Só alegria hoje!',
    'Show de primeira!',
  ],
};

let n = 0;
/** Frases padrão com ids fixos (frase-001, frase-002...). */
export const DEFAULT_PHRASES = Object.entries(BANK).flatMap(([categoryId, texts]) =>
  texts.map((text) => ({ id: `frase-${String(++n).padStart(3, '0')}`, text, categoryId })),
);

/** Troca {nome} pelo nome da artista. */
export function fillPhrase(text, name) {
  return String(text).replaceAll('{nome}', name);
}

/**
 * Sorteia uma frase ativa, sem repetir a última mostrada.
 * @param {{id:string, text:string, active:boolean}[]} phrases
 * @param {string|null} lastId
 * @param {() => number} [rng]
 */
export function pickPhrase(phrases, lastId, rng = Math.random) {
  const active = phrases.filter((p) => p.active !== false && p.text);
  if (active.length === 0) return null;
  const pool = active.length > 1 ? active.filter((p) => p.id !== lastId) : active;
  return pool[Math.floor(rng() * pool.length)] ?? pool[0];
}
