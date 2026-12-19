/**
 * app.js — Liga tudo: busca, colar letra, repertório (sem internet), modo palco,
 * ajustes, atalhos, tela cheia e tela sempre acesa (Screen Wake Lock API).
 */
import { createLrclibClient } from './api.js';
import { parseLRC, parsePlain, syncedToPlain, looksLikeLRC } from './lrc.js';
import { createSearch, errorMessage } from './search.js';
import { createStage } from './stage.js';
import { LIMITS, SYNC_STEPS, loadSettings, saveSettings, applySettings, clamp, snap, effectiveReduceMotion } from './settings.js';
import { $, $$, toast, announce, isEditable, decimal } from './ui.js';
import { createRepertoire, keyForLrclib, newPastedKey, GERAL_ID, STORAGE_KEY as REPERTOIRE_KEY } from './repertoire.js';
import { createRepertoriosUI, isRepHash } from './repertorios-ui.js';
import { formatOffset, formatStep } from './lrc.js';
import { setupInstall } from './install.js';
import { ARTIST, EDITION, HOME_TITLE } from './config.js';
import { icon } from './icons.js';
import { createStore, createBrowserAdapter } from './store.js';
import { createEstrada } from './estrada.js';
import { formatMoney } from './financeiro.js';
import { createCloud } from './nuvem.js';
import { setupCloudUI } from './nuvem-ui.js';
import { nextGreeting, fillGreeting, SAUDACOES_SEM_NOME, STORAGE_KEY as GREETING_KEY } from './saudacoes.js';
import { createPlayed, STORAGE_KEY as PLAYED_KEY } from './tocadas.js';
import { createLicense } from './licenca.js';
import { setupLicenseUI } from './licenca-ui.js';
import { seedExamples } from './exemplos.js';
import { RATES, formatRate, normalizeRate } from './velocidade.js';

/* ------------------------------- estado geral ------------------------------ */

const settings = loadSettings();
applySettings(settings);

const views = {
  search: $('#search-view'),
  stage: $('#stage-view'),
  area: $('#area-view'),
  rep: $('#rep-view'),
};

// Ícones do HTML novo: <span data-icon="nome"> vira o desenho.
for (const span of $$('[data-icon]')) span.replaceWith(icon(span.dataset.icon, span.className));

let currentSong = null;
let openController = null;

/** Músicas salvas neste aparelho (funcionam sem internet). */
const repertoire = createRepertoire();
/** Músicas já tocadas no show de hoje (marcadas ao apertar Iniciar). */
const played = createPlayed();
// Edição padrão: na primeira vez, o repertório vem com músicas de exemplo.
if (EDITION.demo) seedExamples(repertoire);

const api = createLrclibClient({
  onWait: (ms) => search.setStatus(`O LRCLIB está ocupado. Tentando de novo em ${Math.ceil(ms / 1000)} s…`, 'loading'),
});

/* ---------------------------------- busca --------------------------------- */

/** Edição sem busca de letras (o cantor cola a letra): a "busca" vira só o botão Nova música. */
const noSearch = {
  setStatus() {},
  refreshSaved() {},
  focus: () => $('#open-paste')?.focus(),
  query: '',
};

const search = !EDITION.lyricsSearch ? noSearch : createSearch({
  api,
  el: {
    form: $('#search-form'),
    input: $('#search-input'),
    clear: $('#search-clear'),
    status: $('#search-status'),
    retry: $('#search-retry'),
    results: $('#results'),
    manualEntry: $('.manual-entry'),
  },
  onPick: openTrack,
  onSave: saveTrack,
  isSaved: (track) => repertoire.has(keyForLrclib(track.id)),
});

/** Lê as letras cruas (LRC e/ou texto) e devolve o que o modo palco precisa. */
function parseLyrics(syncedLyrics, plainLyrics) {
  const parsed = syncedLyrics ? parseLRC(syncedLyrics) : null;
  const synced = parsed?.synced ? parsed.lines : null;
  const plain = plainLyrics ? parsePlain(plainLyrics) : synced ? syncedToPlain(synced) : [];
  return { synced, plain, meta: parsed?.meta ?? {} };
}

/** Monta a "música" usada pelo modo palco a partir de um registro do LRCLIB. */
function songFromTrack(track) {
  if (track.instrumental) return null;
  const { synced, plain } = parseLyrics(track.syncedLyrics, track.plainLyrics);
  if (!synced && plain.length === 0) return null;
  const key = keyForLrclib(track.id);
  const saved = repertoire.get(key); // se já está no repertório, usa a sincronia e o modo dela
  return {
    key,
    source: 'lrclib',
    id: track.id,
    title: track.title.replace(/\s{2,}/g, ' '),
    artist: track.artist,
    duration: track.duration,
    synced,
    plain,
    raw: { syncedLyrics: track.syncedLyrics ?? null, plainLyrics: track.plainLyrics ?? null },
    offset: saved?.offset ?? 0,
    mode: saved?.mode ?? null,
    rate: normalizeRate(saved?.rate),
    tom: saved?.tom || '',
    credit: 'Letras: LRCLIB',
  };
}

/** Monta a "música" a partir do que está salvo no repertório (não usa a internet). */
function songFromEntry(entry) {
  const { synced, plain } = parseLyrics(entry.syncedLyrics, entry.plainLyrics);
  if (!synced && plain.length === 0) return null;
  return {
    key: entry.key,
    source: entry.source,
    id: entry.lrclibId,
    title: entry.title,
    artist: entry.artist,
    duration: entry.duration,
    synced,
    plain,
    raw: { syncedLyrics: entry.syncedLyrics, plainLyrics: entry.plainLyrics },
    offset: entry.offset ?? 0,
    mode: entry.mode ?? null,
    rate: normalizeRate(entry.rate),
    tom: entry.tom || '',
    credit: entry.source === 'colada' ? 'Letra colada por você' : entry.source === 'exemplo' ? 'Letra de exemplo do Letra Palco' : entry.edited ? 'Letras: LRCLIB (editada por você)' : 'Letras: LRCLIB',
  };
}

const hashFor = (song) => (song.source === 'lrclib' && song.id ? `#/musica/${song.id}` : '#/colada');

/** Repertório em que a música aberta está "tocando": anterior/próxima andam dentro dele. */
let playList = GERAL_ID;
const playListFor = (key) => (playList !== GERAL_ID && repertoire.positionIn(playList, key) ? playList : GERAL_ID);

/** Abre uma música do repertório (list: em qual repertório ela foi aberta). */
function openEntry(key, { push = true, replace = false, list } = {}) {
  const entry = repertoire.get(key);
  const song = entry && songFromEntry(entry);
  if (!song) {
    toast('Não consegui abrir essa música do repertório.');
    return false;
  }
  if (list !== undefined) playList = list && repertoire.positionIn(list, key) ? list : GERAL_ID;
  if (replace) history.replaceState({ stage: true }, '', hashFor(song));
  showStage(song, { hash: hashFor(song), push: push && !replace });
  return true;
}

