/**
 * estrada.js — "Minha estrada", versão simples:
 *
 *   #/shows       shows (data, lugar, cachê e quanto foi pago a cada músico)
 *   #/lugares     lugares onde ela cantou (nome, cidade/UF) + mapa
 *   #/financeiro  recebido, pago aos músicos, lucro e gráfico do lucro por mês
 *
 * Tudo fica só no aparelho (store.js) e funciona sem internet.
 */
import { $, toast } from './ui.js';
import { h, btn, fill, plural, confirmAction } from './dom.js';
import { icon } from './icons.js';
import { fold } from './store.js';
import { parseMoney, formatMoney, moneyInput, showMoney, periodRange, financeSummary, monthlyProfit, showsIn } from './financeiro.js';
import { UFS, mapStats, showDateLabel } from './lugares.js';
import { loadGeo, loadCities, drawMap } from './mapa.js';
import { WHO } from './config.js';

const placeLabel = (p) => (p ? `${p.name} · ${p.city}/${p.uf}` : '');

export function createEstrada({ store }) {
  const content = $('#area-content');
  const ui = { period: 'ano' };
  let lastHash = '';
  let cityIndex = null;
  loadCities()
    .then((idx) => {
      cityIndex = idx;
    })
    .catch(() => {});

  /* ------------------------------------------------------------ janelas */

  // Duas janelas: a segunda abre por cima da primeira ("Novo lugar" de dentro do show).
  const dialogs = [$('#area-dialog'), $('#area-dialog-2')];
  for (const dlg of dialogs) {
    dlg.addEventListener('close', () => {
      const resolve = dlg.resolveForm;
      const result = dlg.formResult ?? null;
      dlg.resolveForm = null;
      dlg.formResult = null;
      resolve?.(result);
      if (!$('#area-view').hidden && !dialogs.some((d) => d.open)) setTimeout(() => render(lastHash), 0);
    });
  }

  /** Janela com formulário; devolve o que `onSubmit` retornar (ou null se cancelar). */
  function openForm({ title, fields, onSubmit }) {
    const dlg = dialogs[0].open ? dialogs[1] : dialogs[0];
    const error = h('p', { class: 'field-error', 'aria-live': 'assertive' });
    const form = h(
      'form',
      { class: 'dialog-body', novalidate: true },
      h('h2', { id: `${dlg.id}-title`, text: title }),
      fields,
      error,
      h('div', { class: 'dialog-actions' }, btn({ label: 'Cancelar', className: 'btn btn-secondary', onclick: () => dlg.close() }), h('button', { type: 'submit', class: 'btn btn-primary', text: 'Salvar' })),
    );
    form.addEventListener('submit', (e) => {
      e.preventDefault();
      error.textContent = '';
      const result = onSubmit({ fail: (msg, el) => ((error.textContent = msg), el?.focus(), null) });
      if (result === null || result === undefined) return;
      dlg.formResult = result;
      dlg.close();
    });
    fill(dlg.querySelector('.area-dialog-body'), form);
    dlg.showModal();
    form.querySelector('input, select')?.focus();
    return new Promise((resolve) => {
      dlg.resolveForm = resolve;
    });
  }

  const field = (label, control) => h('div', { class: 'field' }, h('label', { htmlFor: control.id, text: label }), control);

  /* --------------------------------------------------------------- lugar */

  function editPlace(id = null) {
    const p = id ? store.place(id) : null;
    const name = h('input', { type: 'text', id: 'pl-name', value: p?.name || '', autocomplete: 'off', placeholder: 'Ex.: Bar do Zé' });
    const uf = h('select', { id: 'pl-uf' }, h('option', { value: '', text: 'Escolha' }), UFS.map((u) => h('option', { value: u.uf, text: `${u.uf} — ${u.name}` })));
    uf.value = p?.uf || '';
    const cityList = h('datalist', { id: 'pl-city-list' });
    const city = h('input', { type: 'text', id: 'pl-city', value: p?.city || '', autocomplete: 'off', list: 'pl-city-list', placeholder: 'Ex.: Ourinhos' });
    const refreshCities = () => cityIndex && fill(cityList, cityIndex.list(uf.value).map((c) => h('option', { value: c })));
    uf.addEventListener('change', refreshCities);
    refreshCities();
    return openForm({
      title: p ? 'Editar lugar' : 'Novo lugar',
      fields: h('div', { class: 'form-grid form-grid-tight' }, field('Nome do lugar', name), field('Estado', uf), field('Cidade', city), cityList),
      onSubmit: ({ fail }) => {
        if (!name.value.trim()) return fail('Escreva o nome do lugar.', name);
        if (!uf.value) return fail('Escolha o estado.', uf);
        if (!city.value.trim()) return fail('Escreva a cidade.', city);
        let cityName = city.value.trim();
        if (cityIndex) {
          const hit = cityIndex.find(cityName, uf.value);
          if (!hit) return fail(`Não encontrei a cidade “${cityName}” em ${uf.value}. Escolha na lista.`, city);
          cityName = hit.name;
        }
        const dupe = store.places().find((x) => x.id !== id && fold(x.name) === fold(name.value) && fold(x.city) === fold(cityName) && x.uf === uf.value);
        if (dupe) return fail(`“${dupe.name}” em ${dupe.city}/${dupe.uf} já está cadastrado.`, name);
        toast(p ? 'Lugar atualizado.' : 'Lugar cadastrado.');
        return store.savePlace({ id: id || undefined, name: name.value, uf: uf.value, city: cityName });
      },
    });
  }

  /* ---------------------------------------------------------------- show */

  function editShow(id = null) {
    const s = id ? store.show(id) : null;
    const date = h('input', { type: 'date', id: 'sh-date', value: s?.date || '' });
    const place = h('select', { id: 'sh-place' });
    const fillPlaces = (selected) => {
      fill(place, h('option', { value: '', text: 'Escolha o lugar' }), store.places().map((p) => h('option', { value: p.id, text: placeLabel(p) })));
      place.value = selected && store.place(selected) ? selected : '';
    };
    fillPlaces(s?.placeId);
    const newPlace = btn({ icon: 'plus', label: 'Novo lugar', className: 'btn btn-secondary btn-sm', onclick: async () => fillPlaces((await editPlace()) || place.value) });
    const fee = h('input', { type: 'text', id: 'sh-fee', value: moneyInput(s?.fee), inputmode: 'decimal', autocomplete: 'off', placeholder: 'R$ 0,00' });

    // Músicos: nome + valor (os nomes já usados em outros shows aparecem como sugestão).
    const names = [...new Set(Object.values(store.data.shows).flatMap((x) => (x.musicians || []).map((m) => m.name)).filter(Boolean))].sort((a, b) => a.localeCompare(b, 'pt-BR'));
    const list = h('ul', { class: 'money-rows' });
    const total = h('p', { class: 'money-line', 'aria-live': 'polite' });
    const addRow = (m = {}) => {
      const n = list.children.length + 1;
      const li = h(
        'li',
        { class: 'money-row' },
        h('input', { type: 'text', class: 'mr-label', value: m.name || '', list: 'sh-names', autocomplete: 'off', placeholder: 'Ex.: João (violeiro)', 'aria-label': `Músico ${n}` }),
        h('input', { type: 'text', class: 'mr-amount', value: moneyInput(m.amount), inputmode: 'decimal', autocomplete: 'off', placeholder: 'R$ 0,00', 'aria-label': `Valor pago ao músico ${n}` }),
        btn({ icon: 'close', label: `Tirar o músico ${n}`, hideLabel: true, className: 'ctrl ctrl-sm', onclick: () => (li.remove(), update()) }),
      );
      list.append(li);
      return li;
    };
    for (const m of s?.musicians || []) addRow(m);
    const rows = () =>
      [...list.children]
        .map((li) => ({ name: li.querySelector('.mr-label').value.trim(), text: li.querySelector('.mr-amount').value, input: li.querySelector('.mr-amount') }))
        .filter((r) => r.name || r.text.trim());
    function update() {
      const paid = rows().reduce((a, r) => a + (parseMoney(r.text) || 0), 0);
      const got = parseMoney(fee.value) || 0;
      total.textContent = `Cachê ${formatMoney(got)} − músicos ${formatMoney(paid)} = lucro ${formatMoney(got - paid)}`;
    }
    const box = h(
      'div',
      { class: 'money-box' },
      field('Cachê (R$)', fee),
      h('h3', { class: 'money-title', text: 'Pago aos músicos' }),
      list,
      h('datalist', { id: 'sh-names' }, names.map((n) => h('option', { value: n }))),
      btn({ icon: 'plus', label: 'Adicionar músico', className: 'btn btn-quiet btn-sm', onclick: () => (addRow().querySelector('input').focus(), update()) }),
      total,
    );
    box.addEventListener('input', update);
    update();

    return openForm({
      title: s ? 'Editar show' : 'Registrar show',
      fields: h('div', { class: 'form-grid form-grid-tight' }, field('Data', date), h('div', { class: 'field' }, h('label', { htmlFor: 'sh-place', text: 'Lugar' }), h('div', { class: 'inline-row' }, place, newPlace)), box),
      onSubmit: ({ fail }) => {
        if (!date.value) return fail('Escolha a data do show.', date);
        if (!place.value) return fail('Escolha o lugar (ou cadastre com “Novo lugar”).', place);
        const feeValue = parseMoney(fee.value);
        if (feeValue === null) return fail('Cachê inválido. Ex.: 500 ou 500,00', fee);
        const musicians = [];
        for (const r of rows()) {
          const amount = parseMoney(r.text);
          if (amount === null) return fail('Valor inválido. Use números, como 150 ou 150,00.', r.input);
          musicians.push({ name: r.name || 'Músico', amount });
        }
        toast(s ? 'Show atualizado.' : 'Show registrado.');
        return store.saveShow({ ...(id ? { id } : {}), status: 'realizada', date: date.value, datePrecision: 'day', placeId: place.value, fee: feeValue, musicians });
      },
    });
  }

  /* --------------------------------------------------------------- telas */

  const head = (title, sub, action) => h('div', { class: 'area-head' }, h('h1', { id: 'area-title', class: 'page-title', text: title }), sub ? h('p', { class: 'page-sub', text: sub }) : null, action ? h('div', { class: 'page-actions' }, action) : null);
  const empty = (iconName, ...text) => h('div', { class: 'empty-state' }, icon(iconName), h('p', {}, ...text));

  function renderShows() {
    const shows = showsIn(store.data, periodRange('tudo'));
    fill(
      content,
      head('Shows', shows.length ? plural(shows.length, 'show registrado', 'shows registrados') : '', btn({ icon: 'plus', label: 'Registrar show', className: 'btn btn-primary', id: 'show-new', onclick: () => editShow() })),
      shows.length
        ? h(
            'ul',
            { class: 'card-list', id: 'shows-list' },
            shows.map((s) => {
              const p = store.place(s.placeId);
              const m = showMoney(s);
              const label = showDateLabel(s);
              return h(
                'li',
                { class: 'card show-card' },
                h('span', { class: 'show-date', text: label }),
                h(
                  'div',
                  { class: 'show-info' },
                  h('p', { class: 'card-title', text: p ? p.name : s.placeName || 'Lugar não informado' }),
                  p ? h('p', { class: 'card-meta', text: `${p.city}/${p.uf}` }) : null,
                  h('p', { class: 'card-meta', text: `Cachê ${formatMoney(s.fee)} · músicos ${formatMoney(m.musicians)} · lucro ${formatMoney(m.profit)}` }),
                ),
                h(
                  'div',
                  { class: 'card-actions' },
                  btn({ icon: 'edit', label: `Editar show de ${label}`, hideLabel: true, className: 'ctrl ctrl-sm', onclick: () => editShow(s.id) }),
                  btn({
                    icon: 'trash',
                    label: `Excluir show de ${label}`,
                    hideLabel: true,
                    className: 'ctrl ctrl-sm',
                    onclick: async () => {
                      if (await confirmAction({ title: 'Excluir este show?', message: `${label} · ${placeLabel(p)}`, confirm: 'Excluir', danger: true })) store.deleteShow(s.id);
                    },
                  }),
                ),
              );
            }),
          )
        : empty('mic', h('strong', { text: 'Nenhum show registrado ainda.' }), ' Toque em Registrar show: data, lugar, cachê e quanto pagou a cada músico.'),
    );
    return 'Shows';
  }

  async function renderMap(box) {
    try {
      const geo = await loadGeo();
      if (!cityIndex) cityIndex = await loadCities();
      const cities = mapStats(store.data, cityIndex).byCity.filter((c) => Number.isFinite(c.lat));
      fill(box, drawMap(geo, cities, { fit: cities.length ? 'pontos' : 'brasil', title: `Mapa das cidades onde ${WHO} cantou`, desc: cities.length ? `Cidades: ${cities.map((c) => `${c.city}/${c.uf}`).join(', ')}.` : 'Nenhum lugar cadastrado ainda.' }));
    } catch {
      fill(box, h('p', { class: 'hint', text: 'Não consegui abrir o mapa agora.' }));
    }
  }

  function renderPlaces() {
    const ms = mapStats(store.data);
    const counts = new Map();
    for (const s of Object.values(store.data.shows)) counts.set(s.placeId, (counts.get(s.placeId) || 0) + 1);
    const places = store.places();
    const mapBox = h('div', { class: 'map-frame' });
    fill(
      content,
      head('Lugares', places.length ? `${plural(ms.places, 'lugar', 'lugares')} · ${plural(ms.cities, 'cidade', 'cidades')} · ${plural(ms.states.length, 'estado', 'estados')}` : '', btn({ icon: 'plus', label: 'Novo lugar', className: 'btn btn-primary', id: 'place-new', onclick: () => editPlace() })),
      places.length ? mapBox : null,
      places.length
        ? h(
            'ul',
            { class: 'card-list', id: 'places-list' },
            places.map((p) =>
              h(
                'li',
                { class: 'card' },
                h('div', { class: 'card-main' }, h('span', { class: 'card-title', text: p.name }), h('span', { class: 'card-meta', text: `${p.city}/${p.uf} · ${plural(counts.get(p.id) || 0, 'show', 'shows')}` })),
                h(
                  'div',
                  { class: 'card-actions' },
                  btn({ icon: 'edit', label: `Editar ${p.name}`, hideLabel: true, className: 'ctrl ctrl-sm', onclick: () => editPlace(p.id) }),
                  btn({
                    icon: 'trash',
                    label: `Excluir ${p.name}`,
                    hideLabel: true,
                    className: 'ctrl ctrl-sm',
                    onclick: async () => {
                      if (await confirmAction({ title: `Excluir “${p.name}”?`, message: 'Os shows de lá continuam, com o nome do lugar.', confirm: 'Excluir', danger: true })) store.deletePlace(p.id);
                    },
                  }),
                ),
              ),
            ),
          )
        : empty('pin', h('strong', { text: 'Nenhum lugar cadastrado ainda.' }), ` Cadastre os lugares onde ${WHO} canta: nome, cidade e estado.`),
    );
    if (places.length) renderMap(mapBox);
    return 'Lugares';
  }

  function renderFinance() {
    const range = periodRange(ui.period);
    const sum = financeSummary(store.data, range);
    const months = monthlyProfit(store.data, 12);
    const max = Math.max(1, ...months.map((r) => Math.abs(r.profit)));
    const neg = months.some((r) => r.profit < 0);
    const period = h(
      'div',
      { class: 'segmented', role: 'radiogroup', 'aria-label': 'Período' },
      [['mes', 'Este mês'], ['ano', 'Este ano'], ['tudo', 'Tudo']].flatMap(([v, l]) => [
        h('input', { type: 'radio', name: 'fin-period', id: `fin-${v}`, value: v, checked: ui.period === v, onchange: () => ((ui.period = v), renderFinance(), $(`#fin-${v}`).focus()) }),
        h('label', { htmlFor: `fin-${v}`, text: l }),
      ]),
    );
    const tile = (label, value, cls = '') => h('li', { class: `tile ${cls}` }, h('span', { class: 'tile-label', text: label }), h('span', { class: 'tile-value', text: value }));
    const chart = h(
      'section',
      { class: 'chart card block', 'aria-labelledby': 'chart-title' },
      h('h2', { id: 'chart-title', class: 'chart-title', text: 'Lucro por mês' }),
      h(
        'div',
        { class: `col-chart${neg ? ' has-negative' : ''}`, role: 'img', 'aria-label': `Lucro por mês: ${months.map((r) => `${r.label} ${formatMoney(r.profit)}`).join('; ')}` },
        months.map((r) => {
          const pct = `${(Math.abs(r.profit) / max) * 100}%`;
          return h(
            'div',
            { class: 'col', title: `${r.label}: ${formatMoney(r.profit)}` },
            h('span', { class: 'col-pos' }, r.profit > 0 ? h('span', { class: 'col-bar', style: { height: pct } }) : null),
            neg ? h('span', { class: 'col-neg' }, r.profit < 0 ? h('span', { class: 'col-bar is-negative', style: { height: pct } }) : null) : null,
            h('span', { class: 'col-label', text: r.label.split('/')[0] }),
          );
        }),
      ),
    );
    fill(
      content,
      head('Financeiro', `Com base nos shows registrados · ${range.label}`),
      period,
      h('ul', { class: 'summary', id: 'fin-summary' }, tile('Recebido', formatMoney(sum.income)), tile('Pago aos músicos', formatMoney(sum.musicians)), tile('Lucro', formatMoney(sum.profit), `tile-profit${sum.profit < 0 ? ' is-negative' : ''}`)),
      months.some((r) => r.shows) ? chart : empty('chart', 'Registre os shows com o cachê e o que foi pago aos músicos: o lucro e o gráfico aparecem aqui.'),
    );
    return 'Financeiro';
  }

  /* --------------------------------------------------------------- rotas */

  function render(hash = location.hash) {
    lastHash = hash;
    const tab = (hash.match(/^#\/(shows|lugares|financeiro)/) || [])[1] || 'shows';
    const title = { shows: renderShows, lugares: renderPlaces, financeiro: renderFinance }[tab]();
    for (const a of document.querySelectorAll('#area-view [data-tab]')) {
      if (a.dataset.tab === tab) a.setAttribute('aria-current', 'page');
      else a.removeAttribute('aria-current');
    }
    document.title = `${title} · Letra Palco`;
    return title;
  }

  // Dados mudaram (aqui ou em outra aba): redesenha a tela aberta.
  store.subscribe((reason) => {
    if (reason === 'phrase-shown' || $('#area-view').hidden || dialogs.some((d) => d.open)) return;
    render(lastHash);
  });

  return {
    render,
    /** Números do cartão "Minha estrada" na tela inicial. */
    homeSummary() {
      const ms = mapStats(store.data);
      const month = financeSummary(store.data, periodRange('mes'));
      return { shows: Object.keys(store.data.shows).length, places: ms.places, cities: ms.cities, profitMonth: month.profit, hasMoney: month.shows > 0 };
    },
  };
}
