/**
 * nuvem-ui.js — Bloco "Cópia na nuvem" da tela inicial:
 * ligar a cópia automática (mostra o código uma vez), ver o código,
 * salvar agora e recuperar os dados com o código.
 */
import { $, toast, announce } from './ui.js';
import { h, btn, fill, plural, confirmAction } from './dom.js';
import { backupSummary } from './nuvem.js';

const when = (iso) => {
  if (!iso) return '';
  const d = new Date(iso);
  const today = new Date();
  const time = d.toLocaleTimeString('pt-BR', { hour: '2-digit', minute: '2-digit' });
  return d.toDateString() === today.toDateString() ? `hoje às ${time}` : `${d.toLocaleDateString('pt-BR')} às ${time}`;
};

/**
 * @param {object} o
 * @param {ReturnType<import('./nuvem.js').createCloud>} o.cloud
 * @param {(backup) => Promise<void>} o.apply troca os dados do aparelho pelos da cópia
 * @param {(fn: () => void) => void} o.onChange avisa quando os dados mudam
 */
export function setupCloudUI({ cloud, apply, onChange }) {
  const status = $('#nuvem-status');
  const btnOn = $('#nuvem-ligar');
  const btnCode = $('#nuvem-codigo');
  const btnNow = $('#nuvem-agora');
  const btnRestore = $('#nuvem-recuperar');
  const dialog = $('#nuvem-dialog');
  const body = dialog.querySelector('.nuvem-dialog-body');
  let last = 'idle';
  let restoring = false;

  // No endereço antigo (GitHub Pages) não existe a função da nuvem.
  const unsupported = /github\.io$/.test(location.hostname);

  function render() {
    const s = cloud.state;
    const on = Boolean(s.code);
    btnOn.hidden = on || unsupported;
    btnCode.hidden = !on;
    btnNow.hidden = !on || unsupported;
    btnRestore.hidden = unsupported;
    let text;
    if (unsupported) text = 'A cópia na nuvem funciona no endereço novo: amandalopes-oficial.netlify.app.';
    else if (!on) text = 'Desligada. Hoje os dados estão só neste aparelho: se o navegador for limpo, perde tudo.';
    else if (last === 'offline') text = `Ligada · sem internet agora; a cópia sai quando a conexão voltar.${s.lastSavedAt ? ` Última: ${when(s.lastSavedAt)}.` : ''}`;
    else if (last === 'error') text = `Ligada · não consegui salvar agora, vou tentar de novo.${s.lastSavedAt ? ` Última: ${when(s.lastSavedAt)}.` : ''}`;
    else if (s.lastSavedAt) text = `Ligada · tudo salvo na nuvem (última cópia ${when(s.lastSavedAt)}).`;
    else text = 'Ligada · fazendo a primeira cópia…';
    status.textContent = text;
    status.dataset.state = !on ? 'off' : last;
  }

  let timer = 0;
  async function saveNow({ force = false, quiet = true } = {}) {
    if (restoring || unsupported) return;
    clearTimeout(timer);
    const r = await cloud.save({ force });
    if (r !== 'same') last = r;
    render();
    if (!quiet) toast(r === 'saved' || r === 'same' ? 'Tudo salvo na nuvem.' : r === 'offline' ? 'Sem internet: a cópia sai quando a conexão voltar.' : 'Não consegui salvar agora. Tente de novo em instantes.');
  }
  const schedule = () => {
    clearTimeout(timer);
    timer = setTimeout(() => saveNow(), 4000);
  };

  /* ----------------------------------------------------------- janelas */

  function openDialog(title, ...children) {
    fill(body, h('h2', { id: 'nuvem-dialog-title', text: title }), ...children);
    dialog.showModal();
    (body.querySelector('input') || body.querySelector('.dialog-actions .btn-primary') || body.querySelector('button'))?.focus();
  }

  function codeBox(code) {
    return h(
      'div',
      { class: 'nuvem-code-box' },
      h('p', { class: 'nuvem-code', id: 'nuvem-code-text', text: code }),
      btn({
        icon: 'copy',
        label: 'Copiar código',
        className: 'btn btn-secondary btn-sm',
        onclick: async () => {
          try {
            await navigator.clipboard.writeText(code);
            toast('Código copiado.');
          } catch {
            toast('Não deu para copiar. Anote à mão ou tire um print.');
          }
        },
      }),
    );
  }

  btnOn.addEventListener('click', () => {
    const code = cloud.enable();
    render();
    openDialog(
      'Seu código de recuperação',
      h('p', {}, 'Guarde este código num lugar seguro: anote no papel, mande para o seu WhatsApp ou tire um print. ', h('strong', { text: 'Sem ele não dá para recuperar os dados.' })),
      codeBox(code),
      h('p', { class: 'hint', text: 'Daqui pra frente, o app salva uma cópia sozinho sempre que algo mudar e tiver internet. Ninguém sem o código consegue ver.' }),
      h('div', { class: 'dialog-actions' }, btn({ label: 'Já guardei o código', className: 'btn btn-primary', onclick: () => dialog.close() })),
    );
    saveNow({ force: true });
  });

  btnCode.addEventListener('click', () => {
    openDialog(
      'Código de recuperação',
      codeBox(cloud.state.code),
      h('p', { class: 'hint', text: 'Use este código em “Recuperar com código” se limpar o navegador ou trocar de aparelho.' }),
      h(
        'div',
        { class: 'dialog-actions' },
        btn({
          label: 'Desligar a cópia',
          className: 'btn btn-danger-quiet',
          onclick: async () => {
            dialog.close();
            const ok = await confirmAction({ title: 'Desligar a cópia na nuvem?', message: 'A cópia que já está lá continua guardada (dá para recuperar com o código), mas as mudanças novas não serão mais salvas.', confirm: 'Desligar', danger: true });
            if (!ok) return;
            cloud.disable();
            last = 'idle';
            render();
          },
        }),
        btn({ label: 'Fechar', className: 'btn btn-primary', onclick: () => dialog.close() }),
      ),
    );
  });

  btnNow.addEventListener('click', () => saveNow({ force: true, quiet: false }));

  btnRestore.addEventListener('click', () => {
    const input = h('input', { type: 'text', id: 'nuvem-code-input', autocomplete: 'off', autocapitalize: 'characters', spellcheck: 'false', placeholder: 'XXXX-XXXX-XXXX-XXXX', 'aria-describedby': 'nuvem-restore-msg' });
    const msg = h('p', { id: 'nuvem-restore-msg', class: 'field-error', 'aria-live': 'assertive' });
    const form = h(
      'form',
      { class: 'nuvem-form', novalidate: true },
      h('label', { htmlFor: 'nuvem-code-input', text: 'Código de recuperação' }),
      input,
      msg,
      h('div', { class: 'dialog-actions' }, btn({ label: 'Cancelar', className: 'btn btn-secondary', onclick: () => dialog.close() }), h('button', { type: 'submit', class: 'btn btn-primary', id: 'nuvem-buscar', text: 'Buscar cópia' })),
    );
    form.addEventListener('submit', async (e) => {
      e.preventDefault();
      msg.textContent = '';
      const submit = form.querySelector('#nuvem-buscar');
      submit.disabled = true;
      submit.textContent = 'Buscando…';
      let backup;
      try {
        backup = await cloud.fetchBackup(input.value);
      } catch (err) {
        msg.textContent = err.message;
        submit.disabled = false;
        submit.textContent = 'Buscar cópia';
        input.focus();
        return;
      }
      const s = backupSummary(backup);
      dialog.close();
      const ok = await confirmAction({
        title: 'Recuperar esta cópia?',
        message: `Cópia de ${when(s.savedAt)}: ${plural(s.songs, 'música salva', 'músicas salvas')}, ${plural(s.shows, 'show', 'shows')} e ${plural(s.places, 'lugar', 'lugares')}. Isso troca o que está neste aparelho agora.`,
        confirm: 'Recuperar',
      });
      if (!ok) return;
      restoring = true;
      clearTimeout(timer);
      try {
        await apply(backup);
        cloud.useCode(input.value, backup);
        toast('Dados recuperados! Abrindo de novo…');
        setTimeout(() => location.reload(), 600);
      } catch {
        restoring = false;
        toast('Não consegui recuperar agora. Tente de novo.');
      }
    });
    openDialog(
      'Recuperar com código',
      h('p', { text: 'Digite o código de recuperação para trazer de volta as músicas, o repertório, os shows, os lugares e o financeiro.' }),
      form,
    );
  });

  /* ------------------------------------------------- cópia automática */

  onChange(schedule);
  window.addEventListener('online', () => saveNow());
  window.addEventListener('offline', () => {
    if (cloud.state.code) {
      last = 'offline';
      render();
    }
  });
  document.addEventListener('visibilitychange', () => {
    if (document.visibilityState === 'hidden') saveNow();
  });
  setInterval(() => saveNow(), 30000); // pega também mudanças de preferências
  render();
  saveNow();
  announce('');
  return { saveNow, render };
}
