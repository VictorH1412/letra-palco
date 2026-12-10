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
import { createRepertoire, keyForLrclib, newPastedKey, STORAGE_KEY as REPERTOIRE_KEY } from './repertoire.js';
import { formatOffset, formatStep } from './lrc.js';
import { setupInstall } from './install.js';
import { ARTIST } from './config.js';
import { icon } from './icons.js';
import { createStore, createBrowserAdapter } from './store.js';
import { createEstrada } from './estrada.js';
import { formatMoney } from './financeiro.js';
import { createCloud } from './nuvem.js';
import { setupCloudUI } from './nuvem-ui.js';

/* ------------------------------- estado geral ------------------------------ */

const settings = loadSettings();
applySettings(settings);

const views = {
  search: $('#search-view'),
  stage: $('#stage-view'),
  area: $('#area-view'),
};

// Ícones do HTML novo: <span data-icon="nome"> vira o desenho.
for (const span of $$('[data-icon]')) span.replaceWith(icon(span.dataset.icon, span.className));

let currentSong = null;
let openController = null;

/** Músicas salvas neste aparelho (funcionam sem internet). */
const repertoire = createRepertoire();

const api = createLrclibClient({
  onWait: (ms) => search.setStatus(`O LRCLIB está ocupado. Tentando de novo em ${Math.ceil(ms / 1000)} s…`, 'loading'),
});

/* ---------------------------------- busca --------------------------------- */

const search = createSearch({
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
    credit: entry.source === 'colada' ? 'Letra colada por você' : 'Letras: LRCLIB',
  };
}

const hashFor = (song) => (song.source === 'lrclib' && song.id ? `#/musica/${song.id}` : '#/colada');

/** Abre uma música do repertório. */
function openEntry(key, { push = true, replace = false } = {}) {
  const entry = repertoire.get(key);
  const song = entry && songFromEntry(entry);
  if (!song) {
    toast('Não consegui abrir essa música do repertório.');
    return false;
  }
  if (replace) history.replaceState({ stage: true }, '', hashFor(song));
  showStage(song, { hash: hashFor(song), push: push && !replace });
  return true;
}

/** A cantora escolheu um resultado: busca a letra completa em /api/get/{id}. */
async function openTrack(track, button) {
  // Sem internet, mas a música está salva: abre a cópia do aparelho.
  if (navigator.onLine === false && repertoire.has(keyForLrclib(track.id))) {
    openEntry(keyForLrclib(track.id));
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
  };
}

let persistAsked = false;
/** Pede ao navegador para não apagar o repertório quando faltar espaço. */
function askPersistentStorage() {
  if (persistAsked || !navigator.storage?.persist) return;
  persistAsked = true;
  navigator.storage.persist().catch(() => {});
}

function addToRepertoire(entry) {
  const result = repertoire.add(entry);
  if (!result.ok) {
    toast('Não deu para salvar: o armazenamento deste aparelho está cheio ou bloqueado.', 4000);
    return false;
  }
  askPersistentStorage();
  toast(
    result.added
      ? `“${entry.title}” salva no repertório (nº ${repertoire.position(entry.key)}). Abre mesmo sem internet.`
      : `“${entry.title}” já estava no repertório.`,
    3000,
  );
  return true;
}

/** Botão "Salvar" de um resultado da busca: pega a letra completa (/api/get/{id}) e guarda. */
async function saveTrack(track, button) {
  const key = keyForLrclib(track.id);
  if (repertoire.has(key)) {
    toast(`“${track.title}” já está no repertório. Para tirar, use Remover na lista.`, 3000);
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
  addToRepertoire(entryFromSong(song));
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
  onStart: () => requestWakeLock(),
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
});

