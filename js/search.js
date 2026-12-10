/**
 * search.js — Tela de busca: resultado enquanto digita (espera 300 ms),
 * estados de carregando / erro / "não encontrei" e navegação por teclado.
 */
import { formatTime } from './lrc.js';

const DEBOUNCE_MS = 300;
const MIN_CHARS = 2;

/** Mensagem amigável para cada tipo de erro do cliente LRCLIB. */
export function errorMessage(error) {
  switch (error?.kind) {
    case 'busy':
      return 'O LRCLIB está ocupado agora. Espere alguns segundos e tente de novo.';
    case 'network':
      return 'Não consegui falar com o LRCLIB. Confira a internet e tente de novo.';
    case 'not-found':
      return 'Essa letra não está mais disponível. Escolha outra versão.';
    default:
      return 'Algo deu errado ao buscar. Tente de novo.';
  }
}

const SYNC_ICON =
  '<svg viewBox="0 0 24 24" aria-hidden="true" focusable="false"><path d="M12 2a10 10 0 1 1 0 20 10 10 0 0 1 0-20Zm0 2a8 8 0 1 0 0 16 8 8 0 0 0 0-16Zm1 3v4.6l3.5 2-1 1.8L11 12.8V7h2Z" fill="currentColor"/></svg>';

/**
 * @param {object} opts
 * @param {ReturnType<import('./api.js').createLrclibClient>} opts.api
 * @param {object} opts.el elementos da tela de busca
 * @param {(track:object, button:HTMLButtonElement)=>void} opts.onPick
 * @param {(track:object, button:HTMLButtonElement)=>void} opts.onSave salvar no repertório
 * @param {(track:object)=>boolean} opts.isSaved
 */
