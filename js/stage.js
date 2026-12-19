/**
 * stage.js — O "modo palco": desenha a letra, controla o cronômetro e a rolagem.
 *
 * Dois jeitos de a letra andar:
 *  - 'synced' (no tempo da gravação): um cronômetro diz qual linha está valendo.
 *    Como o site não toca áudio, a cantora aperta Iniciar quando a música começa.
 *    Se ela canta mais rápido (ou mais devagar) que a gravação, a letra anda em
 *    outra velocidade (1,25×, 0,9×...), guardada em cada música.
 *  - 'scroll' (rolagem livre): a letra sobe sozinha numa velocidade ajustável,
 *    e pode ser arrastada à mão a qualquer momento. Usado para letras sem tempos.
 *
 * A linha atual fica numa "linha-guia" a 38% da altura da tela, para sobrar
 * espaço para enxergar as próximas.
 */
import { findCurrentIndex, formatTime, formatOffset, wordTimings, wordsReached } from './lrc.js';
import { createClock, normalizeRate } from './velocidade.js';

const ANCHOR = 0.38; // posição da linha atual (fração da altura da área da letra)
const TWEEN_MS = 480; // duração da rolagem suave
const FOLLOW_RESUME_MS = 4000; // depois de rolar à mão, volta a seguir a letra sozinho
const MAX_OFFSET = 60; // limite do ajuste de sincronia (segundos)

const easeOutCubic = (p) => 1 - (1 - p) ** 3;

/**
 * @param {object} el elementos da página
 * @param {object} hooks { announce(msg), reducedMotion(): boolean, wordMode(): boolean, onStart(), getSpeed(), setSpeed(n),
 *   onOffsetChange(s), onModeChange(mode), onRateChange(rate) }
 */