function showStage(song, { hash, push = true }) {
  currentSong = song;
  closeSettings({ returnFocus: false });
  views.search.hidden = true;
  views.area.hidden = true;
  views.stage.hidden = false;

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
    ? 'Use a rolagem livre se a banda tocar num andamento diferente da gravação.'
    : 'Esta letra não tem tempos: ela rola na velocidade que você escolher.';

  observeLayout();
  stage.load(song);
  syncModeRadios();
  updateSongButtons();
  syncFocusControls();

  if (push) history.pushState({ stage: true }, '', hash);
  requestWakeLock();
  (focusMode ? focusEl.play : stage.mode === 'synced' ? stageEl.playBtn : stageEl.scrollBtn).focus({ preventScroll: true });
  announce(`${song.title}. ${stage.mode === 'synced' ? 'Aperte Iniciar quando a música começar.' : 'Aperte Rolar para a letra subir sozinha.'}`);
}

function showSearch() {
  if (views.stage.hidden) return;
  setFocusMode(false, { quiet: true });
  stage.unload();
  closeSettings({ returnFocus: false });
  views.stage.hidden = true;
  views.search.hidden = false;
  document.title = `${ARTIST.name} · Letra Palco`;
  releaseWakeLock();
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

/** Música anterior no repertório (ou null). */
function previousEntry(key) {
  const list = repertoire.list();
  const i = list.findIndex((e) => e.key === key);
  return i > 0 ? list[i - 1] : null;
}

/** Atualiza Salvar, a posição (2/8) e os botões anterior/próxima. */
function updateSongButtons() {
  if (!currentSong) return;
  const saved = repertoire.has(currentSong.key);
  btnSave.dataset.saved = String(saved);
  btnSave.querySelector('.save-label').textContent = saved ? 'Salva' : 'Salvar';
  btnSave.setAttribute('aria-label', saved ? 'Salva no repertório' : 'Salvar no repertório');

  // A navegação aparece quando a música aberta faz parte do repertório.
  songNav.hidden = !saved;
  if (!saved) return;
  const pos = repertoire.position(currentSong.key);
  const total = repertoire.size;
  const prev = previousEntry(currentSong.key);
  const next = repertoire.next(currentSong.key);

  const posEl = $('#song-pos');
  posEl.textContent = '';
  const visible = document.createElement('span');
  visible.setAttribute('aria-hidden', 'true');
  visible.textContent = `${pos}/${total}`;
  const spoken = document.createElement('span');
  spoken.className = 'sr-only';
  spoken.textContent = `Música ${pos} de ${total} do repertório`;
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
    toast('Esta música já está no repertório.');
    return;
  }
  addToRepertoire(entryFromSong({ ...currentSong, offset: stage.offset, mode: stage.mode }));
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
  const target = dir > 0 ? repertoire.next(currentSong.key) : previousEntry(currentSong.key);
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

// Controles escondidos: o primeiro toque só mostra os controles (não pula de linha nem aperta botão).
views.stage.addEventListener(
  'pointerdown',
  (e) => {
    if (!focusMode) return;
    if (views.stage.dataset.fc === 'hidden' && e.target.closest('.line, .fc-btn')) focusSwallowClick = true;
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

/* --------------------------------- repertório --------------------------------- */

const setlistEl = {
  section: $('#setlist'),
  items: $('#setlist-items'),
  empty: $('#setlist-empty'),
  count: $('#setlist-count'),
  edit: $('#setlist-edit'),
  start: $('#setlist-start'),
};

/** "Editar" mostra subir/descer/remover; fora dele a lista fica limpa (e sem toque acidental no show). */
function setEditing(on) {
  setlistEl.section.classList.toggle('is-editing', on);
  setlistEl.edit.setAttribute('aria-pressed', String(on));
  setlistEl.edit.textContent = on ? 'Concluir' : 'Editar';
}
setlistEl.edit.addEventListener('click', () => {
  const on = setlistEl.edit.getAttribute('aria-pressed') !== 'true';
  setEditing(on);
  announce(on ? 'Editando o repertório: use subir, descer e remover.' : 'Edição concluída.');
});
// "Começar o show": abre a 1ª música do repertório.
setlistEl.start.addEventListener('click', () => {
  const first = repertoire.list()[0];
  if (first) openEntry(first.key);
});
const removeTimers = new Map();

const ICONS = {
  up: '<svg viewBox="0 0 24 24" aria-hidden="true" focusable="false"><path d="M12 5.2 19.4 12.6 18 14l-5-5v10.8h-2V9l-5 5-1.4-1.4L12 5.2Z" fill="currentColor"/></svg>',
  down: '<svg viewBox="0 0 24 24" aria-hidden="true" focusable="false"><path d="M12 18.8 4.6 11.4 6 10l5 5V4.2h2V15l5-5 1.4 1.4-7.4 7.4Z" fill="currentColor"/></svg>',
  remove: '<svg viewBox="0 0 24 24" aria-hidden="true" focusable="false"><path d="M9 3h6l1 1h4v2H4V4h4l1-1Zm-3 5h12l-1 13H7L6 8Zm3 2v9h2v-9H9Zm4 0v9h2v-9h-2Z" fill="currentColor"/></svg>',
};

function makeButton(className, role, label, html, text) {
  const b = document.createElement('button');
  b.type = 'button';
  b.className = className;
  b.dataset.role = role;
  b.setAttribute('aria-label', label);
  b.innerHTML = html; // ícones fixos do próprio app
  if (text) {
    const span = document.createElement('span');
    span.className = 'set-btn-text';
    span.textContent = text;
    b.append(span);
  }
  return b;
}

/** Desenha a lista "Meu repertório" (na ordem do show). */
function renderSetlist() {
  const list = repertoire.list();
  const active = document.activeElement;
  const focusKey = active?.closest?.('.set-item')?.dataset.key;
  const focusRole = active?.dataset?.role;

  setlistEl.items.textContent = '';
  setlistEl.empty.hidden = list.length > 0;
  setlistEl.count.textContent = list.length === 0 ? '' : list.length === 1 ? '1 música' : `${list.length} músicas`;
  setlistEl.edit.hidden = list.length === 0;
  setlistEl.start.hidden = list.length === 0;
  if (list.length === 0) setEditing(false);

  list.forEach((entry, i) => {
    const li = document.createElement('li');
    li.className = 'set-item';
    li.dataset.key = entry.key;

    const open = document.createElement('button');
    open.type = 'button';
    open.className = 'set-open';
    open.dataset.role = 'open';
    const num = document.createElement('span');
    num.className = 'set-num';
    num.setAttribute('aria-hidden', 'true');
    num.textContent = String(i + 1);
    const text = document.createElement('span');
    text.className = 'set-text';
    const title = document.createElement('span');
    title.className = 'set-title';
    title.textContent = entry.title;
    const sub = document.createElement('span');
    sub.className = 'set-sub';
    const kind = entry.source === 'colada' ? 'colada' : entry.syncedLyrics ? 'sincronizada' : 'só texto';
    const parts = [entry.artist, kind];
    if (entry.offset) parts.push(`sincronia ${formatOffset(entry.offset)}`);
    if (entry.mode === 'scroll' && entry.syncedLyrics) parts.push('rolagem livre');
    sub.textContent = parts.filter(Boolean).join(' · ');
    text.append(title, sub);
    const chevron = document.createElementNS('http://www.w3.org/2000/svg', 'svg');
    chevron.setAttribute('viewBox', '0 0 24 24');
    chevron.setAttribute('aria-hidden', 'true');
    chevron.classList.add('set-chevron');
    chevron.innerHTML = '<path d="M8.6 19.4 16 12 8.6 4.6 10 3.2l8.8 8.8-8.8 8.8-1.4-1.4Z" fill="currentColor"/>';
    open.append(num, text, chevron);
    open.addEventListener('click', () => openEntry(entry.key));

    const actions = document.createElement('div');
    actions.className = 'set-actions';
    const up = makeButton('ctrl', 'up', `Subir “${entry.title}” no repertório`, ICONS.up);
    up.disabled = i === 0;
    up.addEventListener('click', () => repertoire.move(entry.key, -1));
    const down = makeButton('ctrl', 'down', `Descer “${entry.title}” no repertório`, ICONS.down);
    down.disabled = i === list.length - 1;
    down.addEventListener('click', () => repertoire.move(entry.key, 1));
    const remove = makeButton('ctrl set-remove', 'remove', `Remover “${entry.title}” do repertório`, ICONS.remove, 'Remover');
    remove.addEventListener('click', () => confirmRemove(entry, remove));
    actions.append(up, down, remove);

    li.append(open, actions);
    setlistEl.items.append(li);
  });

  // Depois de subir/descer, o foco continua no mesmo botão da mesma música.
  if (focusKey && focusRole) {
    const li = [...setlistEl.items.children].find((n) => n.dataset.key === focusKey);
    const target = li?.querySelector(`[data-role="${focusRole}"]:not([disabled])`) ?? li?.querySelector('[data-role="open"]');
    target?.focus();
  }
}

/** Remover pede um segundo toque (evita apagar sem querer no meio do show). */
function confirmRemove(entry, button) {
  if (button.dataset.confirm === 'true') {
    clearTimeout(removeTimers.get(entry.key));
    removeTimers.delete(entry.key);
    if (repertoire.remove(entry.key)) {
      toast(`“${entry.title}” saiu do repertório.`);
      const first = setlistEl.items.querySelector('[data-role="open"]');
      if (first) first.focus();
      else search.focus();
    }
    return;
  }
  button.dataset.confirm = 'true';
  button.querySelector('.set-btn-text').textContent = 'Confirmar';
  button.setAttribute('aria-label', `Confirmar: remover “${entry.title}” do repertório`);
  announce('Toque de novo para confirmar a remoção.');
  removeTimers.set(
    entry.key,
    setTimeout(() => {
      button.dataset.confirm = 'false';
      button.querySelector('.set-btn-text').textContent = 'Remover';
      button.setAttribute('aria-label', `Remover “${entry.title}” do repertório`);
    }, 4000),
  );
}

repertoire.subscribe(() => {
  renderSetlist();
  search.refreshSaved();
  updateSongButtons();
});
// Outra aba mexeu no repertório: atualiza esta também.
window.addEventListener('storage', (e) => {
  if (e.key === REPERTOIRE_KEY) repertoire.reload();
});
renderSetlist();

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

/** "Bom dia / Boa tarde / Boa noite, Amanda" conforme a hora do aparelho. */
function greet() {
  const h = new Date().getHours();
  const part = h >= 5 && h < 12 ? 'Bom dia' : h >= 12 && h < 18 ? 'Boa tarde' : 'Boa noite';
  $('#greeting').textContent = `${part}, ${ARTIST.firstName}`;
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
      views.search.hidden = false;
      document.title = `${ARTIST.name} · Letra Palco`;
      $('#estrada-title').scrollIntoView?.({ block: 'center' });
      $('#go-shows').focus({ preventScroll: true });
    }
    return;
  }
  const { estrada } = await estradaReady;
  if (!isAreaHash() || !views.stage.hidden) return;
  const wasHidden = views.area.hidden;
  views.search.hidden = true;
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
    else if (location.hash) history.replaceState(null, '', location.pathname + location.search);
    return;
  }
  history.replaceState(null, '', location.pathname + location.search);
  // Está no repertório? Abre a cópia do aparelho, sem depender da internet.
  if (repertoire.has(keyForLrclib(m[1])) && openEntry(keyForLrclib(m[1]))) return;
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

openFromHash();

// Se alguém trocar o endereço à mão (ou colar um link) com o site já aberto.
window.addEventListener('hashchange', () => {
  routeArea();
  const m = /^#\/musica\/(\d+)$/.exec(location.hash);
  if (!m) return;
  if (!views.stage.hidden && String(currentSong?.id) === m[1]) return; // já está aberta
  openFromHash();
});

// Exposto só para os testes automáticos e para diagnóstico no console.
window.__letraPalco = { stage, settings, api, repertoire, estradaReady };
