# Letra Palco

Site para a cantora ler a letra durante o show sem se perder. Ela digita o nome da música (ou do artista), escolhe o resultado e a letra aparece em tela cheia, grande e animada, com a linha atual em destaque.

- Sem cadastro, sem login, sem anúncios e sem banco de dados em servidor.
- As letras vêm do [LRCLIB](https://lrclib.net) (API aberta, sem chave), buscadas na hora.
- **Funciona sem internet**: as músicas salvas no **Meu repertório** ficam no próprio aparelho e abrem em modo avião.
- Feito para **tablet** (iPad e Android), mas também funciona em celular e notebook.
- Site estático: HTML, CSS e JavaScript puro. Não precisa de build.

## Identidade da Amanda Lopes

Esta versão está com a cara da cantora **Amanda Lopes**, tirada da vinheta dela:

- **Abertura:** o logo AL acende quando o app abre (uma vez por sessão; um toque pula; não aparece com "menos movimento").
- **Tela inicial:** foto no anel dourado, logo AL + AMANDA LOPES, saudação "Bom dia / Boa tarde / Boa noite, Amanda" e o Instagram **@amandalopescantora_** no rodapé.
- **Cores:** o preto `#070709` e os dourados `#F5D77F` / `#D4AF37` / `#996515` da identidade dela. A linha atual usa um dourado mais vivo (`#E8BE4F`, contraste 11,4:1), para ler bem no palco.
- **Detalhes:** as barrinhas de "ondas sonoras" da vinheta viram a barra de progresso da música, a estrela da linha do logo enfeita os títulos e o monograma AL é o ícone do app.

Para usar com outra artista, troque `ARTIST` em `js/config.js` e os arquivos de `brand/` (logo, monograma e foto) e `icons/`.

## Como usar no show

1. Digite a música ou o artista. Os resultados aparecem enquanto você digita.
2. Escolha uma versão. As que têm o selo **sincronizada** andam sozinhas no tempo da gravação e aparecem primeiro.
3. No modo palco, aperte **Iniciar** quando a música começar.
4. Se a letra adiantar ou atrasar, use os botões **−** / **+** da sincronia. O passo do ajuste é escolhido no seletor do meio: **0,1 s, 0,25 s, 0,5 s, 1 s, 2 s ou 5 s**. Também dá para **tocar numa linha** para pular até ela.
   - Se ela canta **mais rápido (ou mais devagar) que a gravação**, escolha a **Velocidade** da letra ao lado: **0,75×, 0,9×, 1×, 1,1×, 1,25× ou 1,5×**. A letra continua do ponto em que está, só que mais rápida; tocar numa linha continua valendo. Fora do 1× o seletor fica dourado. Na tela cheia também tem o seletor.
5. Em **Ajustes → Animação da letra**, escolha **Linha por linha** ou **Palavra por palavra** (as palavras da linha atual acendem no ritmo da música; tecla **L**). Quando o LRC tem tempo por palavra, ele é usado; quando não tem (o mais comum), o site distribui as palavras no tempo da linha.
6. Se a banda tocar num andamento diferente da gravação, abra **Ajustes → Rolagem livre**. A letra passa a subir numa velocidade que você controla.
7. Não achou a música? Use **Colar a letra manualmente**. Funciona com texto comum ou com LRC (com tempos).
8. Música do repertório: no alto do palco aparecem **‹ Anterior · 2/8 · Próxima ›**, dentro do repertório de onde ela foi aberta (Geral, Modão...). Na primeira, "Anterior" fica desativada; na última, "Próxima" fica desativada.
9. **Modo tela cheia** (botão com as quatro setas no alto do palco; no celular, ao lado do nome da música; tecla **F**): some tudo menos a letra e o nome da música. A letra fica centralizada e ocupa a tela; embaixo ficam controles discretos (anterior, −/+ da sincronia, play, próxima, velocidade da letra, A−/A+) e no canto o botão **Sair da tela cheia**. Com a música tocando, os controles somem depois de 3 s e voltam com um toque, o mouse ou o Tab (o primeiro toque só mostra os controles, não pula de linha). Sai com **Esc**, com o botão do canto ou com o "voltar" do celular. Entrar e sair não para nem reinicia a música: mesma música, mesmo ponto da sincronia. Usa a tela cheia do navegador quando ele deixa; no Safari do iPhone, que não deixa, o modo funciona dentro da janela (para sumir com as barras do Safari, instale o app).

### Atalhos de teclado (no modo palco)

| Tecla | O que faz |
|---|---|
| Espaço | Iniciar / pausar |
| ↑ / ↓ ou Page Up / Page Down | Linha anterior / próxima (pedal Bluetooth) |
| N / A | Próxima / anterior música do repertório |
| L | Linha por linha / palavra por palavra |
| ← / → | Atrasar / adiantar a letra no passo escolhido (na rolagem livre: velocidade) |
| + / − | Letra maior / menor (28 a 96 px) |
| F | Modo tela cheia (liga / desliga) |
| Esc | Fechar os ajustes / sair do modo tela cheia |

Os atalhos podem ser desligados em **Ajustes**.

## Duas edições: a da Amanda e a padrão (por assinatura)

O mesmo código gera dois sites. Quem decide é a variável `LETRA_EDICAO` do site na Netlify; o `tools/build.mjs` monta a pasta `dist/` antes de publicar.

| | Amanda (`amandalopes-oficial.netlify.app`) | Padrão (`letrapalco.netlify.app`) |
|---|---|---|
| `LETRA_EDICAO` | vazia | `padrao` |
| Foto, logo e Instagram | da Amanda | nenhum (disco do Letra Palco) |
| Busca de letras (LRCLIB) | sim | não: o cantor cola a própria letra |
| Código de acesso | não | sim, com 7 dias de teste grátis |
| Músicas de exemplo | não | 3, com letras escritas para o app |

O que muda na edição padrão fica em `edicoes/padrao/`: `arquivos/` (ex.: `js/edicao.js`, ícones, manifest) sobrescreve os do site, e `blocos/*.html` troca os trechos de `index.html` marcados com `<!-- edicao:nome -->`. A edição da Amanda sai idêntica ao repositório (há teste para isso).

**Créditos da Netlify (plano grátis: 300 por mês; cada publicação gasta 15):** antes de montar, a Netlify roda `tools/precisa-publicar.sh`. Ele pula a publicação quando só mudaram testes, documentação (`*.md`) ou arquivos da outra edição (`edicoes/` e `painel/` não republicam o site da Amanda; `brand/` e `js/edicao.js` não republicam o padrão). Na dúvida (primeira publicação, cache perdido, publicação manual), publica. Para não publicar um envio de propósito, coloque `[skip netlify]` na mensagem do commit.

Para testar a padrão no computador: `node tools/build.mjs padrao dist-padrao` e `node tests/e2e/serve_edicao.mjs dist-padrao 8790` (as funções rodam com armazenamento em memória).

### Códigos de acesso (edição padrão)

- **Painel:** `letrapalco.netlify.app/painel/`, com a chave do painel. A Netlify guarda só o SHA-256 da chave, na variável `LETRA_ADMIN_HASH` (sem ela, o painel fica desligado).
- **Novo cliente:** nome, WhatsApp (opcional) e validade: *Assinatura (até eu cancelar)* ou 1, 3, 6 e 12 meses. O painel mostra o código e monta a mensagem pronta (copiar ou abrir no WhatsApp).
- **Cada código vale em até 3 aparelhos.** "Liberar aparelhos" zera a contagem (ex.: o cantor trocou de tablet).
- **Cancelar / Reativar / +1 mês:** o app confere quando tem internet (no máximo a cada 6 horas).
- **No app:** 7 dias de teste a partir da primeira vez que abre. Com data de vencimento, funciona até a data + 7 dias de tolerância. Sem data, precisa conferir online pelo menos a cada 30 dias. Nunca trava no meio de uma música: espera sair do palco. Se o servidor estiver fora do ar, ninguém é bloqueado por isso.
- Link de assinatura e WhatsApp de atendimento: `buyUrl` e `whatsapp` em `edicoes/padrao/arquivos/js/edicao.js` (vazios, os botões não aparecem).

## Repertórios por estilo

Na tela inicial, em **Repertórios**, ficam os cartões (cada um é um disco na capa, com o ícone do estilo). **Ver todos** abre a biblioteca.

- **Repertório Geral**: todas as músicas salvas, na ordem do show. Não pode ser excluído.
- Já vêm prontos: Sertanejo, Modão, Sofrência, Sertanejo Universitário, Românticas, Animadas, Acústicas, Forró, Arrocha e Piseiro.
- **Novo repertório**: nome, descrição (opcional) e ícone. Pelo botão **⋯** de cada cartão: editar nome e descrição, duplicar e excluir (com confirmação; as músicas continuam no Geral). **Organizar** muda a ordem dos cartões.
- Renomear (ex.: "Modão" → "Modão Sertanejo") não perde nada: o repertório continua com as mesmas músicas e o mesmo endereço.
- Uma música pode estar em vários repertórios sem ser cadastrada de novo. Ao **Salvar** uma música, o app pergunta em quais estilos ela entra (o Geral é automático). Numa música já salva, o botão **Salva** do palco escolhe os repertórios dela.
- **Editar música** (no ⋯ da música): nome, artista, tom, duração, observações e a letra. Vale para todos os repertórios onde ela está. O tom aparece no palco, ao lado de quem canta.
- Na página de cada repertório: descrição, quantas músicas, duração estimada, busca, **Adicionar músicas**, **Organizar** (subir, descer, tirar) e **Começar o show**. Aberta de um repertório, a música anda com **Anterior / Próxima** dentro dele.
- Duplicar copia a ordem e as músicas, sem duplicar os cadastros.

## Minha estrada: shows, lugares e financeiro

Na tela inicial, em **Minha estrada**:

- **Shows:** registre cada show com a data, o lugar, o cachê e quanto foi pago a cada músico. A conta (cachê − músicos = lucro) aparece na hora. Os nomes dos músicos já usados aparecem como sugestão.
- **Lugares:** nome, cidade e estado de cada lugar onde a Amanda cantou (a cidade é conferida na lista do IBGE), com um mapa que mostra um ponto em cada cidade.
- **Financeiro:** quanto foi recebido, quanto foi pago aos músicos e o lucro (este mês, este ano ou tudo), com um gráfico simples do lucro por mês.

Tudo fica no aparelho (IndexedDB) e funciona sem internet, como o resto do app.

## Cópia na nuvem (para não perder nada)

Limpar o navegador apaga os dados do site. Para não perder nada, na tela inicial, em **Cópia na nuvem**:

1. Toque em **Ligar cópia automática**. Aparece um **código de recuperação** (ex.: `K7QM-3XRA-9PZD-4HTW`): anote, mande para o seu WhatsApp ou tire um print.
2. Pronto: sempre que algo mudar e tiver internet, o app guarda sozinho uma cópia (repertório com as letras, ajustes, shows, lugares e financeiro).
3. Limpou o navegador ou trocou de tablet? Toque em **Recuperar com código**, digite o código e tudo volta.

Como funciona: a cópia vai para a função `netlify/functions/nuvem.mjs` (Netlify Blobs, na conta da Netlify do site). Não tem login: o código é a chave, e no servidor fica guardado só o resumo (hash SHA-256) dele, nunca o código em si. Só funciona no endereço da Netlify (no GitHub Pages não há função).

## Virar app: tocar no ícone e já abrir

O Letra Palco já é um app instalável (PWA). Não precisa de loja nem de pagar nada:

1. Publique o site uma vez (veja **Publicar de graça**).
2. Abra o endereço no tablet. Na tela inicial do site aparece o cartão **Instale o app neste aparelho**:
   - **Android:** toque em **Instalar app** e confirme.
   - **iPad/iPhone:** o cartão mostra os 2 toques: **Compartilhar → Adicionar à Tela de Início**.
3. Pronto: o ícone **Letra Palco** fica na tela inicial. Um toque e ele abre direto em tela cheia, sem barra do navegador e sem internet (com as músicas salvas no repertório).

### E um app de loja (Play Store / App Store)?

Dá, mas para uma cantora só não costuma valer a pena:

- **Android (APK):** o [PWABuilder](https://www.pwabuilder.com) gera um APK a partir do endereço publicado, sem programar. Dá para instalar o APK direto no tablet. Para publicar na Play Store, a conta de desenvolvedor custa US$ 25 uma vez.
- **iPad (App Store):** precisa de um Mac com Xcode e da conta Apple Developer (US$ 99 por ano).

## Preparar o tablet para o show (sem internet)

O site precisa estar publicado (veja **Publicar de graça**, abaixo), porque o modo sem internet só funciona em endereço `https://`.

1. **Com internet**, abra o site no tablet.
2. **Instale na tela inicial** e abra sempre pelo ícone (assim também some a barra do navegador):
   - **iPad (Safari):** botão Compartilhar → **Adicionar à Tela de Início**.
   - **Tablet Android (Chrome):** menu ⋮ → **Instalar app** (ou **Adicionar à tela inicial**).
3. **Dentro do app aberto pelo ícone**, busque cada música do show e toque em **Salvar**. Letra colada também pode ser salva: abra no modo palco e toque em **Salvar**.
4. Arrume a ordem do show em **Meu repertório → Editar** (setas ↑ ↓ e Remover). Toque em **Concluir** para esconder esses botões.
5. Quando aparecer **"Pronto para usar sem internet neste aparelho"**, ponha o tablet em **modo avião** e confira se as músicas abrem.

No show, toque em **Começar o show** (abre a 1ª música) e, ao terminar cada uma, em **Próxima** (ou tecla **N**). Para voltar, **Anterior** (ou tecla **A**).

**Importante:**

- No iPad e no iPhone, o app aberto pelo ícone tem um armazenamento **separado** do Safari. Monte o repertório dentro do app aberto pelo ícone, não no Safari.
- Cada música salva lembra o ajuste de sincronia (±0,5 s), a velocidade da letra (ex.: 1,25×) e o modo de leitura escolhidos para ela.
- O repertório fica **só naquele aparelho e naquele navegador**. Ele não vai para nenhum servidor e não passa sozinho de um aparelho para outro.
- Apagar os dados do site nas configurações do navegador apaga o repertório. O site pede ao navegador para não apagar sozinho quando faltar espaço.

### Pedal Bluetooth (virar a página com o pé)

Pedais como AirTurn ou PageFlip funcionam como um teclado. Deixe o pedal no modo que manda **↑/↓** ou **Page Up/Page Down**: cada toque vai para a linha anterior ou para a próxima. Evite o modo **←/→**, porque essas teclas ajustam a sincronia em ±0,5 s.

## Rodar no seu computador

Precisa só de um servidor de arquivos simples. O site usa módulos JavaScript, por isso abrir o `index.html` com dois cliques não funciona.

Com Python (já vem no macOS e na maioria dos Linux):

```bash
cd letra-palco
python3 -m http.server 8000
```

Ou com Node.js:

```bash
cd letra-palco
npx serve -l 8000 .
```

Depois abra <http://localhost:8000> no navegador.

Para testar no celular na mesma rede Wi-Fi, abra `http://IP-DO-COMPUTADOR:8000`. A tela sempre acesa só funciona em `https://` ou em `localhost`, então para o show use a versão publicada (abaixo).

## Publicar de graça

Antes de publicar, troque `APP_URL` em `js/config.js` pelo endereço do seu site ou repositório. Esse endereço vai no header `Lrclib-Client`, que identifica o app para o LRCLIB.

Toda vez que publicar uma versão nova, troque também o valor de `VERSION` no começo do `sw.js` (por exemplo, para a data do dia). O tablet baixa a versão nova sozinho na próxima vez que abrir o site com internet.

### Opção 1: GitHub Pages (mais simples)

1. Crie um repositório no GitHub e envie todos os arquivos desta pasta.
2. No repositório, vá em **Settings → Pages**.
3. Em **Source**, escolha **Deploy from a branch**, a branch `main` e a pasta `/ (root)`. Salve.
4. Em 1 ou 2 minutos o site fica em `https://SEU-USUARIO.github.io/NOME-DO-REPOSITORIO/`.

O GitHub Pages não roda o proxy opcional, mas ele não é necessário: o LRCLIB libera CORS e o site chama a API direto do navegador.

### Opção 2: Netlify

1. Envie os arquivos para um repositório no GitHub.
2. Entre em <https://app.netlify.com>, clique em **Add new project** (em contas antigas, **Add new site**) → **Import an existing project** e escolha o repositório.
3. Não precisa de comando de build. A pasta de publicação é `.` (já configurado em `netlify.toml`).
4. O proxy opcional `/api/lrclib` (`netlify/functions/lrclib.mjs`) e os headers de segurança são publicados junto.

Também dá para arrastar a pasta para a área de deploy manual do Netlify. Nesse caso o site funciona igual, só que sem o proxy opcional.

### Opção 3: Vercel

1. Entre em <https://vercel.com/new> e importe o repositório.
2. Em **Framework Preset**, deixe **Other**, sem comando de build.
3. A função `api/lrclib.mjs` vira o proxy opcional em `/api/lrclib`, e os headers vêm do `vercel.json`.

### Dica para o iPhone

O Safari do iPhone não deixa um site ocupar a tela toda. Para tirar as barras do navegador, abra o site, toque em **Compartilhar → Adicionar à Tela de Início** e abra pelo ícone.

A tela sempre acesa depende do navegador (no iPhone, iOS 16.4 ou mais novo). Quando ela está ligada, aparece a etiqueta **Tela acesa** no alto do modo palco. Faça um teste num ensaio: se a tela apagar, deixe o **Bloqueio Automático** em "Nunca" durante o show.

## Como funciona

| Arquivo | Para que serve |
|---|---|
| `index.html` | Telas de busca e de palco, e a janela de colar a letra |
| `css/styles.css` | Visual: tema escuro com dourado, tema claro, tamanhos, celular, tablet e notebook |
| `js/lrc.js` | **Leitor de LRC** (funções puras e testáveis): `parseLRC`, `parsePlain`, `findCurrentIndex`… |
| `js/api.js` | Cliente do LRCLIB: header `Lrclib-Client`, status HTTP, `Retry-After`, plano B pelo proxy |
| `js/search.js` | Busca com espera de 300 ms, estados de carregando, erro e "não encontrei" |
| `js/stage.js` | Modo palco: cronômetro, linha atual, rolagem suave, rolagem livre |
| `js/settings.js` | Preferências (tamanho, espaçamento, tema, fonte para dislexia), guardadas só no aparelho |
| `js/velocidade.js` | Velocidade da letra sincronizada (0,75× a 1,5×) e o cronômetro que anda nessa velocidade |
| `js/repertoire.js` | **Meu repertório**: músicas salvas no aparelho, ordem do show, sincronia e modo de cada uma |
| `brand/` | Logo AL + AMANDA LOPES, monograma AL e foto da Amanda (tirados da vinheta, com fundo transparente) |
| `js/install.js` | Botão **Instalar app** (Android) e passo a passo do iPad; some quando já está aberto pelo ícone |
| `sw.js` | Service worker: guarda os arquivos do site no aparelho para abrir sem internet. Não guarda respostas do LRCLIB |
| `js/app.js` | Liga tudo: atalhos, modo tela cheia, tela sempre acesa (Wake Lock), voltar do celular |
| `proxy/lrclib-proxy.mjs` | Proxy mínimo e opcional (só `search` e `get`, sem guardar nada) |
| `api/lrclib.mjs`, `netlify/functions/lrclib.mjs` | O proxy publicado na Vercel ou no Netlify |

### O leitor de LRC (`js/lrc.js`)

- Lê `[mm:ss]`, `[mm:ss.x]`, `[mm:ss.xx]` e `[mm:ss.xxx]`.
- Ignora metadados (`[ar:]`, `[ti:]`, `[al:]`, `[by:]`, `[length:]`…) e aplica o `[offset:]`.
- Aceita várias marcações na mesma linha: `[00:30.00][01:45.10]Refrão`.
- Linha vazia com tempo vira pausa instrumental (♪). O site mostra "Começa em 12 s" e "Volta em 8 s".
- Remove marcações por palavra (`<00:12.34>`) e devolve as linhas em ordem de tempo.

### Sobre o CORS e o proxy

O código do servidor do LRCLIB libera qualquer origem, aceita o header `Lrclib-Client` e expõe o `Retry-After` (veja `server/src/router.rs` no repositório do LRCLIB). Por isso o site chama a API direto do navegador. O proxy só entra em ação se essa chamada falhar por rede ou CORS (por exemplo, um bloqueio na rede da casa de show), e só existe no Netlify e na Vercel.

## Testes

```bash
npm test                              # leitor de LRC, API, proxy, repertório e lista do sw.js (Node 18+)
python3 tests/e2e/check_contrast.py   # contraste WCAG das cores
pip install playwright && python -m playwright install chromium
python3 tests/e2e/test_site.py        # teste completo no navegador
```

O teste no navegador também simula tablets (iPad Pro 11, iPad Mini e Galaxy Tab S4, em pé e deitados) e o modo avião. O LRCLIB é simulado com respostas no formato real (`tests/fixtures/lrclib.mjs`). Os ids, as durações, quais versões têm tempos e a estrutura das letras (marcações, pausas e estrofes) vieram da API de verdade. O texto foi trocado por palavras inventadas, porque o projeto não guarda letras. Para rodar também a checagem de acessibilidade, baixe o `axe.min.js` do pacote `axe-core` e passe o caminho: `python3 tests/e2e/test_site.py caminho/axe.min.js`.

## Créditos e licenças

- Letras: [LRCLIB](https://lrclib.net), buscadas em tempo real e com o crédito mostrado na tela.
- Fonte: Atkinson Hyperlegible Next (Braille Institute), licença SIL OFL 1.1.
- Fonte para dislexia: OpenDyslexic (Abbie Gonzalez), licença SIL OFL 1.1.
- Fonte da saudação: Cormorant Garamond, licença SIL OFL 1.1.
- Logo, monograma e foto: identidade visual da Amanda Lopes, usados com a autorização dela; não fazem parte da licença MIT do código.
- Mapa: contorno dos estados do [Natural Earth](https://www.naturalearthdata.com) (domínio público), simplificado por `tools/build-geo.py`.
- Cidades: lista de municípios do IBGE com coordenadas, do projeto [kelvins/municipios-brasileiros](https://github.com/kelvins/municipios-brasileiros) (licença MIT, em `data/LICENSE-municipios.txt`).
- Código: licença MIT.