/** A cantora escolheu um resultado: busca a letra completa em /api/get/{id}. */
async function openTrack(track, button) {
  playList = GERAL_ID;
  // Sem internet, ou a letra salva foi editada por ela: abre a cópia do aparelho.
  const saved = repertoire.get(keyForLrclib(track.id));
  if (saved && (navigator.onLine === false || saved.edited)) {
    openEntry(saved.key, { list: GERAL_ID });
    return;
  }
  openController?.abort();
  openController = new AbortController();
  const { signal } = openController;
  button?.setAttribute('aria-busy', 'true');
  search.setStatus('Abrindo a letra…', 'loading');

  let full;
  try {
    full = await api.getLyrics(track.id, { signal });
  } catch (error) {
    if (error?.name === 'AbortError') return;
    // Se o /get falhar: usa a cópia do repertório ou a letra que já veio na busca.
    if (repertoire.has(keyForLrclib(track.id))) {
      search.setStatus('');
      openEntry(keyForLrclib(track.id));
      return;
    }
    if (track.syncedLyrics || track.plainLyrics) full = track;
    else {
      search.setStatus(errorMessage(error), 'error');
      return;
    }
  } finally {
    button?.removeAttribute('aria-busy');
  }

  const song = songFromTrack(full);
  if (!song) {
    search.setStatus(full.instrumental ? 'Essa versão é instrumental, sem letra. Escolha outra.' : 'Essa versão não tem letra. Escolha outra.', 'error');
    return;
  }
  search.setStatus('');
  showStage(song, { hash: `#/musica/${song.id}` });
}

/* ----------------------------- salvar no repertório ----------------------------- */

/** Registro do repertório a partir de uma música aberta (LRCLIB ou colada). */
function entryFromSong(song) {
  return {
    key: song.key,
    source: song.source,
    lrclibId: song.source === 'lrclib' ? song.id : null,
    title: song.title,
    artist: song.artist,
    duration: song.duration,
    syncedLyrics: song.raw?.syncedLyrics ?? null,
    plainLyrics: song.raw?.plainLyrics ?? null,
    offset: song.offset ?? 0,
    mode: song.mode ?? null,
    rate: normalizeRate(song.rate),
  };
}

let persistAsked = false;
/** Pede ao navegador para não apagar o repertório quando faltar espaço. */
function askPersistentStorage() {
  if (persistAsked || !navigator.storage?.persist) return;
  persistAsked = true;
  navigator.storage.persist().catch(() => {});
}

function addToRepertoire(entry, listIds = []) {
  const result = repertoire.add(entry);
  if (!result.ok) {
    toast('Não deu para salvar: o armazenamento deste aparelho está cheio ou bloqueado.', 4000);
    return false;
  }
  if (listIds.length) repertoire.setMemberships(entry.key, [...new Set([...repertoire.listsOf(entry.key), ...listIds])]);
  askPersistentStorage();
  const names = repertoire.listsOf(entry.key).map((id) => repertoire.getList(id).name);
  toast(
    result.added
      ? `“${entry.title}” salva ${names.length ? `em ${names.join(', ')} e no Geral` : 'no Repertório Geral'}. Abre mesmo sem internet.`
      : `“${entry.title}” já estava no repertório.`,
    3500,
  );
  return true;
}

/** Salvar música nova: pergunta em quais repertórios por estilo ela entra (o Geral é automático). */
async function saveWithLists(entry) {
  let ids = [];
  if (repertoire.lists().length) {
    ids = await repUI.pickLists({ title: 'Salvar música', songTitle: entry.title, submitLabel: 'Salvar' });
    if (ids === null) return false;
  }
  return addToRepertoire(entry, ids);
}

/** Botão "Salvar" de um resultado da busca: pega a letra completa (/api/get/{id}) e guarda. */
async function saveTrack(track, button) {
  const key = keyForLrclib(track.id);
  if (repertoire.has(key)) {
    repUI.chooseListsFor(key); // já salva: escolhe os repertórios dela
    return;
  }
  button.setAttribute('aria-busy', 'true');
  let full = track;
  try {
    full = await api.getLyrics(track.id);
  } catch {
    /* sem /get: a busca já trouxe a letra, usa ela */
  } finally {
    button.removeAttribute('aria-busy');
  }
  const song = songFromTrack(full);
  if (!song) {
    toast('Essa versão não tem letra para salvar.');
    return;
  }
  await saveWithLists(entryFromSong(song));
}

/* ------------------------------- colar a letra ------------------------------ */

const paste = {
  dialog: $('#paste-dialog'),
  form: $('#paste-form'),
  name: $('#paste-name'),
  text: $('#paste-text'),
  error: $('#paste-error'),
};

$('#open-paste').addEventListener('click', () => {
  paste.error.textContent = '';
  if (!paste.name.value) paste.name.value = search.query;
  paste.dialog.showModal();
  paste.text.focus();
});

$('#paste-cancel').addEventListener('click', () => paste.dialog.close());

paste.form.addEventListener('submit', (e) => {
  e.preventDefault();
  const text = paste.text.value;
  let synced = null;
  let meta = {};
  if (looksLikeLRC(text)) {
    const parsed = parseLRC(text);
    if (parsed.synced) synced = parsed.lines;
    meta = parsed.meta;
  }
  const plain = synced ? syncedToPlain(synced) : parsePlain(text);
  if (!synced && plain.length === 0) {
    paste.error.textContent = 'Cole a letra no campo acima antes de continuar.';
    paste.text.focus();
    return;
  }
  paste.dialog.close();
  showStage(
    {
      key: newPastedKey(),
      source: 'colada',
      id: null,
      title: paste.name.value.trim() || meta.ti || 'Letra colada',
      artist: meta.ar || '',
      duration: null,
      synced,
      plain,
      raw: synced ? { syncedLyrics: text, plainLyrics: null } : { syncedLyrics: null, plainLyrics: text },
      offset: 0,
      mode: null,
      rate: 1,
      credit: 'Letra colada por você',
    },
    { hash: '#/colada' },
  );
});

/* -------------------------------- modo palco ------------------------------- */

const stageEl = {
  viewport: $('#lyrics-viewport'),
  list: $('#lyrics'),
  clock: $('#clock'),
  syncOffset: $('#sync-offset'),
  nextIn: $('#next-in'),
  progressBar: $('#progress-bar'),
  playBtn: $('#btn-play'),
  scrollBtn: $('#btn-scroll'),
  speedValue: $('#speed-value'),
  transportSynced: $('#transport-synced'),
  transportScroll: $('#transport-scroll'),
  followBtn: $('#btn-follow'),
};

const stage = createStage(stageEl, {
  announce,
  reducedMotion: () => effectiveReduceMotion(settings),
  wordMode: () => settings.animation === 'word',
  onStart: () => {
    requestWakeLock();
    // Apertou Iniciar (ou Rolar) numa música salva: ela fica marcada como tocada.
    if (currentSong && repertoire.has(currentSong.key)) played.mark(currentSong.key);
  },
  getSpeed: () => settings.speed,
  setSpeed: (n) => {
    settings.speed = clamp(n, LIMITS.speed);
    saveSettings(settings);
  },
  // Música do repertório lembra o ajuste de sincronia e o modo de leitura.
  onOffsetChange: (offset) => {
    if (!currentSong) return;
    currentSong.offset = offset;
    if (repertoire.has(currentSong.key)) repertoire.update(currentSong.key, { offset });
  },
  onModeChange: (mode) => {
    if (!currentSong) return;
    currentSong.mode = mode;
    if (repertoire.has(currentSong.key)) repertoire.update(currentSong.key, { mode });
  },
  onRateChange: (rate) => {
    syncRateUi();
    if (!currentSong) return;
    currentSong.rate = rate;
    if (repertoire.has(currentSong.key)) repertoire.update(currentSong.key, { rate });
  },
});

