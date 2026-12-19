/**
 * repertorios-ui.js — A biblioteca de repertórios:
 *
 *   #/repertorios        todos os repertórios em cartões (Geral + estilos)
 *   #/repertorios/modao  a página de um repertório: músicas, busca, organizar, começar o show
 *
 * Também cuida das janelas: novo/editar repertório, editar música,
 * "em quais repertórios?" e adicionar músicas a um repertório.
 * Os dados ficam em repertoire.js; aqui é só a tela.
 */
import { $, toast, announce } from './ui.js';
import { h, btn, fill, plural, confirmAction } from './dom.js';
import { icon } from './icons.js';
import { fold } from './store.js';
import { formatOffset } from './lrc.js';
import { formatRate } from './velocidade.js';
import { GERAL_ID, LIST_ICONS, LIMITS, TONS, listDuration, formatTotalTime, formatSongTime, parseSongTime } from './repertoire.js';

export const REP_RE = /^#\/repertorios(?:\/([a-z0-9-]+))?\/?$/;
export const isRepHash = (hash = location.hash) => REP_RE.test(hash);

const ICON_NAMES = {
  disco: 'Disco',
  chapeu: 'Chapéu',
  viola: 'Viola',
  copo: 'Taça',
  estrela: 'Estrela',
  coracao: 'Coração',
  raio: 'Raio',
  fogueira: 'Fogueira',
  sanfona: 'Sanfona',
  lua: 'Lua',
  caixa: 'Caixa de som',
  microfone: 'Microfone',
  nota: 'Nota musical',
  flor: 'Flor',
};

const ERRORS = {
  'sem-nome': 'Escreva o nome do repertório.',
  'nome-repetido': 'Já existe um repertório com esse nome. Escolha outro.',
  'sem-titulo': 'Escreva o nome da música.',
  tom: 'Escolha um tom da lista.',
  duracao: 'Escreva a duração como minutos:segundos, por exemplo 3:45.',
  'sem-letra': 'A letra não pode ficar vazia.',
  'nao-achou': 'Não encontrei essa música. Ela pode ter sido apagada em outra aba.',
  armazenamento: 'Não deu para salvar: o armazenamento deste aparelho está cheio ou bloqueado.',
};

/** "12 músicas" e "≈ 48 min" de uma lista de músicas. */
function stats(songs) {
  const d = listDuration(songs);
  return { count: plural(songs.length, 'música', 'músicas'), time: songs.length ? `${d.approx ? '≈ ' : ''}${formatTotalTime(d.seconds)}` : '' };
}

/** O disco (com o ícone do estilo no selo do meio). Só enfeite: o nome está no texto. */
function record(iconName, className = '') {
  return h('span', { class: `record ${className}`.trim(), 'aria-hidden': 'true' }, h('span', { class: 'record-shine' }), h('span', { class: 'record-label' }, icon(iconName)));
}

const field = (label, control, hint) =>
  h('div', { class: 'field' }, h('label', { htmlFor: control.id, text: label }), control, hint ? h('p', { class: 'hint', id: `${control.id}-hint`, text: hint }) : null);

/**
 * @param {object} o
 * @param {ReturnType<import('./repertoire.js').createRepertoire>} o.repertoire
 * @param {(key:string, listId:string)=>void} o.openSong     abre a música no palco, navegando dentro do repertório
 * @param {(listId:string)=>void} o.goSearch               vai para a busca (salvar música nova neste repertório)
 * @param {boolean} [o.lyricsSearch]  a edição busca letras na internet? (não: o cantor cola a letra)
 * @param {()=>boolean} o.reducedMotion
 * @param {ReturnType<import('./tocadas.js').createPlayed>} o.played  músicas já tocadas no show de hoje
 */
