/**
 * licenca-ui.js — Telas do acesso (edição padrão):
 *   - janela "Ativar código" (trava o app quando o teste acaba ou a assinatura vence);
 *   - aviso na tela inicial durante o teste grátis ou perto de vencer;
 *   - linha no rodapé com o código ativo e "Trocar código".
 */
import { $, toast } from './ui.js';
import { h, btn, fill, plural } from './dom.js';
import { icon } from './icons.js';

const ERRORS = {
  formato: 'O código tem 16 letras e números, assim: K7QM-3XRA-9PZD-4HTW.',
  'nao-existe': 'Esse código não existe. Confira as letras e os números.',
  cancelado: 'Esse código foi cancelado.',
  offline: 'Sem internet. Conecte para ativar; depois o app funciona sem internet.',
  rede: 'Não consegui falar com o servidor. Tente de novo em instantes.',
};

const date = (t) => new Date(t).toLocaleDateString('pt-BR', { day: '2-digit', month: '2-digit' });

/**
 * @param {object} o
 * @param {ReturnType<import('./licenca.js').createLicense>} o.license
 * @param {object} o.edition       EDITION (buyUrl, whatsapp, maxDevices, offlineDays)
 * @param {() => boolean} o.canInterrupt  pode abrir a janela agora? (não no meio do palco)
 */