/** Endereço de onde o palco foi aberto (para o botão voltar dizer para onde vai). */
let stageFrom = '';

function showStage(song, { hash, push = true }) {
  currentSong = song;
  closeSettings({ returnFocus: false });
  if (push) stageFrom = location.hash;
  views.search.hidden = true;
  views.area.hidden = true;
  views.rep.hidden = true;
  views.stage.hidden = false;
  $('#btn-back .ctrl-label').textContent = isRepHash(stageFrom) ? 'Voltar' : 'Início';
  $('#btn-back').setAttribute('aria-label', isRepHash(stageFrom) ? 'Voltar para o repertório' : 'Voltar para o início');
  $('#stage-tom').hidden = !song.tom;
  $('#stage-tom-value').textContent = song.tom || '';

  // Faixa com o nome da música e quem canta (sempre visível no palco)
  $('#stage-title').textContent = song.title;
  $('#stage-artist-name').textContent = song.artist;
  $('#stage-artist').hidden = !song.artist;
  $$('[data-credit]').forEach((n) => {
    n.textContent = song.credit;
  });
  document.title = `${song.title} — Letra Palco`;

  // "No tempo da gravação" só existe se a letra tiver tempos.
  $('#mode-synced').disabled = !song.synced;
  $('#mode-hint').textContent = song.synced
    ? 'Se a banda tocar mais rápido ou mais devagar que a gravação, mude a velocidade da letra (por exemplo, 1,25×) ou use a rolagem livre.'
    : 'Esta letra não tem tempos: ela rola na velocidade que você escolher.';

  observeLayout();
  stage.load(song);
  syncRateUi();
  syncModeRadios();
  updateSongButtons();
  syncFocusControls();

  if (push) history.pushState({ stage: true }, '', hash);
  requestWakeLock();
  (focusMode ? focusEl.play : stage.mode === 'synced' ? stageEl.playBtn : stageEl.scrollBtn).focus({ preventScroll: true });
  announce(`${song.title}. ${stage.mode === 'synced' ? 'Aperte Iniciar quando a música começar.' : 'Aperte Rolar para a letra subir sozinha.'}`);
}

/** Sai do palco e volta para a tela de onde veio (início, repertório ou Minha estrada). */
function showSearch() {
  if (views.stage.hidden) return;
  const key = currentSong?.key ?? null;
  setFocusMode(false, { quiet: true });
  stage.unload();
  closeSettings({ returnFocus: false });
  views.stage.hidden = true;
  document.title = HOME_TITLE;
  releaseWakeLock();
  licUI?.resume();
  if (isRepHash()) return routeRep({ focusKey: key });
  if (isAreaHash()) return routeArea();
  views.search.hidden = false;
  search.focus();
}

$('#btn-back').addEventListener('click', () => {
  if (history.state?.stage) history.back(); // o popstate abaixo volta para a busca
  else {
    history.replaceState(null, '', location.pathname + location.search);
    showSearch();
  }
});

// Botão/gesto "voltar" do celular: volta para a busca em vez de sair do site.
window.addEventListener('popstate', () => {
  if (history.state?.stage && currentSong && views.stage.hidden) showStage(currentSong, { push: false });
  else if (!history.state?.stage) showSearch();
});

// Evita fechar a página sem querer com a música andando.
window.addEventListener('beforeunload', (e) => {
  if (!views.stage.hidden && stage.running) {
    e.preventDefault();
    e.returnValue = '';
  }
});

/* Salvar a música aberta e ir para a próxima do repertório */
const btnSave = $('#btn-save');
const btnNextSong = $('#btn-next-song');

const btnPrevSong = $('#btn-prev-song');
const songNav = $('#song-nav');


/** Atualiza Salvar, a posição (2/8) e os botões anterior/próxima. */
function updateSongButtons() {
  if (!currentSong) return;
  const saved = repertoire.has(currentSong.key);
  btnSave.dataset.saved = String(saved);
  btnSave.querySelector('.save-label').textContent = saved ? 'Salva' : 'Salvar';
  btnSave.setAttribute('aria-label', saved ? 'Salva no repertório. Escolher repertórios' : 'Salvar no repertório');

  // A navegação aparece quando a música aberta faz parte do repertório.
  songNav.hidden = !saved;
  if (!saved) return;
  const ctx = playListFor(currentSong.key);
  const listName = repertoire.getList(ctx).name;
  const pos = repertoire.positionIn(ctx, currentSong.key);
  const total = repertoire.sizeOf(ctx);
  const prev = repertoire.prevIn(ctx, currentSong.key);
  const next = repertoire.nextIn(ctx, currentSong.key);
  songNav.setAttribute('aria-label', `Repertório: ${listName}`);
  songNav.title = listName;

  const posEl = $('#song-pos');
  posEl.textContent = '';
  const visible = document.createElement('span');
  visible.setAttribute('aria-hidden', 'true');
  visible.textContent = `${pos}/${total}`;
  const spoken = document.createElement('span');
  spoken.className = 'sr-only';
  spoken.textContent = `Música ${pos} de ${total} em ${listName}`;
  posEl.append(visible, spoken);

  btnPrevSong.disabled = !prev;
  btnPrevSong.setAttribute('aria-label', prev ? `Música anterior: ${prev.title}` : 'Música anterior (esta é a primeira)');
  btnNextSong.disabled = !next;
  $('#next-song-name').textContent = next ? ` música: ${next.title}` : ' (esta é a última)';
  syncFocusControls();
}

btnSave.addEventListener('click', () => {
  if (!currentSong) return;
  if (repertoire.has(currentSong.key)) {
    repUI.chooseListsFor(currentSong.key); // já salva: escolhe em quais repertórios ela fica
    return;
  }
  saveWithLists(entryFromSong({ ...currentSong, offset: stage.offset, mode: stage.mode, rate: stage.rate }));
});

/**
 * Vai para a música seguinte (+1) ou anterior (−1) do repertório.
 * A nova música começa parada no início, com a sincronia e o modo salvos com ela,
 * esperando o Iniciar (o cronômetro da música anterior não continua).
 */
function goToSong(dir) {
  if (!currentSong) return;
  if (!repertoire.has(currentSong.key)) {
    toast('Salve esta música no repertório para navegar entre as músicas.');
    return;
  }
  const ctx = playListFor(currentSong.key);
  const target = dir > 0 ? repertoire.nextIn(ctx, currentSong.key) : repertoire.prevIn(ctx, currentSong.key);
  if (!target) {
    toast(dir > 0 ? 'Esta é a última música do repertório.' : 'Esta é a primeira música do repertório.');
    return;
  }
  // replace: o "voltar" continua levando para a busca, não para a música anterior
  openEntry(target.key, { replace: Boolean(history.state?.stage) });
}
const goToNextSong = () => goToSong(1);
const goToPrevSong = () => goToSong(-1);