export function createStage(el, hooks) {
  const s = {
    active: false,
    song: null,
    mode: 'synced',
    lines: [], // linhas sincronizadas [{time,text}]
    items: [], // o que está desenhado na tela
    lineEls: [],
    words: [], // tempos de cada palavra, por linha (modo sincronizado)
    wordEls: [], // <span> de cada palavra, por linha
    wordLine: -1, // linha com palavras acesas agora
    wordCount: -1, // quantas palavras estão acesas nela
    tops: [], // posição (px) do topo de cada linha, para a rolagem livre
    current: -2,
    // cronômetro (com a velocidade da letra)
    clock: createClock(),
    offset: 0,
    started: false,
    // rolagem livre
    scrolling: false,
    pos: 0,
    lastWritten: null,
    touching: false,
    // seguir a linha atual
    followPausedUntil: 0,
    tween: null,
    raf: 0,
    lastFrame: 0,
    // cache de textos da interface (evita mexer no DOM à toa)
    ui: { clock: '', next: null, progress: -1 },
  };

  /* ------------------------------ cronômetro ------------------------------ */

  const isRunning = () => s.clock.running;
  const lyricTime = () => s.clock.time() + s.offset;

  function seekLyricTime(t) {
    s.clock.seek(t - s.offset);
  }

  /* -------------------------------- desenho ------------------------------- */

  function render() {
    const list = el.list;
    list.textContent = '';
    const synced = s.mode === 'synced';
    list.classList.toggle('is-plain', !synced);
    list.classList.toggle('word-mode', synced && hooks.wordMode());
    s.words = synced ? s.lines.map((_, i) => wordTimings(s.lines, i)) : [];
    s.wordEls = [];
    s.wordLine = -1;
    s.wordCount = -1;

    s.items = synced
      ? s.lines.map((l) => ({ text: l.text, stanzaStart: false, isBreak: l.text === '' }))
      : s.song.plain.map((l) => ({ text: l.text, stanzaStart: l.stanzaStart, isBreak: false }));

    const frag = document.createDocumentFragment();
    s.lineEls = s.items.map((item, i) => {
      const li = document.createElement('li');
      li.className = 'line';
      li.dataset.index = String(i);
      if (item.stanzaStart) li.classList.add('stanza-start');
      if (item.isBreak) {
        li.classList.add('is-break');
        const note = document.createElement('span');
        note.setAttribute('aria-hidden', 'true');
        note.textContent = '♪';
        const label = document.createElement('span');
        label.className = 'sr-only';
        label.textContent = 'Pausa instrumental';
        li.append(note, label);
      } else if (synced) {
        // Cada palavra num <span>, para a animação "palavra por palavra".
        const spans = s.words[i].map((w, k) => {
          const span = document.createElement('span');
          span.className = 'w';
          span.textContent = w.text;
          if (k > 0) li.append(' ');
          li.append(span);
          return span;
        });
        s.wordEls[i] = spans;
      } else {
        li.textContent = item.text;
      }
      frag.append(li);
      return li;
    });
    list.append(frag);
    s.current = -2;
  }

  /* ------------------------- palavra por palavra ------------------------- */

  function clearWords() {
    for (const span of s.wordEls[s.wordLine] ?? []) span.classList.remove('is-sung');
    s.wordLine = -1;
    s.wordCount = -1;
  }

  /** Acende as palavras da linha atual que já foram cantadas no tempo t. */
  function updateWords(idx, t) {
    if (s.mode !== 'synced' || !hooks.wordMode()) {
      if (s.wordLine !== -1) clearWords();
      return;
    }
    if (idx !== s.wordLine) {
      clearWords();
      s.wordLine = idx;
      s.wordCount = 0;
    }
    const spans = s.wordEls[idx];
    if (idx < 0 || !spans?.length) return;
    const n = wordsReached(s.words[idx], t);
    if (n === s.wordCount) return;
    for (let k = 0; k < spans.length; k++) spans[k].classList.toggle('is-sung', k < n);
    s.wordCount = n;
  }

  /** Marca a linha atual, as anteriores e as próximas. */
  function setCurrent(index) {
    if (index === s.current) return false;
    s.current = index;
    for (let i = 0; i < s.lineEls.length; i++) {
      const li = s.lineEls[i];
      li.classList.toggle('is-past', i < index);
      const isCur = i === index;
      li.classList.toggle('is-current', isCur);
      if (isCur) li.setAttribute('aria-current', 'true');
      else li.removeAttribute('aria-current');
    }
    return true;
  }

  /* ------------------------------ medidas -------------------------------- */

  function anchorY() {
    return el.viewport.clientHeight * ANCHOR;
  }

  /** Espaço antes da primeira e depois da última linha, para ambas chegarem à linha-guia. */
  function updatePadding() {
    const h = el.viewport.clientHeight;
    el.list.style.setProperty('--pad-top', `${Math.round(h * ANCHOR)}px`);
    el.list.style.setProperty('--pad-bottom', `${Math.round(h * (1 - ANCHOR))}px`);
  }

  function measure() {
    s.tops = s.lineEls.map((li) => li.offsetTop);
  }

  /**
   * Posição de rolagem que deixa a linha i centralizada na linha-guia.
   * Se a linha for alta demais (letra grande numa tela baixa), alinha pelo topo
   * para a primeira palavra nunca ficar escondida.
   */
  function targetForLine(i) {
    const li = s.lineEls[Math.max(0, Math.min(i, s.lineEls.length - 1))];
    if (!li) return 0;
    const centered = li.offsetTop + li.offsetHeight / 2 - anchorY();
    const topAligned = li.offsetTop - el.viewport.clientHeight * 0.08; // fora da faixa esmaecida do topo
    return Math.min(centered, topAligned);
  }

  function maxScroll() {
    return Math.max(0, el.viewport.scrollHeight - el.viewport.clientHeight);
  }

  /* ------------------------------- rolagem ------------------------------- */

  function writeScroll(y) {
    el.viewport.scrollTop = y;
    s.lastWritten = el.viewport.scrollTop;
  }

  function cancelTween() {
    s.tween = null;
  }

  function scrollToY(y, { instant = false } = {}) {
    const to = Math.max(0, Math.min(y, maxScroll()));
    if (instant || hooks.reducedMotion()) {
      cancelTween();
      writeScroll(to);
      if (s.mode === 'scroll') s.pos = el.viewport.scrollTop;
      return;
    }
    s.tween = { from: el.viewport.scrollTop, to, start: performance.now() };
    ensureLoop();
  }

  function stepTween(now) {
    if (!s.tween) return;
    const p = Math.min(1, (now - s.tween.start) / TWEEN_MS);
    writeScroll(s.tween.from + (s.tween.to - s.tween.from) * easeOutCubic(p));
    if (p >= 1) {
      s.tween = null;
      if (s.mode === 'scroll') s.pos = el.viewport.scrollTop;
    }
  }

  const following = () => s.followPausedUntil === 0;

  function pauseFollow() {
    cancelTween();
    // Com o cronômetro andando, volta sozinho depois de alguns segundos.
    s.followPausedUntil = isRunning() ? performance.now() + FOLLOW_RESUME_MS : Infinity;
    el.followBtn.hidden = false;
    ensureLoop();
  }

  function resumeFollow({ instant = false } = {}) {
    s.followPausedUntil = 0;
    el.followBtn.hidden = true;
    if (s.mode === 'synced') scrollToY(targetForLine(Math.max(0, s.current)), { instant });
  }

  /* --------------------------- laço de animação -------------------------- */

  function ensureLoop() {
    if (!s.raf && s.active) s.raf = requestAnimationFrame(loop);
  }

  function loop(now) {
    s.raf = 0;
    const dt = s.lastFrame ? Math.min(0.1, (now - s.lastFrame) / 1000) : 0;
    s.lastFrame = now;

    if (s.mode === 'synced') {
      syncedFrame();
      if (s.followPausedUntil && s.followPausedUntil !== Infinity && now > s.followPausedUntil) resumeFollow();
    } else {
      scrollFrame(dt);
    }
    stepTween(now);

    const keepGoing =
      isRunning() || s.scrolling || s.tween || (s.followPausedUntil && s.followPausedUntil !== Infinity);
    if (keepGoing && s.active) s.raf = requestAnimationFrame(loop);
    else s.lastFrame = 0;
  }

  /** Um quadro no modo sincronizado. */
  function syncedFrame() {
    const t = lyricTime();
    const idx = findCurrentIndex(s.lines, t);
    if (setCurrent(idx) && following()) scrollToY(targetForLine(Math.max(0, idx)));
    updateWords(idx, t);
    updateSyncedUi(t, idx);
  }

  function updateSyncedUi(t, idx) {
    const clock = formatTime(Math.max(0, t));
    if (clock !== s.ui.clock) {
      s.ui.clock = clock;
      el.clock.textContent = clock;
    }

    // "Começa em 12 s" na introdução e "Volta em 8 s" nas pausas instrumentais
    // (em segundos de verdade: em 1,25× a espera é menor).
    let next = null;
    const upcoming = idx + 1 < s.lines.length ? s.lines[idx + 1] : null;
    if (upcoming && (idx === -1 || s.lines[idx].text === '')) {
      const secs = Math.ceil((upcoming.time - t) / s.clock.rate - 1e-6);
      if (secs > 0) next = idx === -1 ? `Começa em ${secs} s` : `Volta em ${secs} s`;
    }
    if (next !== s.ui.next) {
      s.ui.next = next;
      el.nextIn.hidden = next === null;
      el.nextIn.textContent = next ?? '';
    }

    const total = s.song.duration || (s.lines.length ? s.lines[s.lines.length - 1].time + 5 : 0);
    const progress = total > 0 ? Math.min(1, Math.max(0, t / total)) : 0;
    if (Math.abs(progress - s.ui.progress) > 0.001) {
      s.ui.progress = progress;
      el.progressBar.style.width = `${(progress * 100).toFixed(2)}%`;
    }
  }

  /** Um quadro no modo de rolagem livre. */
  function scrollFrame(dt) {
    const vp = el.viewport;
    // Se a posição mudou sem ter sido o app, a cantora rolou à mão: adota a nova posição.
    if (!s.tween && s.lastWritten !== null && Math.abs(vp.scrollTop - s.lastWritten) > 1.5) {
      s.pos = vp.scrollTop;
      s.lastWritten = vp.scrollTop;
    }
    if (s.scrolling && !s.tween && !s.touching) {
      s.pos += pixelsPerSecond() * dt;
      const max = maxScroll();
      if (s.pos >= max) {
        s.pos = max;
        setScrolling(false);
        hooks.announce('Fim da letra.');
      }
      writeScroll(s.pos);
    }
    updatePlainHighlight();
  }

  /** Velocidade em "linhas da letra por minuto", convertida para pixels por segundo. */
  function pixelsPerSecond() {
    const n = s.lineEls.length;
    if (n === 0) return 0;
    const first = s.lineEls[0];
    const last = s.lineEls[n - 1];
    const avg = (last.offsetTop + last.offsetHeight - first.offsetTop) / n;
    return (hooks.getSpeed() / 60) * avg;
  }

  /** Na rolagem livre, a linha atual é a que está passando pela linha-guia. */
  function updatePlainHighlight() {
    if (s.tops.length === 0) return;
    const guide = el.viewport.scrollTop + anchorY();
    let lo = 0;
    let hi = s.tops.length - 1;
    let idx = 0;
    while (lo <= hi) {
      const mid = (lo + hi) >> 1;
      if (s.tops[mid] <= guide) {
        idx = mid;
        lo = mid + 1;
      } else hi = mid - 1;
    }
    if (idx === s.current) return;

    // A linha atual fica em negrito, o que pode mudar a altura das linhas.
    // Compensa a diferença para a letra não "pular".
    const li = s.lineEls[idx];
    const before = li.getBoundingClientRect().top;
    setCurrent(idx);
    const after = li.getBoundingClientRect().top;
    if (Math.abs(after - before) > 0.5) {
      s.pos = el.viewport.scrollTop + (after - before);
      writeScroll(s.pos);
    }
    measure();
  }

  /* ----------------------------- ações públicas ---------------------------- */

  function updatePlayButton() {
    const btn = s.mode === 'synced' ? el.playBtn : el.scrollBtn;
    const running = s.mode === 'synced' ? isRunning() : s.scrolling;
    btn.dataset.running = String(running);
    let label;
    if (s.mode === 'synced') label = running ? 'Pausar' : s.started ? 'Continuar' : 'Iniciar';
    else label = running ? 'Pausar' : 'Rolar';
    btn.querySelector('.play-label').textContent = label;
  }

  function setRunning(on) {
    if (on === isRunning()) return;
    if (on) {
      s.clock.start();
      s.started = true;
      resumeFollow();
      hooks.onStart?.();
    } else {
      s.clock.pause();
    }
    updatePlayButton();
    ensureLoop();
  }

  function setScrolling(on) {
    if (on === s.scrolling) return;
    s.scrolling = on;
    if (on) {
      s.pos = el.viewport.scrollTop;
      s.lastWritten = s.pos;
      hooks.onStart?.();
    }
    updatePlayButton();
    ensureLoop();
  }

  function updateOffsetUi() {
    el.syncOffset.textContent = formatOffset(s.offset);
  }

  function updateSpeedUi() {
    el.speedValue.textContent = `${hooks.getSpeed()} linhas/min`;
  }

  /** Vai para a linha i (tocar numa linha, ↑/↓). */
  function goToLine(i) {
    if (s.lineEls.length === 0) return;
    const index = Math.max(0, Math.min(i, s.lineEls.length - 1));
    if (s.mode === 'synced') {
      seekLyricTime(s.lines[index].time + 0.001);
      setCurrent(index);
      resumeFollow();
      updateWords(index, lyricTime());
      updateSyncedUi(lyricTime(), index);
    } else {
      scrollToY(targetForLine(index));
    }
    ensureLoop();
  }

  return {
    get mode() {
      return s.mode;
    },
    get running() {
      return s.mode === 'synced' ? isRunning() : s.scrolling;
    },
    /** Velocidade da letra sincronizada (1 = a da gravação). */
    get rate() {
      return s.clock.rate;
    },
    get hasSynced() {
      return s.lines.length > 0;
    },
    /** Ajuste de sincronia atual (segundos). */
    get offset() {
      return s.offset;
    },

    /**
     * Carrega uma música e prepara a tela (sem começar a contar).
     * Se a música veio do repertório, usa o ajuste de sincronia e o modo salvos com ela.
     */
    load(song) {
      s.song = song;
      s.lines = song.synced ?? [];
      s.offset = Number.isFinite(song.offset) ? Math.max(-MAX_OFFSET, Math.min(MAX_OFFSET, song.offset)) : 0;
      s.clock.reset();
      s.clock.setRate(normalizeRate(song.rate));
      s.active = true;
      this.setMode(s.lines.length && song.mode !== 'scroll' ? 'synced' : 'scroll', { silent: true });
      updateOffsetUi();
      updateSpeedUi();
    },

    /** Troca entre "no tempo da gravação" e "rolagem livre". */
    setMode(mode, { silent = false } = {}) {
      const next = mode === 'synced' && s.lines.length ? 'synced' : 'scroll';
      if (!silent) hooks.onModeChange?.(next);
      s.clock.reset();
      s.scrolling = false;
      s.started = false;
      s.followPausedUntil = 0;
      s.ui = { clock: '', next: null, progress: -1 };
      cancelTween();
      s.mode = next;
      el.transportSynced.hidden = next !== 'synced';
      el.transportScroll.hidden = next !== 'scroll';
      el.followBtn.hidden = true;
      render();
      this.relayout({ toStart: true });
      updatePlayButton();
    },

    /** Recalcula posições (mudou a fonte, o espaçamento, a tela girou...). */
    relayout({ toStart = false } = {}) {
      if (!s.active) return;
      updatePadding();
      measure();
      if (s.mode === 'synced') {
        if (toStart) {
          setCurrent(-1);
          updateSyncedUi(lyricTime(), -1);
        }
        if (following()) scrollToY(targetForLine(Math.max(0, s.current)), { instant: true });
      } else {
        const keep = toStart ? 0 : Math.max(0, s.current);
        if (toStart) s.current = -2;
        scrollToY(targetForLine(keep), { instant: true });
        s.pos = el.viewport.scrollTop;
        updatePlainHighlight();
      }
      measure();
    },

    togglePlay() {
      if (s.mode === 'synced') setRunning(!isRunning());
      else setScrolling(!s.scrolling);
      hooks.announce(this.running ? (s.mode === 'synced' ? 'Tocando.' : 'Rolando.') : 'Pausado.');
    },

    /** Volta ao começo e para (aguardando o próximo Iniciar). */
    restart() {
      if (s.mode === 'synced') {
        s.clock.reset();
        s.started = false;
        setCurrent(-1);
        clearWords();
        resumeFollow();
        updateSyncedUi(lyricTime(), -1);
        updatePlayButton();
        hooks.announce('Voltou ao começo. Aperte Iniciar quando a música começar.');
      } else {
        setScrolling(false);
        scrollToY(targetForLine(0));
        hooks.announce('Voltou ao começo da letra.');
      }
    },

    /** Ajuste fino: +0,5 s adianta a letra, −0,5 s atrasa. */
    nudge(delta) {
      if (s.mode !== 'synced') return;
      s.offset = Math.max(-MAX_OFFSET, Math.min(MAX_OFFSET, Math.round((s.offset + delta) * 100) / 100));
      updateOffsetUi();
      syncedFrame();
      ensureLoop();
      hooks.onOffsetChange?.(s.offset);
      hooks.announce(`Sincronia ${formatOffset(s.offset)}`);
    },

    /**
     * Velocidade da letra (1,25× quando ela canta mais rápido que a gravação).
     * Não pula a letra: continua do ponto atual, só que mais rápido ou mais devagar.
     */
    setRate(rate) {
      const next = normalizeRate(rate);
      if (next === s.clock.rate) return;
      s.clock.setRate(next);
      if (s.mode === 'synced') {
        updateSyncedUi(lyricTime(), s.current);
        ensureLoop();
      }
      hooks.onRateChange?.(next);
    },

    /** Linha anterior (−1) ou próxima (+1). */
    step(dir) {
      const from = s.current < 0 ? (dir > 0 ? -1 : 0) : s.current;
      goToLine(from + dir);
    },

    goToLine,

    /** Liga/desliga "palavra por palavra" sem perder a posição nem a sincronia. */
    setAnimation() {
      el.list.classList.toggle('word-mode', s.mode === 'synced' && hooks.wordMode());
      if (s.mode === 'synced') updateWords(s.current, lyricTime());
    },

    changeSpeed(dir) {
      hooks.setSpeed(hooks.getSpeed() + dir * 2);
      updateSpeedUi();
      hooks.announce(`Velocidade ${hooks.getSpeed()} linhas por minuto`);
    },

    resumeFollow: () => resumeFollow(),

    /** A cantora rolou à mão (roda do mouse, dedo, teclado). */
    userScrolled() {
      if (s.mode === 'synced') pauseFollow();
      else {
        cancelTween();
        ensureLoop();
      }
    },

    setTouching(on) {
      s.touching = on;
      if (!on && s.mode === 'scroll') {
        s.pos = el.viewport.scrollTop;
        s.lastWritten = s.pos;
      }
      ensureLoop();
    },

    /** Rolagem do navegador (inclusive à mão): atualiza o destaque na rolagem livre. */
    onScroll() {
      if (s.mode === 'scroll') ensureLoop();
    },

    /** Sai do modo palco. */
    unload() {
      s.active = false;
      s.clock.pause();
      s.scrolling = false;
      cancelTween();
      if (s.raf) cancelAnimationFrame(s.raf);
      s.raf = 0;
      s.lastFrame = 0;
      el.list.textContent = '';
      s.lineEls = [];
      s.tops = [];
    },

    /** Para testes e diagnóstico. */
    debug() {
      return {
        mode: s.mode,
        current: s.current,
        running: isRunning(),
        scrolling: s.scrolling,
        lyricTime: lyricTime(),
        offset: s.offset,
        rate: s.clock.rate,
        following: following(),
        speedPxPerSec: pixelsPerSecond(),
      };
    },
  };
}