export function createRepertoriosUI({ repertoire, openSong, goSearch, played, reducedMotion = () => false, lyricsSearch = true }) {
  /** Textos de "música nova": buscar no LRCLIB ou colar a letra, conforme a edição. */
  const NEW = lyricsSearch
    ? {
        icon: 'search',
        label: 'Buscar música nova',
        geral: 'Buscar música',
        notFound: 'Toque em Buscar música nova para procurar no LRCLIB.',
        noSongs: 'Você ainda não salvou nenhuma música. Busque uma e toque em Salvar: ela entra neste repertório.',
        geralEmpty: 'Busque uma música na tela inicial e toque em Salvar. Ela fica guardada neste aparelho e abre mesmo sem internet.',
        listEmpty: 'Escolha entre as músicas que você já salvou, ou busque uma nova.',
        listEmptyNone: 'Busque uma música e toque em Salvar: ela entra aqui e no Repertório Geral.',
      }
    : {
        icon: 'plus',
        label: 'Colar letra nova',
        geral: 'Nova música',
        notFound: 'Toque em Colar letra nova para adicionar.',
        noSongs: 'Você ainda não tem músicas. Toque em Colar letra nova: ela entra neste repertório.',
        geralEmpty: 'Toque em Nova música e cole a letra. Ela fica guardada neste aparelho e abre mesmo sem internet.',
        listEmpty: 'Escolha entre as músicas que você já tem, ou cole uma letra nova.',
        listEmptyNone: 'Toque em Adicionar músicas e cole a letra: ela entra aqui e no Repertório Geral.',
      };
  const view = $('#rep-view');
  const content = $('#rep-content');
  const rail = $('#rep-rail');
  const dialog = $('#rep-dialog');
  const sheet = $('#rep-sheet');

  const ui = {
    hash: '',
    query: '', // busca na página atual
    organizing: false, // modo organizar (biblioteca ou página)
    flash: new Set(), // músicas/repertórios recém-adicionados (brilham uma vez)
    lastListId: null, // de qual repertório veio (para a animação de volta)
    pending: null, // "salvar também neste repertório" (veio de Adicionar músicas → Buscar)
  };

  const pendingEl = $('#rep-pending');

  /* ------------------------------------------------------------ transição */

  const canMorph = () => typeof document.startViewTransition === 'function' && !reducedMotion();

  /** Marca o disco e o nome de um cartão para "voarem" até a página do repertório. */
  function markMorph(card) {
    if (!card || !canMorph()) return;
    clearMorph();
    card.querySelector('.record')?.style.setProperty('view-transition-name', 'rep-art');
    card.querySelector('.sleeve-name')?.style.setProperty('view-transition-name', 'rep-name');
  }
  function clearMorph() {
    for (const el of document.querySelectorAll('.sleeve .record, .sleeve .sleeve-name')) el.style.removeProperty('view-transition-name');
  }

  /** Troca a tela com transição suave (ou sem, se o aparelho pedir menos movimento). */
  function transition(update) {
    if (canMorph()) {
      const t = document.startViewTransition(update);
      // Se outra transição começar no meio, esta é pulada: não é erro.
      t.ready.catch(() => {});
      t.finished.then(clearMorph, clearMorph);
      return t.updateCallbackDone.catch(() => {});
    }
    update();
    if (!reducedMotion()) {
      content.classList.remove('rep-enter');
      void content.offsetWidth; // reinicia a animação
      content.classList.add('rep-enter');
    }
    return Promise.resolve();
  }

  /* ---------------------------------------------------------- janelas */

  /** Janela com formulário; devolve o que onSubmit retornar (ou null se cancelar). */
  function openForm({ title, intro, fields, submitLabel = 'Salvar', wide = false, onSubmit }) {
    const error = h('p', { class: 'field-error', 'aria-live': 'assertive' });
    const form = h(
      'form',
      { class: 'dialog-body rep-form', novalidate: true },
      h('h2', { id: 'rep-dialog-title', text: title }),
      intro ? h('p', { class: 'hint rep-form-intro', text: intro }) : null,
      fields,
      error,
      h(
        'div',
        { class: 'dialog-actions' },
        btn({ label: 'Cancelar', className: 'btn btn-secondary', onclick: () => dialog.close() }),
        h('button', { type: 'submit', class: 'btn btn-primary', text: submitLabel }),
      ),
    );
    return new Promise((resolve) => {
      let result = null;
      form.addEventListener('submit', (e) => {
        e.preventDefault();
        error.textContent = '';
        const r = onSubmit({ fail: (msg, el) => ((error.textContent = msg), el?.focus(), null) });
        if (r === null || r === undefined) return;
        result = r;
        dialog.close();
      });
      dialog.classList.toggle('dialog-wide', wide);
      fill(dialog.querySelector('.rep-dialog-body'), form);
      dialog.addEventListener('close', () => resolve(result), { once: true });
      dialog.showModal();
      form.querySelector('input:not([type=checkbox]):not([type=radio]), textarea, select')?.focus();
    });
  }

  /** Folha de opções (lista de ações). */
  function openSheet({ title, subtitle, actions }) {
    const run = (a) => () => {
      sheet.close();
      setTimeout(a.run, 0);
    };
    fill(
      sheet.querySelector('.sheet-body'),
      h('h2', { id: 'rep-sheet-title', class: 'sheet-title', text: title }),
      subtitle ? h('p', { class: 'sheet-sub', text: subtitle }) : null,
      h(
        'ul',
        { class: 'sheet-actions' },
        actions.filter(Boolean).map((a) => h('li', {}, btn({ icon: a.icon, label: a.label, className: `sheet-action${a.danger ? ' is-danger' : ''}`, onclick: run(a) }))),
      ),
      btn({ label: 'Fechar', className: 'btn btn-secondary sheet-close', onclick: () => sheet.close() }),
    );
    sheet.showModal();
    sheet.querySelector('.sheet-action')?.focus();
  }

  /** Escolha de repertórios em "pílulas" (checkbox). Devolve o elemento e como ler o que foi marcado. */
  function listChooser(selected = [], idPrefix = 'pick') {
    const want = new Set(selected);
    const lists = repertoire.lists();
    const geral = repertoire.getList(GERAL_ID);
    const boxes = lists.map((l) => {
      const input = h('input', { type: 'checkbox', id: `${idPrefix}-${l.id}`, value: l.id, checked: want.has(l.id), class: 'chip-input' });
      return h('li', {}, input, h('label', { htmlFor: input.id, class: 'pick-chip' }, icon(l.icon), h('span', { text: l.name }), icon('check', 'pick-check')));
    });
    const el = h(
      'fieldset',
      { class: 'chooser' },
      h('legend', { text: 'Repertórios' }),
      h('p', { class: 'chooser-geral' }, icon('lock'), h('span', {}, h('strong', { text: geral.name }), ': todas as músicas salvas ficam nele.')),
      lists.length ? h('ul', { class: 'chips' }, boxes) : h('p', { class: 'hint', text: 'Você ainda não tem repertórios por estilo. Crie um na tela Repertórios.' }),
    );
    return { el, value: () => [...el.querySelectorAll('.chip-input:checked')].map((i) => i.value) };
  }

  /**
   * "Em quais repertórios?" — usado ao salvar uma música nova e em "Repertórios desta música".
   * @returns {Promise<string[]|null>} ids escolhidos, ou null se cancelou
   */
  function pickLists({ title, songTitle, selected = [], submitLabel = 'Salvar' }) {
    const pre = new Set(selected);
    if (ui.pending && repertoire.getList(ui.pending)) pre.add(ui.pending);
    const chooser = listChooser([...pre], 'pick');
    return openForm({
      title,
      intro: songTitle ? `“${songTitle}”` : '',
      fields: chooser.el,
      submitLabel,
      onSubmit: () => ({ ids: chooser.value() }),
    }).then((r) => (r ? r.ids : null));
  }

  /* ------------------------------------------------- repertório: criar / editar */

  function iconPicker(current) {
    return h(
      'fieldset',
      { class: 'icon-picker' },
      h('legend', { text: 'Ícone' }),
      h(
        'div',
        { class: 'icon-grid' },
        LIST_ICONS.map((name) => {
          const input = h('input', { type: 'radio', name: 'rep-icon', id: `rep-icon-${name}`, value: name, checked: name === current, class: 'icon-input' });
          return h('span', { class: 'icon-option' }, input, h('label', { htmlFor: input.id, title: ICON_NAMES[name] }, icon(name), h('span', { class: 'sr-only', text: ICON_NAMES[name] })));
        }),
      ),
    );
  }

  async function editList(id = null) {
    const list = id ? repertoire.getList(id) : null;
    const isGeral = id === GERAL_ID;
    const name = h('input', { type: 'text', id: 'rep-name', value: list?.name || '', autocomplete: 'off', maxlength: LIMITS.listName, placeholder: 'Ex.: Festa junina' });
    const desc = h('textarea', { id: 'rep-desc', rows: 3, maxlength: LIMITS.listDescription, placeholder: 'Ex.: Para abrir o show, com o público cantando junto' });
    desc.value = list?.description || '';
    const picker = isGeral ? null : iconPicker(list?.icon || 'disco');
    const r = await openForm({
      title: list ? (isGeral ? `Editar ${list.name}` : 'Editar repertório') : 'Novo repertório',
      fields: h(
        'div',
        { class: 'form-grid' },
        field('Nome', name),
        h('div', { class: 'field' }, h('label', { htmlFor: 'rep-desc' }, 'Descrição ', h('span', { class: 'optional', text: '(opcional)' })), desc),
        picker,
      ),
      submitLabel: list ? 'Salvar' : 'Criar repertório',
      onSubmit: ({ fail }) => {
        const patch = { name: name.value, description: desc.value };
        if (picker) patch.icon = picker.querySelector('input:checked')?.value || 'disco';
        const res = list ? repertoire.updateList(id, patch) : repertoire.createList(patch);
        if (!res.ok) return fail(ERRORS[res.error] || ERRORS.armazenamento, res.error === 'armazenamento' ? null : name);
        return { id: list ? id : res.id };
      },
    });
    if (!r) return;
    if (list) {
      toast(list.name === repertoire.getList(id).name ? 'Repertório atualizado.' : `Agora se chama “${repertoire.getList(id).name}”.`);
    } else {
      ui.flash.add(r.id);
      toast(`Repertório “${repertoire.getList(r.id).name}” criado.`);
      location.hash = `#/repertorios/${r.id}`;
    }
  }

  async function deleteList(id) {
    const list = repertoire.getList(id);
    if (!list || list.fixed) return;
    const n = list.keys.length;
    const geral = repertoire.getList(GERAL_ID).name;
    const ok = await confirmAction({
      title: `Excluir “${list.name}”?`,
      message: n ? `${n === 1 ? 'A música dele continua salva' : `As ${n} músicas dele continuam salvas`} no ${geral} e nos outros repertórios.` : 'Ele está vazio.',
      confirm: 'Excluir',
      danger: true,
    });
    if (!ok) return;
    if (!repertoire.deleteList(id)) {
      toast(ERRORS.armazenamento, 4000);
      return;
    }
    toast(`“${list.name}” foi excluído.`);
    if (location.hash === `#/repertorios/${id}`) location.hash = '#/repertorios';
  }

  function duplicateList(id) {
    const r = repertoire.duplicateList(id);
    if (!r.ok) {
      toast(ERRORS.armazenamento, 4000);
      return;
    }
    ui.flash.add(r.id);
    toast(`Cópia criada: “${repertoire.getList(r.id).name}”.`);
    if (location.hash !== '#/repertorios') location.hash = '#/repertorios';
    else render(location.hash, { focus: false });
  }

  function listSheet(list, { onPage = false } = {}) {
    const many = list.keys.length > 1;
    openSheet({
      title: list.name,
      subtitle: stats(repertoire.songsOf(list.id)).count,
      actions: [
        !onPage && { icon: 'next', label: 'Abrir', run: () => (location.hash = `#/repertorios/${list.id}`) },
        { icon: 'edit', label: 'Editar nome e descrição', run: () => editList(list.id) },
        { icon: 'copy', label: 'Duplicar', run: () => duplicateList(list.id) },
        onPage && many && { icon: 'list', label: 'Ordenar por nome (A–Z)', run: () => sortList(list.id, 'title') },
        onPage && many && { icon: 'mic', label: 'Ordenar por artista (A–Z)', run: () => sortList(list.id, 'artist') },
        !list.fixed && { icon: 'trash', label: 'Excluir repertório', danger: true, run: () => deleteList(list.id) },
      ],
    });
  }

  function sortList(id, by) {
    if (repertoire.sortList(id, by)) toast(by === 'artist' ? 'Ordenado por artista.' : 'Ordenado por nome da música.');
  }

  /* -------------------------------------------------------- música: editar */

  async function editSong(key) {
    const s = repertoire.get(key);
    if (!s) return;
    const title = h('input', { type: 'text', id: 'song-title', value: s.title, autocomplete: 'off', maxlength: LIMITS.songTitle });
    const artist = h('input', { type: 'text', id: 'song-artist', value: s.artist || '', autocomplete: 'off', maxlength: LIMITS.artist });
    const tom = h('select', { id: 'song-tom' }, h('option', { value: '', text: 'Sem tom' }), TONS.map((t) => h('option', { value: t, text: t })));
    tom.value = s.tom || '';
    const duration = h('input', { type: 'text', id: 'song-duration', value: formatSongTime(s.duration), autocomplete: 'off', inputmode: 'numeric', placeholder: '3:45' });
    const notes = h('textarea', { id: 'song-notes', rows: 2, maxlength: LIMITS.notes, placeholder: 'Ex.: começa só voz e violão; capotraste na 2ª casa' });
    notes.value = s.notes || '';
    const lyrics = h('textarea', { id: 'song-lyrics', rows: 10, spellcheck: 'false', class: 'lyrics-field' });
    lyrics.value = s.syncedLyrics ?? s.plainLyrics ?? '';
    const chooser = listChooser(repertoire.listsOf(key), 'song-pick');
    const r = await openForm({
      title: 'Editar música',
      intro: 'O que você mudar aqui vale para todos os repertórios onde ela está.',
      wide: true,
      fields: h(
        'div',
        { class: 'form-grid song-form' },
        field('Nome da música', title),
        field('Artista', artist),
        h('div', { class: 'field-row' }, field('Tom', tom), field('Duração', duration, 'minutos:segundos')),
        h('div', { class: 'field' }, h('label', { htmlFor: 'song-notes' }, 'Observações ', h('span', { class: 'optional', text: '(opcional)' })), notes),
        field('Letra', lyrics, s.syncedLyrics ? 'Os tempos como [01:23.45] fazem a letra andar sozinha. Sem eles, ela rola na velocidade que você escolher.' : 'Sem tempos, a letra rola na velocidade que você escolher.'),
        chooser.el,
      ),
      onSubmit: ({ fail }) => {
        const secs = parseSongTime(duration.value);
        if (secs === undefined) return fail(ERRORS.duracao, duration);
        const res = repertoire.updateSong(key, { title: title.value, artist: artist.value, tom: tom.value, duration: secs, notes: notes.value, lyrics: lyrics.value });
        if (!res.ok) return fail(ERRORS[res.error] || ERRORS.armazenamento, { 'sem-titulo': title, tom, duracao: duration, 'sem-letra': lyrics }[res.error]);
        repertoire.setMemberships(key, chooser.value());
        return { ok: true };
      },
    });
    if (r) {
      ui.flash.add(key);
      const n = repertoire.listsOf(key).length;
      toast(n ? `Música atualizada no Geral e em ${plural(n, 'outro repertório', 'outros repertórios')}.` : 'Música atualizada.');
    }
  }

  async function chooseListsFor(key) {
    const s = repertoire.get(key);
    if (!s) return;
    const before = repertoire.listsOf(key);
    const ids = await pickLists({ title: 'Repertórios desta música', songTitle: s.title, selected: before });
    if (!ids) return;
    if (!repertoire.setMemberships(key, ids)) {
      toast(ERRORS.armazenamento, 4000);
      return;
    }
    const added = ids.filter((id) => !before.includes(id)).length;
    const removed = before.filter((id) => !ids.includes(id)).length;
    toast(added || removed ? `“${s.title}” agora está em ${plural(ids.length + 1, 'repertório', 'repertórios')}.` : 'Nada mudou.');
  }

  /** Tira a música do repertório (no Geral: apaga do aparelho, com confirmação). */
  async function removeSong(listId, key, row) {
    const s = repertoire.get(key);
    if (!s) return;
    if (listId === GERAL_ID) {
      const n = repertoire.listsOf(key).length;
      const ok = await confirmAction({
        title: `Apagar “${s.title}” deste aparelho?`,
        message: n ? `Ela também sai de ${plural(n, 'repertório', 'repertórios')} por estilo. A sincronia e as observações dela se perdem.` : 'A sincronia e as observações dela se perdem.',
        confirm: 'Apagar',
        danger: true,
      });
      if (!ok) return;
    }
    await leaveAnimation(row);
    const ok = repertoire.removeFromList(listId, key);
    if (ok) toast(listId === GERAL_ID ? `“${s.title}” foi apagada do aparelho.` : `“${s.title}” saiu de ${repertoire.getList(listId).name}.`);
    else toast(ERRORS.armazenamento, 4000);
  }

  function leaveAnimation(row) {
    if (!row || reducedMotion()) return Promise.resolve();
    row.classList.add('is-leaving');
    return new Promise((r) => setTimeout(r, 220));
  }

  function songSheet(listId, s, row) {
    const list = repertoire.getList(listId);
    openSheet({
      title: s.title,
      subtitle: s.artist,
      actions: [
        { icon: 'play', label: 'Abrir no palco', run: () => openSong(s.key, listId) },
        played.has(s.key)
          ? { icon: 'refresh', label: 'Desmarcar “tocada”', run: () => played.unmark(s.key) && toast(`“${s.title}” não está mais marcada como tocada.`) }
          : { icon: 'check', label: 'Marcar como tocada', run: () => played.mark(s.key) && toast(`“${s.title}” marcada como tocada.`) },
        { icon: 'edit', label: 'Editar música', run: () => editSong(s.key) },
        { icon: 'list', label: 'Repertórios desta música', run: () => chooseListsFor(s.key) },
        list.fixed
          ? { icon: 'trash', label: 'Apagar do aparelho', danger: true, run: () => removeSong(listId, s.key, row) }
          : { icon: 'close', label: `Tirar de ${list.name}`, danger: true, run: () => removeSong(listId, s.key, row) },
      ],
    });
  }

  /* ------------------------------------------- adicionar músicas a um repertório */

  function addSongsDialog(listId) {
    const list = repertoire.getList(listId);
    if (!list) return;
    const all = repertoire.list();
    const search = h('input', { type: 'search', id: 'add-search', placeholder: 'Buscar nas músicas salvas', autocomplete: 'off', enterkeyhint: 'search' });
    const counter = h('p', { class: 'add-count', 'aria-live': 'polite' });
    const items = h('ul', { class: 'add-list' });
    const nothing = h('p', { class: 'hint add-nothing', hidden: true });

    const updateCount = () => {
      const n = repertoire.sizeOf(listId);
      counter.textContent = `${plural(n, 'música', 'músicas')} em ${list.name}`;
    };

    const rows = all.map((s) => {
      const b = h(
        'button',
        { type: 'button', class: 'add-item', 'aria-pressed': String(list.keys.includes(s.key)) },
        h('span', { class: 'add-text' }, h('span', { class: 'add-title', text: s.title }), s.artist ? h('span', { class: 'add-sub', text: s.artist }) : null),
        h('span', { class: 'add-mark', 'aria-hidden': 'true' }, icon('plus', 'add-plus'), icon('check', 'add-check')),
      );
      b.addEventListener('click', () => {
        const inside = b.getAttribute('aria-pressed') === 'true';
        const ok = inside ? repertoire.removeFromList(listId, s.key) : repertoire.addToList(listId, s.key);
        if (!ok) {
          toast(ERRORS.armazenamento, 4000);
          return;
        }
        b.setAttribute('aria-pressed', String(!inside));
        b.classList.remove('is-popped');
        void b.offsetWidth;
        b.classList.add('is-popped');
        if (!inside) ui.flash.add(s.key);
        announce(inside ? `“${s.title}” saiu de ${list.name}.` : `“${s.title}” entrou em ${list.name}.`);
        updateCount();
      });
      const li = h('li', { dataset: { text: fold(`${s.title} ${s.artist}`) } }, b);
      return li;
    });
    fill(items, rows);
    search.addEventListener('input', () => {
      const q = fold(search.value.trim());
      let shown = 0;
      for (const li of rows) {
        li.hidden = Boolean(q) && !li.dataset.text.includes(q);
        if (!li.hidden) shown++;
      }
      nothing.hidden = shown > 0;
      nothing.textContent = `Nenhuma música salva com “${search.value.trim()}”. ${NEW.notFound}`;
    });
    updateCount();

    const body = all.length
      ? [h('div', { class: 'field' }, h('label', { htmlFor: 'add-search', class: 'sr-only', text: 'Buscar nas músicas salvas' }), search), counter, items, nothing]
      : [h('p', { class: 'hint', text: NEW.noSongs })];

    dialog.classList.add('dialog-wide');
    fill(
      dialog.querySelector('.rep-dialog-body'),
      h(
        'div',
        { class: 'dialog-body rep-form add-songs' },
        h('h2', { id: 'rep-dialog-title', text: `Adicionar a ${list.name}` }),
        h('p', { class: 'hint rep-form-intro', text: 'Toque numa música para colocar ou tirar. Ela não é copiada: é a mesma do Repertório Geral.' }),
        body,
        h(
          'div',
          { class: 'dialog-actions' },
          btn({ icon: NEW.icon, label: NEW.label, className: 'btn btn-secondary', onclick: () => (dialog.close(), startPending(listId)) }),
          btn({ label: 'Concluir', className: 'btn btn-primary', onclick: () => dialog.close() }),
        ),
      ),
    );
    dialog.showModal();
    (all.length ? search : dialog.querySelector('.btn-primary')).focus();
  }

  /* ------------------------------------------- "salvar também em Modão" (pendente) */

  function startPending(listId) {
    ui.pending = listId === GERAL_ID ? null : listId;
    showPending();
    goSearch(listId);
  }
  function clearPending() {
    ui.pending = null;
    showPending();
  }
  function showPending() {
    if (!pendingEl) return;
    const list = ui.pending && repertoire.getList(ui.pending);
    pendingEl.hidden = !list;
    if (!list) return;
    fill(
      pendingEl,
      icon(list.icon, 'pending-icon'),
      h('span', { class: 'pending-text' }, 'As músicas que você salvar agora entram também em ', h('strong', { text: list.name }), '.'),
      h('a', { href: `#/repertorios/${list.id}`, class: 'btn btn-quiet btn-sm', text: `Voltar para ${list.name}` }),
      btn({ icon: 'close', label: 'Parar de adicionar', hideLabel: true, className: 'icon-btn', onclick: clearPending }),
    );
  }

  /* ------------------------------------------------------------- cartões */

  function sleeve(list, { compact = false, index = 0, count = 0 } = {}) {
    const songs = repertoire.songsOf(list.id);
    const st = stats(songs);
    const li = h('li', { class: `sleeve${list.fixed ? ' sleeve--geral' : ''}${ui.flash.has(list.id) ? ' is-new' : ''}`, dataset: { id: list.id } });
    const link = h(
      'a',
      { class: 'sleeve-link', href: `#/repertorios/${list.id}`, onclick: () => markMorph(li) },
      record(list.icon),
      h(
        'span',
        { class: 'sleeve-body' },
        h('span', { class: 'sleeve-name', text: list.name }),
        list.fixed && !compact ? h('span', { class: 'sleeve-desc', text: list.description || 'Todas as músicas salvas, na ordem do show.' }) : null,
        h('span', { class: 'sleeve-stats' }, h('span', { class: 'sleeve-count', text: st.count }), st.time ? h('span', { class: 'sleeve-time', text: st.time }) : null),
      ),
    );
    li.append(link);
    if (compact) return li;

    if (ui.organizing && !list.fixed) {
      const up = btn({ icon: 'up', label: `Subir ${list.name}`, hideLabel: true, className: 'ctrl sleeve-move', disabled: index === 0, dataset: { role: 'up' } });
      const down = btn({ icon: 'down', label: `Descer ${list.name}`, hideLabel: true, className: 'ctrl sleeve-move', disabled: index === count - 1, dataset: { role: 'down' } });
      up.addEventListener('click', () => moveList(list.id, -1, 'up'));
      down.addEventListener('click', () => moveList(list.id, 1, 'down'));
      li.append(h('div', { class: 'sleeve-tools' }, up, down));
    } else if (!ui.organizing) {
      li.append(btn({ icon: 'more', label: `Opções de ${list.name}`, hideLabel: true, className: 'ctrl sleeve-more', onclick: () => listSheet(list) }));
    }
    return li;
  }

  function moveList(id, dir, role) {
    if (!repertoire.moveList(id, dir)) return;
    const card = content.querySelector(`.sleeve[data-id="${id}"]`);
    (card?.querySelector(`[data-role="${role}"]:not([disabled])`) || card?.querySelector('.sleeve-link'))?.focus();
    const pos = repertoire.lists().findIndex((l) => l.id === id) + 1;
    announce(`${repertoire.getList(id).name}: posição ${pos} de ${repertoire.lists().length}.`);
  }

  /** Cartões da tela inicial (rolam de lado). */
  function renderRail() {
    if (!rail) return;
    fill(rail, repertoire.allLists().map((l) => sleeve(l, { compact: true })));
    const n = repertoire.lists().length + 1;
    $('#rep-ver-todos .btn-label') && ($('#rep-ver-todos .btn-label').textContent = `Ver todos (${n})`);
  }

  /* ---------------------------------------------------------- biblioteca */

  /** Botão Organizar/Concluir (no celular fica só o ícone; o nome continua para leitor de tela). */
  function organizeButton(onToggle) {
    const b = h(
      'button',
      { type: 'button', class: 'btn btn-quiet btn-sm rep-organize', 'aria-pressed': String(ui.organizing), 'aria-label': ui.organizing ? 'Concluir' : 'Organizar', onclick: onToggle },
      icon(ui.organizing ? 'check' : 'grip'),
      h('span', { class: 'btn-label wide-label', text: ui.organizing ? 'Concluir' : 'Organizar' }),
    );
    return b;
  }

  /** "Limpar tocadas": tira as marcas para o próximo show (elas também somem sozinhas no outro dia). */
  function clearPlayedButton() {
    return h(
      'button',
      {
        type: 'button',
        class: 'btn btn-quiet btn-sm rep-clear-played',
        onclick: () => {
          const n = played.size;
          if (!played.clear()) return;
          toast(`${n === 1 ? 'Marca limpa' : `${n} marcas limpas`}. Pronto para o próximo show!`);
          content.querySelector('#rep-search')?.focus();
        },
      },
      icon('refresh'),
      h('span', { class: 'btn-label', text: 'Limpar tocadas' }),
    );
  }

  /** "+ Novo repertório" (no celular aparece só "Novo"; o nome completo continua para leitor de tela). */
  function newButton() {
    const b = h('button', { type: 'button', class: 'btn btn-primary btn-sm rep-new', 'aria-label': 'Novo repertório', onclick: () => editList() }, icon('plus'), h('span', { class: 'btn-label' }, 'Novo', h('span', { class: 'wide-label', text: ' repertório' })));
    return b;
  }

  function renderLibrary() {
    const lists = repertoire.lists();
    const all = repertoire.allLists();
    const total = repertoire.size;

    const organize = organizeButton(() => {
      ui.organizing = !ui.organizing;
      render(ui.hash, { focus: false, refresh: true });
      content.querySelector('.rep-organize')?.focus();
      announce(ui.organizing ? 'Organizando: use subir e descer para mudar a ordem dos repertórios.' : 'Ordem salva.');
    });
    organize.hidden = lists.length < 2;

    const search = h('input', { type: 'search', id: 'rep-search', placeholder: 'Buscar música ou repertório', autocomplete: 'off', enterkeyhint: 'search', value: ui.query });
    const cards = h('ul', { class: `sleeves${ui.organizing ? ' is-organizing' : ''}`, 'aria-label': 'Repertórios' }, all.map((l, i) => sleeve(l, { index: i - 1, count: lists.length })));
    const found = h('section', { class: 'rep-found', 'aria-labelledby': 'rep-found-title', hidden: true });
    const none = h('p', { class: 'rep-none', hidden: true });

    const applyFilter = () => {
      const q = fold(search.value.trim());
      ui.query = search.value;
      let visible = 0;
      for (const card of cards.children) {
        const l = repertoire.getList(card.dataset.id);
        card.hidden = Boolean(q) && !fold(`${l.name} ${l.description}`).includes(q);
        if (!card.hidden) visible++;
      }
      const songs = q ? repertoire.list().filter((s) => fold(`${s.title} ${s.artist}`).includes(q)) : [];
      found.hidden = songs.length === 0;
      fill(
        found,
        h('h2', { id: 'rep-found-title', class: 'rep-found-title', text: plural(songs.length, 'música encontrada', 'músicas encontradas') }),
        h(
          'ul',
          { class: 'found-list' },
          songs.slice(0, 30).map((s) => {
            const where = repertoire.listsOf(s.key).map((id) => repertoire.getList(id).name);
            return h(
              'li',
              {},
              h(
                'button',
                { type: 'button', class: 'found-item', onclick: () => openSong(s.key, GERAL_ID) },
                h('span', { class: 'found-title', text: s.title }),
                h('span', { class: 'found-sub', text: [s.artist, where.length ? `em ${where.join(', ')}` : 'só no Geral'].filter(Boolean).join(' — ') }),
              ),
            );
          }),
        ),
      );
      none.hidden = !q || visible > 0 || songs.length > 0;
      none.textContent = `Nada encontrado com “${search.value.trim()}”.`;
    };
    search.addEventListener('input', applyFilter);

    fill(
      content,
      h(
        'header',
        { class: 'rep-bar' },
        h('a', { href: '#/', class: 'btn btn-quiet btn-sm rep-back' }, icon('prev'), h('span', { class: 'btn-label', text: 'Início' })),
        h('div', { class: 'rep-bar-actions' }, organize, newButton()),
      ),
      h(
        'div',
        { class: 'rep-hero' },
        h('h1', { id: 'rep-title', class: 'rep-title', text: 'Repertórios' }),
        h(
          'p',
          { class: 'rep-lede' },
          total
            ? `${plural(total, 'música salva', 'músicas salvas')} neste aparelho, em ${plural(all.length, 'repertório', 'repertórios')}. Uma música pode estar em vários.`
            : 'Salve músicas e organize por estilo. Uma música pode estar em vários repertórios.',
        ),
      ),
      h('div', { class: 'rep-search' }, icon('search', 'rep-search-icon'), h('label', { htmlFor: 'rep-search', class: 'sr-only', text: 'Buscar música ou repertório' }), search),
      ui.organizing ? h('p', { class: 'rep-organize-hint', role: 'note', text: 'O Repertório Geral fica sempre primeiro. Use as setas para mudar a ordem dos outros.' }) : null,
      cards,
      none,
      found,
    );
    if (ui.query) applyFilter();
    ui.flash.clear();
  }

  /* ---------------------------------------------------- página de um repertório */

  function songRow(listId, s, i, n) {
    const tom = s.tom ? h('span', { class: 'song-tom', text: `Tom ${s.tom}` }) : null;
    const time = formatSongTime(s.duration);
    const done = played.has(s.key);
    const li = h('li', { class: `song${ui.flash.has(s.key) ? ' is-new' : ''}${done ? ' is-played' : ''}`, dataset: { key: s.key, text: fold(`${s.title} ${s.artist}`) } });
    const open = h(
      'button',
      { type: 'button', class: 'song-open', dataset: { role: 'open' }, onclick: () => openSong(s.key, listId) },
      h('span', { class: 'song-num', 'aria-hidden': 'true', text: String(i + 1) }),
      h(
        'span',
        { class: 'song-text' },
        h('span', { class: 'song-title', text: s.title }),
        h(
          'span',
          { class: 'song-meta' },
          done ? h('span', { class: 'song-played' }, icon('check'), 'Tocada') : null,
          s.artist ? h('span', { class: 'song-artist', text: s.artist }) : null,
          tom,
          time ? h('span', { class: 'song-time', text: time }) : null,
          s.source === 'colada' || s.source === 'exemplo' ? h('span', { class: 'song-kind', text: s.source }) : !s.syncedLyrics ? h('span', { class: 'song-kind', text: 'só texto' }) : null,
          s.offset ? h('span', { class: 'song-kind', text: `sincronia ${formatOffset(s.offset)}` }) : null,
          s.rate && s.rate !== 1 ? h('span', { class: 'song-kind', text: `velocidade ${formatRate(s.rate)}` }) : null,
          s.mode === 'scroll' && s.syncedLyrics ? h('span', { class: 'song-kind', text: 'rolagem livre' }) : null,
        ),
        s.notes ? h('span', { class: 'song-notes', text: s.notes }) : null,
      ),
      icon('next', 'song-chevron'),
    );
    li.append(open);

    if (ui.organizing) {
      const filtered = Boolean(ui.query.trim());
      const up = btn({ icon: 'up', label: `Subir “${s.title}”`, hideLabel: true, className: 'ctrl', disabled: i === 0 || filtered, dataset: { role: 'up' } });
      const down = btn({ icon: 'down', label: `Descer “${s.title}”`, hideLabel: true, className: 'ctrl', disabled: i === n - 1 || filtered, dataset: { role: 'down' } });
      up.addEventListener('click', () => moveSong(listId, s.key, -1, 'up'));
      down.addEventListener('click', () => moveSong(listId, s.key, 1, 'down'));
      const geral = listId === GERAL_ID;
      const remove = btn({
        icon: geral ? 'trash' : 'close',
        label: geral ? 'Apagar' : 'Tirar',
        className: 'btn btn-quiet btn-sm song-remove',
        'aria-label': geral ? `Apagar “${s.title}” do aparelho` : `Tirar “${s.title}” deste repertório`,
        dataset: { role: 'remove' },
        onclick: () => removeSong(listId, s.key, li),
      });
      li.append(h('div', { class: 'song-tools' }, up, down, remove));
    } else {
      li.append(btn({ icon: 'more', label: `Opções de “${s.title}”`, hideLabel: true, className: 'ctrl song-more', dataset: { role: 'more' }, onclick: () => songSheet(listId, s, li) }));
    }
    return li;
  }

  function moveSong(listId, key, dir, role) {
    if (!repertoire.moveInList(listId, key, dir)) return;
    const row = content.querySelector(`.song[data-key="${CSS.escape(key)}"]`);
    (row?.querySelector(`[data-role="${role}"]:not([disabled])`) || row?.querySelector('[data-role="open"]'))?.focus();
    announce(`Posição ${repertoire.positionIn(listId, key)} de ${repertoire.sizeOf(listId)}.`);
  }

  function renderList(id) {
    const list = repertoire.getList(id);
    if (!list) {
      fill(
        content,
        h('header', { class: 'rep-bar' }, h('a', { href: '#/repertorios', class: 'btn btn-quiet btn-sm rep-back' }, icon('prev'), h('span', { class: 'btn-label', text: 'Repertórios' }))),
        h(
          'div',
          { class: 'rep-empty' },
          record('disco', 'record--ghost'),
          h('h1', { id: 'rep-title', class: 'rep-empty-title', text: 'Este repertório não existe mais' }),
          h('p', { text: 'Ele pode ter sido excluído. As músicas dele continuam no Repertório Geral.' }),
          h('a', { href: '#/repertorios', class: 'btn btn-primary', text: 'Ver os repertórios' }),
        ),
      );
      return;
    }
    const songs = repertoire.songsOf(id);
    const st = stats(songs);
    const geral = list.fixed;
    const playedCount = played.countIn(songs.map((s) => s.key));

    const start = btn({ icon: 'play', label: 'Começar o show', className: 'btn btn-primary rep-start', hidden: songs.length === 0, onclick: () => openSong(songs[0].key, id) });
    const add = btn({
      icon: geral ? NEW.icon : 'plus',
      label: geral ? NEW.geral : 'Adicionar músicas',
      className: 'btn btn-secondary rep-add',
      onclick: () => (geral ? startPending(GERAL_ID) : addSongsDialog(id)),
    });

    const search = h('input', { type: 'search', id: 'rep-search', placeholder: `Buscar em ${list.name}`, autocomplete: 'off', enterkeyhint: 'search', value: ui.query });
    const organize = organizeButton(() => {
      ui.organizing = !ui.organizing;
      render(ui.hash, { focus: false, refresh: true });
      content.querySelector('.rep-organize')?.focus();
      announce(ui.organizing ? 'Organizando: use subir, descer e tirar.' : 'Organização concluída.');
    });

    const items = h('ol', { class: `rep-songs${ui.organizing ? ' is-organizing' : ''}`, 'aria-label': `Músicas de ${list.name}` }, songs.map((s, i) => songRow(id, s, i, songs.length)));
    const none = h('p', { class: 'rep-none', hidden: true });
    const applyFilter = () => {
      const q = fold(search.value.trim());
      ui.query = search.value;
      let shown = 0;
      const rows = [...items.children];
      rows.forEach((li, i) => {
        li.hidden = Boolean(q) && !li.dataset.text.includes(q);
        if (!li.hidden) shown++;
        // Com busca, subir/descer ficam desligados (a ordem mostrada não é a ordem toda).
        const up = li.querySelector('[data-role="up"]');
        const down = li.querySelector('[data-role="down"]');
        if (up) up.disabled = Boolean(q) || i === 0;
        if (down) down.disabled = Boolean(q) || i === rows.length - 1;
      });
      none.hidden = !q || shown > 0;
      none.textContent = `Nenhuma música com “${search.value.trim()}” em ${list.name}.`;
    };
    search.addEventListener('input', applyFilter);

    const empty = geral
      ? h(
          'div',
          { class: 'rep-empty' },
          record('disco', 'record--ghost'),
          h('h2', { class: 'rep-empty-title', text: 'Nenhuma música salva ainda' }),
          h('p', { text: NEW.geralEmpty }),
          btn({ icon: NEW.icon, label: NEW.geral, className: 'btn btn-primary', onclick: () => startPending(GERAL_ID) }),
        )
      : h(
          'div',
          { class: 'rep-empty' },
          record(list.icon, 'record--ghost'),
          h('h2', { class: 'rep-empty-title', text: `${list.name} ainda está vazio` }),
          h('p', { text: repertoire.size ? NEW.listEmpty : NEW.listEmptyNone }),
          btn({ icon: 'plus', label: 'Adicionar músicas', className: 'btn btn-primary', onclick: () => (repertoire.size ? addSongsDialog(id) : startPending(id)) }),
        );

    fill(
      content,
      h(
        'header',
        { class: 'rep-bar' },
        h('a', { href: '#/repertorios', class: 'btn btn-quiet btn-sm rep-back', onclick: () => (ui.lastListId = id) }, icon('prev'), h('span', { class: 'btn-label', text: 'Repertórios' })),
        btn({ icon: 'more', label: `Opções de ${list.name}`, hideLabel: true, className: 'ctrl rep-page-more', onclick: () => listSheet(list, { onPage: true }) }),
      ),
      h(
        'div',
        { class: 'rep-cover' },
        record(list.icon, 'record--cover'),
        h(
          'div',
          { class: 'rep-cover-text' },
          h('h1', { id: 'rep-title', class: 'rep-title rep-cover-title', text: list.name }),
          list.description ? h('p', { class: 'rep-desc', text: list.description }) : geral ? h('p', { class: 'rep-desc', text: 'Todas as músicas salvas neste aparelho, na ordem do show.' }) : null,
          h(
            'ul',
            { class: 'rep-stats', 'aria-label': 'Resumo' },
            h('li', {}, icon('note'), h('span', { class: 'rep-stat-count', text: st.count })),
            st.time ? h('li', {}, icon('timer'), h('span', { text: st.time }), h('span', { class: 'sr-only', text: ' de show' })) : null,
            playedCount ? h('li', { class: 'rep-stat-played' }, icon('check'), h('span', { text: `Tocadas: ${playedCount} de ${songs.length}` })) : null,
          ),
          h('div', { class: 'rep-actions' }, start, add),
        ),
      ),
      songs.length
        ? h(
            'div',
            { class: 'rep-tools' },
            h('div', { class: 'rep-search' }, icon('search', 'rep-search-icon'), h('label', { htmlFor: 'rep-search', class: 'sr-only', text: `Buscar em ${list.name}` }), search),
            playedCount ? clearPlayedButton() : null,
            organize,
          )
        : null,
      ui.organizing && songs.length ? h('p', { class: 'rep-organize-hint', role: 'note', text: geral ? 'Mudar a ordem aqui muda a ordem do show do Geral. Apagar tira a música do aparelho.' : 'Mudar a ordem aqui não mexe nos outros repertórios. Tirar não apaga a música.' }) : null,
      songs.length ? items : empty,
      none,
    );
    if (ui.query) applyFilter();
    if (!dialog.open) ui.flash.clear();
  }

  /* ------------------------------------------------------------- desenhar */

  /**
   * Desenha a tela do endereço atual.
   * @param {string} hash
   * @param {{focus?:boolean, focusKey?:string|null, animate?:boolean, before?:()=>void}} [opts]
   */
  function render(hash, { focus = true, focusKey = null, animate = false, before = null, refresh = false } = {}) {
    const m = REP_RE.exec(hash);
    if (!m) return Promise.resolve();
    const id = m[1] || null;
    const same = refresh && ui.hash === hash;
    if (!refresh) {
      // Chegou numa tela: termina o "salvar também em…" e, se mudou de tela, limpa a busca e o modo organizar.
      clearPending();
      if (ui.hash !== hash) {
        ui.query = '';
        ui.organizing = false;
      }
    }

    // Foco/rolagem que precisam continuar depois de redesenhar a mesma tela.
    const active = document.activeElement;
    const keep = same && content.contains(active) ? { key: active.closest('.song')?.dataset.key, list: active.closest('.sleeve')?.dataset.id, role: active.dataset?.role, search: active.id === 'rep-search', organize: active.classList.contains('rep-organize') } : null;

    const draw = () => {
      before?.();
      ui.hash = hash;
      if (id) renderList(id);
      else renderLibrary();
      document.title = `${id ? repertoire.getList(id)?.name || 'Repertório' : 'Repertórios'} · Letra Palco`;
      // Voltando de um repertório para a biblioteca: o disco volta para o cartão dele.
      if (!id && animate && ui.lastListId) markMorph(content.querySelector(`.sleeve[data-id="${ui.lastListId}"]`));
      if (id) ui.lastListId = id;
    };

    const done = animate && !refresh ? transition(draw) : (draw(), Promise.resolve());
    return done.then(() => {
      if (keep) {
        const target = keep.search
          ? content.querySelector('#rep-search')
          : keep.organize
            ? content.querySelector('.rep-organize')
            : keep.key
              ? content.querySelector(`.song[data-key="${CSS.escape(keep.key)}"] [data-role="${keep.role || 'open'}"]:not([disabled])`) || content.querySelector(`.song[data-key="${CSS.escape(keep.key)}"] [data-role="open"]`)
              : keep.list
                ? content.querySelector(`.sleeve[data-id="${keep.list}"] [data-role="${keep.role}"]:not([disabled])`) || content.querySelector(`.sleeve[data-id="${keep.list}"] .sleeve-link`)
                : null;
        target?.focus({ preventScroll: true });
        return;
      }
      if (focusKey) {
        const row = content.querySelector(`.song[data-key="${CSS.escape(focusKey)}"] [data-role="open"]`);
        if (row) {
          row.focus({ preventScroll: true });
          row.scrollIntoView?.({ block: 'center' });
          return;
        }
      }
      if (focus) {
        window.scrollTo({ top: 0 });
        const heading = content.querySelector('#rep-title');
        if (heading) {
          heading.tabIndex = -1;
          heading.focus({ preventScroll: true });
        }
      }
    });
  }

  /** Algo mudou nos dados: redesenha o que estiver na tela. */
  repertoire.subscribe(() => {
    renderRail();
    showPending();
    if (!view.hidden && ui.hash) render(ui.hash, { focus: false, refresh: true });
  });
  // Marcou ou limpou "tocada": redesenha a página aberta.
  played.subscribe(() => {
    if (!view.hidden && ui.hash) render(ui.hash, { focus: false, refresh: true });
  });
  // Fechou uma janela: redesenha para mostrar o brilho das músicas que acabaram de entrar.
  dialog.addEventListener('close', () => {
    if (!view.hidden && ui.hash && ui.flash.size) render(ui.hash, { focus: false, refresh: true });
  });
  renderRail();

  return {
    render,
    renderRail,
    transition,
    markMorph,
    pickLists,
    editSong,
    chooseListsFor,
    clearPending,
    get pending() {
      return ui.pending;
    },
    get lastListId() {
      return ui.lastListId;
    },
    /** Endereço da tela de repertórios que está desenhada agora. */
    get currentHash() {
      return ui.hash;
    },
    /** Id do repertório aberto agora (null na biblioteca). */
    get currentListId() {
      return REP_RE.exec(ui.hash)?.[1] || null;
    },
    /** Saindo da área de repertórios para a tela inicial: o disco volta para o cartão da tela inicial. */
    markRailCard(id) {
      markMorph(rail?.querySelector(`.sleeve[data-id="${id}"]`));
    },
  };
}