btnNextSong.addEventListener('click', goToNextSong);
btnPrevSong.addEventListener('click', goToPrevSong);

/* Controles do modo palco */
stageEl.playBtn.addEventListener('click', () => stage.togglePlay());
stageEl.scrollBtn.addEventListener('click', () => stage.togglePlay());
$('#btn-restart').addEventListener('click', () => stage.restart());
$('#btn-top').addEventListener('click', () => stage.restart());
$('#btn-sync-minus').addEventListener('click', () => stage.nudge(-settings.syncStep));
$('#btn-sync-plus').addEventListener('click', () => stage.nudge(settings.syncStep));

/** Passo do ajuste de sincronia (0,1 s a 5 s): muda os botões −/+ e as setas ←/→. */
const stepSelect = $('#sync-step');
function updateSyncButtons() {
  stepSelect.value = String(settings.syncStep);
  $('#btn-sync-minus .sync-amount').textContent = `−${formatStep(settings.syncStep)}`;
  $('#btn-sync-plus .sync-amount').textContent = `+${formatStep(settings.syncStep)}`;
  syncFocusControls();
}
stepSelect.addEventListener('change', () => {
  const value = Number(stepSelect.value);
  if (!SYNC_STEPS.includes(value)) return;
  settings.syncStep = value;
  saveSettings(settings);
  updateSyncButtons();
  announce(`Passo do ajuste: ${formatStep(value)}`);
});
updateSyncButtons();

/**
 * Velocidade da letra (0,75× a 1,5×): o seletor da barra de baixo e o da tela cheia.
 * Escolhida com o dedo/mouse, o seletor solta o foco: assim o pedal (PageDown) e o
 * Espaço voltam a mexer na letra, e não na velocidade.
 */
const rateSelects = [$('#rate'), $('#fc-rate')];
for (const sel of rateSelects) {
  sel.replaceChildren(...RATES.map((r) => new Option(formatRate(r), String(r))));
  let byPointer = false;
  sel.addEventListener('pointerdown', () => {
    byPointer = true;
  });
  sel.addEventListener('keydown', () => {
    byPointer = false;
  });
  sel.addEventListener('change', () => {
    stage.setRate(Number(sel.value));
    toast(`Velocidade da letra: ${formatRate(stage.rate)}`);
    if (byPointer) sel.blur();
    byPointer = false;
  });
}
function syncRateUi() {
  for (const sel of rateSelects) {
    sel.value = String(stage.rate);
    sel.dataset.changed = String(stage.rate !== 1);
  }
}

$('#btn-slower').addEventListener('click', () => stage.changeSpeed(-1));
$('#btn-faster').addEventListener('click', () => stage.changeSpeed(1));
stageEl.followBtn.addEventListener('click', () => stage.resumeFollow());

// Tocar numa linha pula até ela.
stageEl.list.addEventListener('click', (e) => {
  const li = e.target.closest('.line');
  if (li) stage.goToLine(Number(li.dataset.index));
});

// Rolagem feita pela cantora (o app não dispara estes eventos).
const vp = stageEl.viewport;
vp.addEventListener('wheel', () => stage.userScrolled(), { passive: true });
vp.addEventListener('touchstart', () => stage.setTouching(true), { passive: true });
vp.addEventListener('touchmove', () => stage.userScrolled(), { passive: true });
vp.addEventListener('touchend', () => stage.setTouching(false), { passive: true });
vp.addEventListener('touchcancel', () => stage.setTouching(false), { passive: true });
vp.addEventListener('pointerdown', (e) => {
  if (e.target === vp) stage.userScrolled(); // clique na barra de rolagem
});
vp.addEventListener('scroll', () => stage.onScroll(), { passive: true });
vp.addEventListener('keydown', (e) => {
  if (['Home', 'End'].includes(e.key)) stage.userScrolled();
});
vp.addEventListener('click', () => closeSettings({ returnFocus: false }));

/* Mede barras de cima/baixo e reposiciona a letra quando a tela muda (girar, tela cheia...). */
let layoutObserver = null;
function observeLayout() {
  if (layoutObserver || !('ResizeObserver' in window)) return;
  let first = true;
  layoutObserver = new ResizeObserver(() => {
    const top = $('.stage-top').offsetHeight;
    const bottom = (stage.mode === 'synced' ? stageEl.transportSynced : stageEl.transportScroll).offsetHeight;
    views.stage.style.setProperty('--top-h', `${top}px`);
    views.stage.style.setProperty('--transport-h', `${bottom}px`);
    document.documentElement.style.setProperty('--transport-h', `${bottom}px`);
    if (first) {
      first = false;
      return;
    }
    if (!views.stage.hidden) stage.relayout();
  });
  layoutObserver.observe(vp);
  layoutObserver.observe($('.stage-top'));
  layoutObserver.observe(stageEl.transportSynced);
  layoutObserver.observe(stageEl.transportScroll);
}

/* ----------------------------------- ajustes --------------------------------- */

const panel = $('#settings-panel');
const btnSettings = $('#btn-settings');
const fontRange = $('#font-size');
const spacingRange = $('#line-spacing');

function openSettings() {
  panel.hidden = false;
  btnSettings.setAttribute('aria-expanded', 'true');
  fontRange.focus();
}

function closeSettings({ returnFocus = true } = {}) {
  if (panel.hidden) return;
  panel.hidden = true;
  btnSettings.setAttribute('aria-expanded', 'false');
  if (returnFocus) btnSettings.focus();
}

btnSettings.addEventListener('click', () => (panel.hidden ? openSettings() : closeSettings()));
$('#settings-close').addEventListener('click', () => closeSettings());

function syncSettingsUi() {
  fontRange.value = String(settings.fontSize);
  $('#font-size-value').textContent = `${settings.fontSize} px`;
  spacingRange.value = String(settings.spacing);
  $('#line-spacing-value').textContent = `${decimal(settings.spacing, 2).replace(/0$/, '')}×`;
  $('#opt-dyslexic').checked = settings.dyslexicFont;
  $('#opt-light').checked = settings.theme === 'light';
  $('#opt-reduce-motion').checked = effectiveReduceMotion(settings);
  $('#opt-shortcuts').checked = settings.shortcuts;
  $(`#align-${settings.align}`).checked = true;
  $(`#anim-${settings.animation}`).checked = true;
}

function syncModeRadios() {
  $(stage.mode === 'synced' ? '#mode-synced' : '#mode-scroll').checked = true;
  // "Palavra por palavra" depende dos tempos: só vale no modo "No tempo da gravação".
  const synced = stage.mode === 'synced';
  $('#anim-line').disabled = !synced;
  $('#anim-word').disabled = !synced;
  $('#animation-hint').textContent = synced
    ? 'Palavra por palavra: as palavras da linha atual acendem no ritmo da música.'
    : 'A animação vale para a letra no tempo da gravação. Na rolagem livre, a letra sobe linha por linha.';
}

/** Troca linha por linha ↔ palavra por palavra sem parar a música nem perder a sincronia. */
function setAnimation(value, { feedback = false } = {}) {
  settings.animation = value === 'word' ? 'word' : 'line';
  saveSettings(settings);
  syncSettingsUi();
  stage.setAnimation();
  const label = settings.animation === 'word' ? 'Palavra por palavra' : 'Linha por linha';
  if (feedback) toast(label, 1200);
  else announce(label);
}

