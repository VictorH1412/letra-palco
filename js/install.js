/**
 * install.js — Botão "Instalar app".
 *
 * Depois de instalado, o Letra Palco ganha um ícone na tela inicial do tablet:
 * um toque e ele abre direto em tela cheia, sem barra do navegador e sem internet.
 *
 * - Android / Chrome / Edge: o navegador avisa que dá para instalar
 *   (evento beforeinstallprompt) e o botão abre a janela de instalação.
 * - iPad / iPhone: a Apple não deixa um site abrir essa janela, então o cartão
 *   mostra os 2 toques no menu Compartilhar.
 * - Já aberto como app (pelo ícone): o cartão não aparece.
 */

const DISMISS_KEY = 'letra-palco:instalar-dispensado';
const DISMISS_DAYS = 30;

/** Está aberto como app instalado (pelo ícone)? */
export function isInstalledApp(win = window) {
  const mm = (q) => typeof win.matchMedia === 'function' && win.matchMedia(q).matches;
  return mm('(display-mode: fullscreen)') || mm('(display-mode: standalone)') || win.navigator.standalone === true;
}

/** iPhone ou iPad (o iPad novo se apresenta como "Mac" com tela de toque). */
export function isAppleMobile(nav = navigator) {
  return /iPad|iPhone|iPod/.test(nav.userAgent) || (/Macintosh/.test(nav.userAgent) && nav.maxTouchPoints > 1);
}

function dismissedRecently() {
  try {
    const at = Number(localStorage.getItem(DISMISS_KEY));
    return Number.isFinite(at) && at > 0 && Date.now() - at < DISMISS_DAYS * 864e5;
  } catch {
    return false;
  }
}

/**
 * @param {object} el { card, installBtn, appleSteps, androidHint, dismissBtn }
 * @param {{toast:(msg:string, ms?:number)=>void}} ui
 */
export function setupInstall(el, ui) {
  let deferred = null; // evento guardado para abrir a janela de instalação depois

  function hide() {
    el.card.hidden = true;
  }

  function show(kind) {
    if (isInstalledApp() || dismissedRecently()) return;
    el.installBtn.hidden = kind !== 'prompt';
    el.appleSteps.hidden = kind !== 'apple';
    el.card.hidden = false;
  }

  // Android, Chrome, Edge...: o navegador diz que o site pode ser instalado.
  window.addEventListener('beforeinstallprompt', (event) => {
    event.preventDefault(); // não mostra a faixa padrão; usamos o nosso botão
    deferred = event;
    show('prompt');
  });

  el.installBtn.addEventListener('click', async () => {
    if (!deferred) return;
    const event = deferred;
    deferred = null;
    try {
      await event.prompt();
      const choice = await event.userChoice;
      if (choice?.outcome === 'accepted') hide();
    } catch {
      ui.toast('Não deu para instalar agora. Use o menu do navegador: Instalar app.', 4000);
    }
  });

  window.addEventListener('appinstalled', () => {
    deferred = null;
    hide();
    ui.toast('App instalado! Agora é só tocar no ícone Letra Palco na tela inicial.', 5000);
  });

  el.dismissBtn.addEventListener('click', () => {
    try {
      localStorage.setItem(DISMISS_KEY, String(Date.now()));
    } catch {
      /* sem armazenamento: só esconde nesta visita */
    }
    hide();
  });

  // iPad / iPhone no navegador: mostra o passo a passo.
  if (isAppleMobile()) show('apple');

  return {
    get canPrompt() {
      return deferred !== null;
    },
  };
}