export function createSearch({ api, el, onPick, onSave, isSaved }) {
  let timer = 0;
  let controller = null;
  let lastQuery = '';
  let lastList = [];

  function setStatus(text, kind = '') {
    el.status.textContent = text;
    el.status.classList.toggle('is-loading', kind === 'loading');
    el.status.classList.toggle('is-error', kind === 'error');
  }

  function clearResults() {
    el.results.textContent = '';
  }

  function setManualProminent(on) {
    el.manualEntry.classList.toggle('is-prominent', on);
  }

  function cancelPending() {
    clearTimeout(timer);
    controller?.abort();
    controller = null;
  }

  function schedule() {
    clearTimeout(timer);
    const q = el.input.value.trim();
    el.clear.hidden = el.input.value === '';
    if (q.length < MIN_CHARS) {
      cancelPending();
      clearResults();
      el.retry.hidden = true;
      setManualProminent(false);
      setStatus(q.length ? 'Digite pelo menos 2 letras.' : '');
      return;
    }
    timer = setTimeout(() => run(q), DEBOUNCE_MS);
  }

  async function run(q) {
    cancelPending();
    lastQuery = q;
    el.retry.hidden = true;
    setManualProminent(false);
    // Sem internet não adianta tentar: avisa na hora e aponta para o repertório.
    if (typeof navigator !== 'undefined' && navigator.onLine === false) {
      clearResults();
      setStatus('Sem internet agora. Abra uma música do seu repertório, logo abaixo.', 'error');
      el.retry.hidden = false;
      return;
    }
    controller = new AbortController();
    const { signal } = controller;
    setStatus('Buscando…', 'loading');
    el.results.setAttribute('aria-busy', 'true');
    try {
      const list = await api.search(q, { signal });
      if (signal.aborted) return;
      render(list, q);
    } catch (error) {
      if (error?.name === 'AbortError') return;
      clearResults();
      setStatus(errorMessage(error), 'error');
      el.retry.hidden = false;
      setManualProminent(true);
    } finally {
      if (!signal.aborted) el.results.removeAttribute('aria-busy');
    }
  }

  function render(list, q) {
    clearResults();
    lastList = list;
    if (list.length === 0) {
      setStatus(`Não encontrei “${q}”. Tente só o nome da música, confira a grafia ou cole a letra.`);
      setManualProminent(true);
      return;
    }
    const syncedCount = list.filter((t) => t.hasSynced).length;
    const total = list.length === 1 ? '1 resultado' : `${list.length} resultados`;
    const synced =
      syncedCount === 0 ? 'nenhum com tempos' : syncedCount === 1 ? '1 sincronizado' : `${syncedCount} sincronizados`;
    setStatus(`${total} · ${synced}`);
    setManualProminent(syncedCount === 0 && !list.some((t) => t.hasPlain));

    const frag = document.createDocumentFragment();
    for (const track of list) frag.append(renderItem(track));
    el.results.append(frag);
  }

  function renderItem(track) {
    const li = document.createElement('li');
    li.className = 'result-row';
    const btn = document.createElement('button');
    btn.type = 'button';
    btn.className = 'result';
    btn.dataset.id = String(track.id);

    const main = document.createElement('span');
    main.className = 'result-main';
    const title = document.createElement('span');
    title.className = 'result-title';
    title.textContent = track.title.replace(/\s{2,}/g, ' ');
    const artist = document.createElement('span');
    artist.className = 'result-artist';
    artist.textContent = [track.artist, track.album].filter(Boolean).join(' · ') || 'Artista desconhecido';
    main.append(title, artist);

    const meta = document.createElement('span');
    meta.className = 'result-meta';
    const badge = document.createElement('span');
    if (track.instrumental) {
      badge.className = 'badge badge-none';
      badge.textContent = 'instrumental';
      btn.setAttribute('aria-disabled', 'true');
    } else if (track.hasSynced) {
      badge.className = 'badge badge-synced';
      badge.innerHTML = SYNC_ICON; // ícone fixo, sem dados de fora
      badge.append('sincronizada');
    } else if (track.hasPlain) {
      badge.className = 'badge badge-plain';
      badge.textContent = 'só texto';
    } else {
      badge.className = 'badge badge-none';
      badge.textContent = 'sem letra';
      btn.setAttribute('aria-disabled', 'true');
    }
    meta.append(badge);
    if (track.duration) {
      const d = document.createElement('span');
      d.className = 'result-duration';
      d.textContent = formatTime(track.duration);
      meta.append(d);
    }

    btn.append(main, meta);
    btn.addEventListener('click', () => {
      if (btn.getAttribute('aria-disabled') === 'true') {
        setStatus(track.instrumental ? 'Essa versão é instrumental, sem letra. Escolha outra.' : 'Essa versão não tem letra. Escolha outra.', 'error');
        return;
      }
      onPick(track, btn);
    });
    li.append(btn);

    // Botão "Salvar" (repertório para usar sem internet)
    if (btn.getAttribute('aria-disabled') !== 'true') {
      const save = document.createElement('button');
      save.type = 'button';
      save.className = 'ctrl result-save';
      save.dataset.id = String(track.id);
      markSaveButton(save, track, isSaved(track));
      save.addEventListener('click', () => onSave(track, save));
      li.append(save);
    }
    return li;
  }

  /** Atualiza o botão Salvar de um resultado. */
  function markSaveButton(button, track, saved) {
    button.dataset.saved = String(saved);
    button.textContent = '';
    const icon = document.createElement('span');
    icon.setAttribute('aria-hidden', 'true');
    icon.textContent = saved ? '✓' : '+';
    const label = document.createElement('span');
    label.textContent = saved ? 'Salva' : 'Salvar';
    button.append(icon, label);
    button.setAttribute('aria-label', `${saved ? 'Salva' : 'Salvar'} no repertório: ${track.title}, ${track.artist}`);
  }

  /* --------------------------- teclado na busca --------------------------- */

  function resultButtons() {
    return [...el.results.querySelectorAll('.result')];
  }

  el.input.addEventListener('input', schedule);

  el.input.addEventListener('keydown', (e) => {
    if (e.key === 'ArrowDown') {
      const first = resultButtons()[0];
      if (first) {
        e.preventDefault();
        first.focus();
      }
    }
  });

  el.results.addEventListener('keydown', (e) => {
    const buttons = resultButtons();
    const i = buttons.indexOf(document.activeElement);
    if (i === -1) return;
    if (e.key === 'ArrowDown') {
      e.preventDefault();
      buttons[Math.min(i + 1, buttons.length - 1)].focus();
    } else if (e.key === 'ArrowUp') {
      e.preventDefault();
      if (i === 0) el.input.focus();
      else buttons[i - 1].focus();
    } else if (e.key === 'Home') {
      e.preventDefault();
      buttons[0].focus();
    } else if (e.key === 'End') {
      e.preventDefault();
      buttons[buttons.length - 1].focus();
    } else if (e.key === 'Escape') {
      el.input.focus();
    }
  });

  el.form.addEventListener('submit', (e) => {
    e.preventDefault();
    const q = el.input.value.trim();
    if (q.length >= MIN_CHARS) {
      clearTimeout(timer);
      run(q);
    }
  });

  el.clear.addEventListener('click', () => {
    el.input.value = '';
    schedule();
    el.input.focus();
  });

  el.retry.addEventListener('click', () => {
    if (lastQuery) run(lastQuery);
  });

  return {
    setStatus,
    markSaveButton,
    /** Atualiza os botões Salvar depois que o repertório mudar. */
    refreshSaved() {
      for (const b of el.results.querySelectorAll('.result-save')) {
        const t = lastList.find((x) => String(x.id) === b.dataset.id);
        if (t) markSaveButton(b, t, isSaved(t));
      }
    },
    get query() {
      return el.input.value.trim();
    },
    focus() {
      el.input.focus();
    },
  };
}