/** Salva, aplica e reposiciona a letra. */
function commit({ relayout = true } = {}) {
  saveSettings(settings);
  applySettings(settings);
  syncSettingsUi();
  if (relayout && !views.stage.hidden) stage.relayout();
}

function setFontSize(px, { feedback = false } = {}) {
  settings.fontSize = clamp(snap(px, LIMITS.fontSize), LIMITS.fontSize);
  commit();
  if (feedback) toast(`Letra: ${settings.fontSize} px`, 1200);
}

function setSpacing(value, { feedback = false } = {}) {
  settings.spacing = clamp(snap(value, LIMITS.spacing), LIMITS.spacing);
  commit();
  if (feedback) toast(`Espaço entre linhas: ${$('#line-spacing-value').textContent}`, 1200);
}

fontRange.addEventListener('input', () => setFontSize(Number(fontRange.value)));
spacingRange.addEventListener('input', () => setSpacing(Number(spacingRange.value)));

$('#btn-font-down').addEventListener('click', () => setFontSize(settings.fontSize - LIMITS.fontSize.buttonStep, { feedback: true }));
$('#btn-font-up').addEventListener('click', () => setFontSize(settings.fontSize + LIMITS.fontSize.buttonStep, { feedback: true }));

$$('[data-step]').forEach((btn) => {
  btn.addEventListener('click', () => {
    const dir = Number(btn.dataset.dir);
    if (btn.dataset.step === 'font') setFontSize(settings.fontSize + dir * LIMITS.fontSize.step);
    else setSpacing(settings.spacing + dir * LIMITS.spacing.step);
  });
});

$('#opt-dyslexic').addEventListener('change', (e) => {
  settings.dyslexicFont = e.target.checked;
  commit();
  // A fonte é baixada só agora; quando chegar, reposiciona a letra.
  if (settings.dyslexicFont && document.fonts?.load) {
    Promise.all([document.fonts.load('400 32px OpenDyslexic'), document.fonts.load('700 32px OpenDyslexic')])
      .then(() => !views.stage.hidden && stage.relayout())
      .catch(() => {});
  }
});
$('#opt-light').addEventListener('change', (e) => {
  settings.theme = e.target.checked ? 'light' : 'dark';
  commit({ relayout: false });
});
$('#opt-reduce-motion').addEventListener('change', (e) => {
  settings.reduceMotion = e.target.checked;
  commit({ relayout: false });
});
$('#opt-shortcuts').addEventListener('change', (e) => {
  settings.shortcuts = e.target.checked;
  commit({ relayout: false });
});
$$('input[name="align"]').forEach((r) =>
  r.addEventListener('change', () => {
    settings.align = r.value;
    commit();
  }),
);
$$('input[name="animation"]').forEach((r) => r.addEventListener('change', () => setAnimation(r.value)));

$$('input[name="reading-mode"]').forEach((r) =>
  r.addEventListener('change', () => {
    stage.setMode(r.value);
    syncModeRadios();
    syncFocusControls();
    announce(stage.mode === 'synced' ? 'Letra no tempo da gravação.' : 'Rolagem livre.');
  }),
);

syncSettingsUi();

/* ----------------------------- modo tela cheia ----------------------------- */
/*
 * Foco total na letra: some a barra de cima, a barra de baixo e os ajustes;
 * a letra ocupa a tela, centralizada, com o nome da música sempre visível.
 * Controles discretos (anterior/próxima, sincronia, play, tamanho da letra e sair)
 * somem sozinhos enquanto a música toca e voltam com um toque, o mouse ou o Tab.
 * Usa a API Fullscreen do navegador quando existe; sem ela (iPhone), o modo
 * funciona dentro da janela do navegador. Entrar e sair não para nem reinicia a música.
 */

const btnFullscreen = $('#btn-fullscreen');
const fsElement = () => document.fullscreenElement || document.webkitFullscreenElement;
const focusEl = {
  bar: $('#focus-controls'),
  exit: $('#fc-exit'),
  play: $('#fc-play'),
  prev: $('#fc-prev'),
  next: $('#fc-next'),
  minus: $('#fc-minus'),
  plus: $('#fc-plus'),
};
let focusMode = false;
let focusUsesApi = false; // entrou na tela cheia do navegador (Esc do navegador também sai)
let focusHideTimer = 0;
let focusSwallowClick = false;
let fallbackHintShown = false;
const FOCUS_HIDE_MS = 3000;

function fullscreenApi() {
  const root = document.documentElement;
  const request = root.requestFullscreen || root.webkitRequestFullscreen;
  const enabled = document.fullscreenEnabled ?? document.webkitFullscreenEnabled ?? Boolean(request);
  return request && enabled ? request : null;
}

/** Pede a tela cheia do navegador (se der); o modo funciona mesmo se não der. */
function enterBrowserFullscreen() {
  if (fsElement()) {
    focusUsesApi = true;
    return;
  }
  const request = fullscreenApi();
  if (!request) {
    if (!fallbackHintShown) {
      fallbackHintShown = true;
      toast('Para esconder também as barras do navegador, instale o app (Compartilhar → Adicionar à Tela de Início).', 5000);
    }
    return;
  }
  try {
    const result = request.call(document.documentElement, { navigationUI: 'hide' });
    if (result?.then) {
      result.then(
        () => {
          focusUsesApi = focusMode && Boolean(fsElement());
          // Saiu do modo antes de o navegador terminar de entrar: desfaz.
          if (!focusMode && fsElement()) exitBrowserFullscreen();
        },
        () => {
          focusUsesApi = false;
        },
      );
    } else focusUsesApi = true;
  } catch {
    focusUsesApi = false;
  }
}

function exitBrowserFullscreen() {
  if (!fsElement()) return;
  try {
    const result = (document.exitFullscreen || document.webkitExitFullscreen)?.call(document);
    result?.catch?.(() => {});
  } catch {
    /* o navegador já saiu */
  }
}

/** Mostra os controles discretos e agenda esconder de novo (só com a música andando). */
function showFocusControls() {
  if (!focusMode) return;
  clearTimeout(focusHideTimer);
  views.stage.dataset.fc = 'visible';
  if (!stage.running) return;
  focusHideTimer = setTimeout(() => {
    if (focusMode && stage.running) views.stage.dataset.fc = 'hidden';
  }, FOCUS_HIDE_MS);
}