export function setupLicenseUI({ license, edition, canInterrupt = () => true }) {
  const dialog = h('dialog', { id: 'licenca-dialog', class: 'dialog licenca-dialog', 'aria-labelledby': 'licenca-titulo' });
  document.body.append(dialog);
  let locked = false;
  let pendingLock = false;

  // Travado: Esc não fecha.
  dialog.addEventListener('cancel', (e) => {
    if (locked) e.preventDefault();
  });

  function contactLinks() {
    const links = [];
    if (edition.buyUrl) links.push(h('a', { class: 'btn btn-secondary', href: edition.buyUrl, target: '_blank', rel: 'noopener' }, icon('star'), 'Assinar o Letra Palco'));
    if (edition.whatsapp) {
      const text = encodeURIComponent('Oi! Quero assinar o Letra Palco.');
      links.push(h('a', { class: 'btn btn-quiet', href: `https://wa.me/${edition.whatsapp}?text=${text}`, target: '_blank', rel: 'noopener' }, 'Falar no WhatsApp'));
    }
    return links;
  }

  function texts(st) {
    switch (st.kind) {
      case 'bloqueada':
        return ['Seu teste grátis acabou', 'Para continuar, digite seu código de acesso. Suas músicas e repertórios continuam guardados neste aparelho.'];
      case 'vencida':
        return st.reason === 'cancelado'
          ? ['Seu acesso foi encerrado', 'Para voltar a usar, renove a assinatura e digite o código. Suas músicas continuam guardadas neste aparelho.']
          : ['Sua assinatura venceu', 'Para continuar, renove a assinatura. Suas músicas continuam guardadas neste aparelho.'];
      case 'conferir':
        return ['Conecte na internet um instante', `Faz mais de ${edition.offlineDays || 30} dias que o app não confere sua assinatura. Conecte e toque em Conferir; depois ele volta a funcionar sem internet.`];
      default:
        return ['Ativar o Letra Palco', 'Digite o código de acesso que você recebeu.'];
    }
  }

  /** Abre a janela. lock = travada (sem "Agora não"). */
  function open({ lock = false } = {}) {
    const st = license.status();
    locked = lock;
    const [title, intro] = texts(st);
    const input = h('input', {
      id: 'licenca-codigo',
      type: 'text',
      autocomplete: 'off',
      autocapitalize: 'characters',
      spellcheck: 'false',
      inputmode: 'text',
      placeholder: 'XXXX-XXXX-XXXX-XXXX',
      'aria-describedby': 'licenca-erro',
      class: 'licenca-input',
    });
    const error = h('p', { id: 'licenca-erro', class: 'field-error', 'aria-live': 'assertive' });
    const submit = h('button', { type: 'submit', class: 'btn btn-primary' }, 'Ativar');
    const form = h(
      'form',
      { class: 'dialog-body licenca-form', novalidate: true },
      h('span', { class: 'record record--licenca', 'aria-hidden': 'true' }, h('span', { class: 'record-shine' }), h('span', { class: 'record-label' }, icon('microfone'))),
      h('h2', { id: 'licenca-titulo', text: title }),
      h('p', { class: 'hint', text: intro }),
      h('label', { htmlFor: 'licenca-codigo', text: 'Código de acesso' }),
      input,
      error,
      h(
        'div',
        { class: 'dialog-actions' },
        locked ? null : btn({ label: 'Agora não', className: 'btn btn-secondary', onclick: () => dialog.close() }),
        st.kind === 'conferir' ? btn({ label: 'Conferir', className: 'btn btn-secondary', onclick: () => recheck(error) }) : null,
        submit,
      ),
      contactLinks().length ? h('div', { class: 'licenca-contato' }, h('p', { class: 'hint', text: 'Ainda não tem código?' }), ...contactLinks()) : null,
    );
    form.addEventListener('submit', async (e) => {
      e.preventDefault();
      error.textContent = '';
      submit.disabled = true;
      submit.textContent = 'Ativando…';
      const r = await license.activate(input.value);
      submit.disabled = false;
      submit.textContent = 'Ativar';
      if (!r.ok) {
        error.textContent = r.error === 'aparelhos' ? `Esse código já está em uso em ${r.max || edition.maxDevices || 3} aparelhos, o máximo. Peça para liberar um aparelho.` : ERRORS[r.error] || ERRORS.rede;
        input.focus();
        return;
      }
      if (!license.allowed()) {
        error.textContent = 'Esse código está vencido. Renove a assinatura para continuar.';
        return;
      }
      locked = false;
      dialog.close();
      toast('Pronto! Letra Palco ativado neste aparelho.', 3500);
    });
    fill(dialog, form);
    if (!dialog.open) dialog.showModal();
    input.focus();
  }

  async function recheck(error) {
    error.textContent = '';
    const r = await license.refresh({ force: true });
    if (license.allowed()) {
      locked = false;
      dialog.close();
      toast('Assinatura conferida. Tudo certo!');
    } else {
      error.textContent = r === 'offline' ? ERRORS.offline : r === 'revogado' ? ERRORS.cancelado : ERRORS.rede;
    }
  }

  /* --------------------------------------------- aviso e rodapé */

  function banner() {
    const home = $('.home');
    if (!home) return;
    let el = $('#licenca-aviso');
    if (!el) {
      el = h('div', { id: 'licenca-aviso', class: 'licenca-aviso', role: 'status' });
      home.prepend(el);
    }
    const st = license.status();
    let text = null;
    if (st.kind === 'teste') text = st.daysLeft <= 1 ? 'Teste grátis: hoje é o último dia.' : `Teste grátis: faltam ${plural(st.daysLeft, 'dia', 'dias')}.`;
    else if (st.kind === 'tolerancia') text = `Sua assinatura venceu em ${date(st.until)}. O app continua funcionando por ${plural(st.daysLeft, 'dia', 'dias')}.`;
    else if (st.kind === 'ativa' && st.daysLeft !== undefined && st.daysLeft <= 5) text = `Sua assinatura vence em ${plural(st.daysLeft, 'dia', 'dias')} (${date(st.until)}).`;
    el.hidden = !text;
    if (!text) return;
    fill(el, icon(st.kind === 'teste' ? 'star' : 'timer'), h('span', { class: 'licenca-aviso-texto', text }), btn({ label: 'Ativar código', className: 'btn btn-quiet btn-sm', onclick: () => open() }));
  }

  function footer() {
    const el = $('#licenca-rodape');
    if (!el) return;
    const code = license.code;
    const st = license.status();
    el.hidden = !code || !['ativa', 'tolerancia'].includes(st.kind);
    if (el.hidden) return;
    fill(el, `Acesso ativo neste aparelho (código terminado em ${code.slice(-4)}). `, btn({ label: 'Trocar código', className: 'link-btn', onclick: () => open() }));
  }

  function update() {
    banner();
    footer();
    if (!license.allowed()) {
      if (canInterrupt()) open({ lock: true });
      else pendingLock = true;
    }
  }

  license.subscribe(update);

  /** Confere no servidor (ao abrir e quando a internet volta). */
  async function refresh() {
    await license.refresh();
    update();
  }
  window.addEventListener('online', refresh);

  update();
  refresh();

  return {
    open,
    update,
    /** Chamado quando o app volta para uma tela em que pode travar (saiu do palco). */
    resume() {
      if (pendingLock && !license.allowed()) {
        pendingLock = false;
        open({ lock: true });
      }
    },
  };
}