/** Deixa os controles discretos iguais aos normais (anterior/próxima, passo, play). */
function syncFocusControls() {
  if (!currentSong) return;
  const synced = stage.mode === 'synced';
  const mainPlay = synced ? stageEl.playBtn : stageEl.scrollBtn;
  focusEl.play.dataset.running = String(stage.running);
  focusEl.play.setAttribute('aria-label', mainPlay.querySelector('.play-label').textContent);

  focusEl.minus.querySelector('.fc-amount').textContent = synced ? `−${formatStep(settings.syncStep)}` : '− vel.';
  focusEl.plus.querySelector('.fc-amount').textContent = synced ? `+${formatStep(settings.syncStep)}` : '+ vel.';
  $('#fc-rate-group').hidden = !synced;
  focusEl.minus.querySelector('.fc-why').textContent = synced ? ' (atrasar a letra)' : ' (rolar mais devagar)';
  focusEl.plus.querySelector('.fc-why').textContent = synced ? ' (adiantar a letra)' : ' (rolar mais rápido)';

  const inSetlist = !songNav.hidden;
  focusEl.prev.hidden = !inSetlist;
  focusEl.next.hidden = !inSetlist;
  if (inSetlist) {
    focusEl.prev.disabled = btnPrevSong.disabled;
    focusEl.prev.setAttribute('aria-label', btnPrevSong.getAttribute('aria-label') || 'Música anterior');
    focusEl.next.disabled = btnNextSong.disabled;
    focusEl.next.setAttribute('aria-label', `Próxima${$('#next-song-name').textContent}`);
  }
  if (focusMode) showFocusControls();
}

/**
 * Liga/desliga o modo tela cheia sem mexer na música: mesma letra, mesmo ponto
 * da sincronia, tocando ou pausada como estava.
 */
function setFocusMode(on, { fromBrowser = false, quiet = false } = {}) {
  const next = Boolean(on) && !views.stage.hidden;
  if (next === focusMode) return;
  focusMode = next;
  closeSettings({ returnFocus: false });
  views.stage.dataset.focus = next ? 'on' : 'off';
  if (next) document.documentElement.dataset.focus = 'on';
  else delete document.documentElement.dataset.focus;
  focusEl.bar.hidden = !next;
  focusEl.exit.hidden = !next;
  for (const b of [btnFullscreen, $('#btn-focus-mini')]) b.setAttribute('aria-pressed', String(next));

  if (next) {
    enterBrowserFullscreen();
    syncFocusControls();
    showFocusControls();
    focusEl.play.focus({ preventScroll: true });
    if (!quiet) announce('Modo tela cheia. Aperte Esc ou o botão Sair da tela cheia para voltar.');
  } else {
    clearTimeout(focusHideTimer);
    delete views.stage.dataset.fc;
    delete views.stage.dataset.fcGuard;
    if (!fromBrowser) exitBrowserFullscreen();
    focusUsesApi = false;
    if (!quiet && !views.stage.hidden) {
      const back = btnFullscreen.offsetParent ? btnFullscreen : $('#btn-focus-mini').offsetParent ? $('#btn-focus-mini') : stage.mode === 'synced' ? stageEl.playBtn : stageEl.scrollBtn;
      back.focus({ preventScroll: true });
      announce('Saiu da tela cheia.');
    }
  }
  // A área da letra mudou de tamanho: reposiciona sem parar nem voltar ao começo.
  requestAnimationFrame(() => {
    if (!views.stage.hidden) stage.relayout();
  });
}

const toggleFocusMode = () => setFocusMode(!focusMode);

btnFullscreen.addEventListener('click', toggleFocusMode);
$('#btn-focus-mini').addEventListener('click', toggleFocusMode);
$('#settings-fullscreen').addEventListener('click', toggleFocusMode);
focusEl.exit.addEventListener('click', () => setFocusMode(false));

focusEl.play.addEventListener('click', () => stage.togglePlay());
focusEl.prev.addEventListener('click', () => goToPrevSong());
focusEl.next.addEventListener('click', () => goToNextSong());
focusEl.minus.addEventListener('click', () => (stage.mode === 'synced' ? stage.nudge(-settings.syncStep) : stage.changeSpeed(-1)));
focusEl.plus.addEventListener('click', () => (stage.mode === 'synced' ? stage.nudge(settings.syncStep) : stage.changeSpeed(1)));
$('#fc-font-down').addEventListener('click', () => setFontSize(settings.fontSize - LIMITS.fontSize.buttonStep, { feedback: true }));
$('#fc-font-up').addEventListener('click', () => setFontSize(settings.fontSize + LIMITS.fontSize.buttonStep, { feedback: true }));

// Play/pausa por qualquer caminho (botão, Espaço, fim da letra): o play discreto acompanha.
new MutationObserver(() => syncFocusControls()).observe(stageEl.playBtn, { attributes: true, attributeFilter: ['data-running'] });
new MutationObserver(() => syncFocusControls()).observe(stageEl.scrollBtn, { attributes: true, attributeFilter: ['data-running'] });

// Controles escondidos: o primeiro toque só mostra os controles (não pula de linha, não aperta
// botão nem abre a lista de velocidades). Por um instante os controles não respondem ao toque:
// o navegador confere o que está embaixo do dedo de novo quando o toque termina.
let focusGuardTimer = 0;
const FOCUS_GUARD_MS = 400;
views.stage.addEventListener(
  'pointerdown',
  (e) => {
    if (!focusMode) return;
    if (views.stage.dataset.fc === 'hidden') {
      if (e.target.closest('.line, .fc-btn, .fc-select')) focusSwallowClick = true;
      views.stage.dataset.fcGuard = '';
      clearTimeout(focusGuardTimer);
      focusGuardTimer = setTimeout(() => delete views.stage.dataset.fcGuard, FOCUS_GUARD_MS);
    }
    showFocusControls();
  },
  true,
);
views.stage.addEventListener(
  'click',
  (e) => {
    if (!focusSwallowClick) return;
    focusSwallowClick = false;
    e.preventDefault();
    e.stopPropagation();
  },
  true,
);
views.stage.addEventListener('pointermove', (e) => {
  if (focusMode && e.pointerType === 'mouse') showFocusControls();
});
focusEl.bar.addEventListener('focusin', showFocusControls);
focusEl.exit.addEventListener('focusin', showFocusControls);

// Esc do navegador (ou ele saiu da tela cheia sozinho): volta a interface normal.
function onBrowserFullscreenChange() {
  if (!fsElement() && focusMode && focusUsesApi) setFocusMode(false, { fromBrowser: true });
  else if (fsElement() && focusMode) focusUsesApi = true;
}
document.addEventListener('fullscreenchange', onBrowserFullscreenChange);
document.addEventListener('webkitfullscreenchange', onBrowserFullscreenChange);

/* ------------------------- tela sempre acesa (Wake Lock) ------------------------ */

let wakeLock = null;
let wakeWanted = false;

function setWakeStatus(state) {
  $('#wake-pill').hidden = state !== 'on';
  const messages = {
    on: 'Tela sempre acesa: ligada enquanto você estiver no modo palco.',
    unsupported: 'Este navegador não consegue manter a tela acesa. Desligue o bloqueio automático nas configurações do aparelho antes do show.',
    error: 'Não consegui manter a tela acesa (economia de bateria?). Toque em Iniciar para tentar de novo ou desligue o bloqueio automático.',
    off: '',
  };
  $('#wake-status').textContent = messages[state] ?? '';
}

async function requestWakeLock() {
  wakeWanted = true;
  if (!('wakeLock' in navigator)) {
    setWakeStatus('unsupported');
    return;
  }
  if (wakeLock && !wakeLock.released) return;
  try {
    wakeLock = await navigator.wakeLock.request('screen');
    setWakeStatus('on');
    wakeLock.addEventListener('release', () => {
      wakeLock = null;
      setWakeStatus('off');
    });
  } catch {
    setWakeStatus('error');
  }
}

function releaseWakeLock() {
  wakeWanted = false;
  wakeLock?.release().catch(() => {});
  wakeLock = null;
  setWakeStatus('off');
}

// O navegador solta o bloqueio quando a aba some; pede de novo ao voltar.
document.addEventListener('visibilitychange', () => {
  if (document.visibilityState === 'visible' && wakeWanted) requestWakeLock();
});

/* ------------------------------ atalhos de teclado ----------------------------- */

let spaceHandled = false;

document.addEventListener('keydown', (e) => {
  if (views.stage.hidden || paste.dialog.open) return;
  if (e.key === 'Escape' && !panel.hidden) {
    closeSettings();
    return;
  }
  if (e.key === 'Escape' && focusMode) {
    e.preventDefault();
    setFocusMode(false);
    return;
  }
  if (!settings.shortcuts || e.ctrlKey || e.metaKey || e.altKey || e.isComposing) return;
  if (isEditable(e.target)) return; // campos de texto, controles deslizantes e chaves funcionam normalmente

  let handled = true;
  switch (e.key) {
    case ' ':
    case 'Spacebar':
      spaceHandled = true;
      if (!e.repeat) stage.togglePlay();
      break;
    case 'ArrowUp':
    case 'PageUp': // pedais Bluetooth costumam mandar PageUp/PageDown ou ↑/↓
      stage.step(-1);
      break;
    case 'ArrowDown':
    case 'PageDown':
      stage.step(1);
      break;
    case 'n':
    case 'N':
      if (!e.repeat) goToNextSong();
      break;
    case 'ArrowLeft':
      if (stage.mode === 'synced') stage.nudge(-settings.syncStep);
      else stage.changeSpeed(-1);
      break;
    case 'ArrowRight':
      if (stage.mode === 'synced') stage.nudge(settings.syncStep);
      else stage.changeSpeed(1);
      break;
    case 'a':
    case 'A':
      if (!e.repeat) goToPrevSong();
      break;
    case 'l':
    case 'L':
      if (!e.repeat) setAnimation(settings.animation === 'word' ? 'line' : 'word', { feedback: true });
      break;
    case '+':
    case '=':
      setFontSize(settings.fontSize + LIMITS.fontSize.buttonStep, { feedback: true });
      break;
    case '-':
    case '_':
      setFontSize(settings.fontSize - LIMITS.fontSize.buttonStep, { feedback: true });
      break;
    case 'f':
    case 'F':
      if (!e.repeat) toggleFocusMode();
      break;
    default:
      handled = false;
  }
  if (handled) e.preventDefault();
});

// Impede que o Espaço também "clique" no botão que estiver com foco.
document.addEventListener('keyup', (e) => {
  if ((e.key === ' ' || e.key === 'Spacebar') && spaceHandled) {
    spaceHandled = false;
    e.preventDefault();
  }
});

/* --------------------------------- repertórios --------------------------------- */

const repUI = createRepertoriosUI({
  repertoire,
  openSong: (key, listId) => openEntry(key, { list: listId }),
  played,
  lyricsSearch: EDITION.lyricsSearch,
  // "Buscar música nova" de dentro de um repertório: vai para a busca da tela inicial
  // (na edição sem busca, abre direto a janela de colar a letra).
  goSearch: () => {
    if (!EDITION.lyricsSearch) {
      $('#open-paste').click();
      return;
    }
    if (location.hash) location.hash = '#/';
    else routeRep();
    setTimeout(() => {
      search.focus();
      $('#search-input').scrollIntoView?.({ block: 'center' });
    }, 0);
  },
  reducedMotion: () => effectiveReduceMotion(settings),
});

repertoire.subscribe(() => {
  search.refreshSaved();
  updateSongButtons();
});
// Outra aba mexeu no repertório: atualiza esta também.
window.addEventListener('storage', (e) => {
  if (e.key === REPERTOIRE_KEY) repertoire.reload();
  if (e.key === PLAYED_KEY) played.reload();
});

/* ------------------------------ sem internet ------------------------------ */

function updateNetwork() {
  const offline = navigator.onLine === false;
  $('#net-banner').hidden = !offline;
  document.documentElement.dataset.offline = String(offline);
}
window.addEventListener('online', updateNetwork);
window.addEventListener('offline', updateNetwork);
updateNetwork();

// O service worker (sw.js) guarda os arquivos do site no aparelho.
// Só funciona em https:// ou localhost (os sites publicados no Netlify, Vercel e GitHub Pages são https).
if ('serviceWorker' in navigator && window.isSecureContext) {
  const register = () => navigator.serviceWorker.register('sw.js').catch(() => {});
  if (document.readyState === 'complete') register();
  else window.addEventListener('load', register, { once: true });
  navigator.serviceWorker.ready
    .then(() => {
      $('#offline-ready').hidden = false;
    })
    .catch(() => {});
}

/* ------------------------------ instalar como app ------------------------------ */

setupInstall(
  {
    card: $('#install-card'),
    installBtn: $('#btn-install'),
    appleSteps: $('#install-apple-steps'),
    dismissBtn: $('#install-dismiss'),
  },
  { toast },
);

/* --------------------------- identidade da artista --------------------------- */

/** Uma saudação sertaneja diferente a cada vez que o site abre ("Hoje a giripoca vai piar, Amanda?"). */
function greet() {
  const named = Boolean(ARTIST.firstName);
  let template = named ? '{hora}, {nome}!' : '{hora}!';
  try {
    template = named ? nextGreeting() : nextGreeting({ list: SAUDACOES_SEM_NOME, key: `${GREETING_KEY}:sem-nome` });
  } catch {
    /* sem armazenamento: fica o bom dia / boa tarde / boa noite */
  }
  $('#greeting').textContent = fillGreeting(template, { name: ARTIST.firstName || '' });
}
greet();

/** Abertura com o logo: some sozinha em 1,5 s, com um toque, ou nem aparece (menos movimento). */
const splash = $('#splash');
if (splash) {
  const hideSplash = () => splash.remove();
  if (document.documentElement.dataset.splash === 'off' || effectiveReduceMotion(settings)) hideSplash();
  else {
    splash.addEventListener('animationend', (e) => {
      if (e.animationName === 'splash-out') hideSplash();
    });
    splash.addEventListener('click', hideSplash);
  }
}

/* ----------------------------------- início ----------------------------------- */

/* ---------------------- minha estrada: shows, lugares, financeiro ---------------------- */

// Dados dos shows ficam no IndexedDB do aparelho; carregam em paralelo (o resto do app não espera).
const estradaReady = (async () => {
  let channel = null;
  try {
    channel = new BroadcastChannel('letra-palco-dados');
  } catch {
    /* navegador antigo: sem aviso entre abas */
  }
  const store = createStore({ adapter: await createBrowserAdapter(), channel });
  await store.load();
  document.addEventListener('visibilitychange', () => {
    if (document.visibilityState === 'hidden') store.flush();
  });
  window.addEventListener('pagehide', () => store.flush());
  const estrada = createEstrada({ store });
  store.subscribe(() => updateEstradaCard(estrada));
  return { store, estrada };
})();

const AREA_RE = /^#\/(shows|lugares|financeiro)$/;
const isAreaHash = (hash = location.hash) => AREA_RE.test(hash);

/** Números do cartão "Minha estrada" na tela inicial. */
function updateEstradaCard(estrada) {
  const s = estrada.homeSummary();
  $('#estrada-shows').textContent = s.shows ? `${s.shows} ${s.shows === 1 ? 'registrado' : 'registrados'}` : 'Registrar';
  $('#estrada-lugares').textContent = s.places ? `${s.places} ${s.places === 1 ? 'lugar' : 'lugares'} · ${s.cities} ${s.cities === 1 ? 'cidade' : 'cidades'}` : 'Cadastrar';
  $('#estrada-financeiro').textContent = s.hasMoney ? `Lucro do mês: ${formatMoney(s.profitMonth)}` : 'Cachês e banda';
}

/** Mostra a área Shows / Lugares / Financeiro conforme o endereço. */
async function routeArea({ focus = true } = {}) {
  const on = isAreaHash() && views.stage.hidden;
  if (!on) {
    if (!views.area.hidden) {
      views.area.hidden = true;
      if (isRepHash()) return;
      views.search.hidden = false;
      document.title = HOME_TITLE;
      $('#estrada-title').scrollIntoView?.({ block: 'center' });
      $('#go-shows').focus({ preventScroll: true });
    }
    return;
  }
  const { estrada } = await estradaReady;
  if (!isAreaHash() || !views.stage.hidden) return;
  const wasHidden = views.area.hidden;
  views.search.hidden = true;
  views.rep.hidden = true;
  views.area.hidden = false;
  estrada.render(location.hash);
  if (focus) {
    window.scrollTo({ top: 0 });
    const heading = $('#area-title');
    if (heading) {
      heading.tabIndex = -1;
      heading.focus({ preventScroll: true });
    }
  }
  if (wasHidden) announce(`${document.title.split(' · ')[0]}.`);
}
/** Mostra a biblioteca de repertórios (#/repertorios) ou a página de um (#/repertorios/modao). */
function routeRep({ focus = true, focusKey = null } = {}) {
  const on = isRepHash() && views.stage.hidden;
  if (!on) {
    if (views.rep.hidden) return;
    const fromList = repUI.currentListId;
    const toHome = !isAreaHash();
    const swap = () => {
      views.rep.hidden = true;
      if (!toHome) return;
      views.search.hidden = false;
      document.title = HOME_TITLE;
      if (fromList) repUI.markRailCard(fromList); // o disco volta para o cartão da tela inicial
    };
    repUI.transition(swap).then(() => {
      if (!toHome) return;
      const card = (fromList && $(`#rep-rail .sleeve[data-id="${fromList}"] .sleeve-link`)) || $('#rep-ver-todos');
      card?.scrollIntoView?.({ block: 'nearest', inline: 'center' });
      $('#rep-home').scrollIntoView?.({ block: 'center' });
      card?.focus({ preventScroll: true });
    });
    return;
  }
  // Já está desenhada (ex.: o "voltar" do palco chega aqui duas vezes: popstate e hashchange).
  if (!views.rep.hidden && repUI.currentHash === location.hash) return;
  const swap = () => {
    views.search.hidden = true;
    views.area.hidden = true;
    views.rep.hidden = false;
  };
  repUI.render(location.hash, { focus, focusKey, animate: !focusKey, before: swap });
}

estradaReady.then(({ estrada }) => updateEstradaCard(estrada)).catch(() => {
  $('#estrada').hidden = true; // sem armazenamento no aparelho: esconde a área em vez de quebrar
});

/* -------------------- cópia automática na nuvem (Netlify, sem login) -------------------- */

estradaReady
  .then(({ store }) => {
    const SETTINGS_KEY = 'letra-palco:ajustes:v1';
    const cloud = createCloud({
      fetch: (...args) => fetch(...args),
      storage: localStorage,
      // Tudo o que a Amanda guarda: repertório (com letras e ajustes), preferências e Minha estrada.
      collect: () => ({ repertoire: localStorage.getItem(REPERTOIRE_KEY), settings: localStorage.getItem(SETTINGS_KEY), estrada: store.snapshot() }),
    });
    setupCloudUI({
      cloud,
      onChange: (fn) => {
        repertoire.subscribe(fn);
        store.subscribe(fn);
      },
      // Recuperar: troca os dados deste aparelho pelos da cópia (o app abre de novo em seguida).
      apply: async (backup) => {
        const put = (key, value) => (typeof value === 'string' ? localStorage.setItem(key, value) : localStorage.removeItem(key));
        put(REPERTOIRE_KEY, backup.repertoire);
        put(SETTINGS_KEY, backup.settings);
        if (backup.estrada) {
          store.replaceAll(backup.estrada);
          await store.flush();
        }
      },
    });
  })
  .catch(() => {
    $('#nuvem').hidden = true;
  });

/* ----------------------------------- início ----------------------------------- */

// Link direto para uma música: .../#/musica/14962324
// Link direto para uma música: .../#/musica/14962324
async function openFromHash() {
  const m = /^#\/musica\/(\d+)$/.exec(location.hash);
  if (!m) {
    if (isAreaHash()) routeArea({ focus: false });
    else if (isRepHash()) routeRep({ focus: false });
    else if (location.hash) history.replaceState(null, '', location.pathname + location.search);
    return;
  }
  history.replaceState(null, '', location.pathname + location.search);
  // Está no repertório? Abre a cópia do aparelho, sem depender da internet.
  if (repertoire.has(keyForLrclib(m[1])) && openEntry(keyForLrclib(m[1]))) return;
  if (!EDITION.lyricsSearch) {
    toast('Essa música não está neste aparelho.');
    return;
  }
  search.setStatus('Abrindo a letra…', 'loading');
  try {
    const track = await api.getLyrics(m[1]);
    const song = songFromTrack(track);
    if (!song) throw Object.assign(new Error('sem letra'), { kind: 'not-found' });
    search.setStatus('');
    showStage(song, { hash: `#/musica/${song.id}` });
  } catch (error) {
    search.setStatus(errorMessage(error), 'error');
  }
}

/* ---------------------- acesso (edição padrão, por assinatura) --------------------- */

const licUI = EDITION.license
  ? setupLicenseUI({
      license: createLicense({
        storage: localStorage,
        fetch: (...args) => fetch(...args),
        trialDays: EDITION.trialDays,
        graceDays: EDITION.graceDays,
        offlineDays: EDITION.offlineDays,
      }),
      edition: EDITION,
      // Nunca trava no meio de uma música: espera sair do palco.
      canInterrupt: () => views.stage.hidden,
    })
  : null;

openFromHash();

// Se alguém trocar o endereço à mão (ou colar um link) com o site já aberto.
window.addEventListener('hashchange', () => {
  routeArea();
  routeRep();
  const m = /^#\/musica\/(\d+)$/.exec(location.hash);
  if (!m) return;
  if (!views.stage.hidden && String(currentSong?.id) === m[1]) return; // já está aberta
  openFromHash();
});

// Exposto só para os testes automáticos e para diagnóstico no console.
window.__letraPalco = { stage, settings, api, repertoire, repUI, played, licUI, estradaReady };
