/**
 * @fileoverview Popover de edição de um mês: valor fixo OU headcount × valor unitário,
 * com opção de replicar para os meses seguintes.
 */

import { h, icon } from '../core/dom.js';
import {
  MONTHS_LONG, formatMoney, parseDecimal, toInputValue, roundMoney, formatQuantity,
} from '../core/format.js';
import { pushLayer, positionFloating } from '../core/ui.js';
import { STATUS } from '../core/model.js';

/** @typedef {import('../core/types.js').BudgetItem} BudgetItem */

/**
 * @typedef {Object} MonthPatch
 * @property {number} index Mês 0–11.
 * @property {number} [valor] Valor (fixo).
 * @property {number} [hc] Headcount.
 * @property {number} [unitario] Valor unitário.
 */

let activeClose = null;

/**
 * Campo monetário com rótulo.
 * @param {string} label Rótulo.
 * @param {?number} value Valor inicial.
 * @param {string} id Id do input.
 * @returns {{wrap: HTMLElement, input: HTMLInputElement}} Campo.
 */
const moneyField = (label, value, id) => {
  const input = /** @type {HTMLInputElement} */ (h('input', {
    class: 'input input-money', id, inputmode: 'decimal', autocomplete: 'off', value: toInputValue(value),
  }));
  return { wrap: h('label', { class: 'field', for: id }, h('span', { class: 'field-label', text: label }), input), input };
};

/**
 * Abre o editor ancorado à célula.
 * @param {HTMLElement} anchor Célula.
 * @param {BudgetItem} item Item.
 * @param {number} monthIndex Mês 0–11.
 * @param {{onSave: function(MonthPatch[]): void}} handlers Callback de salvar.
 * @returns {void}
 */
const openCellEditor = (anchor, item, monthIndex, { onSave }) => {
  if (activeClose) activeClose();
  const month = item.meses[monthIndex];
  const isHeadcount = item.tipo === 'headcount';
  const uid = `ce-${Date.now()}`;

  const result = h('strong', {});
  const replicate = /** @type {HTMLInputElement} */ (h('input', { type: 'checkbox' }));
  const errors = h('div', { class: 'field-hint', role: 'alert' });

  let readValues;
  let body;

  if (isHeadcount) {
    const hcInput = /** @type {HTMLInputElement} */ (h('input', {
      id: `${uid}-hc`, inputmode: 'decimal', autocomplete: 'off', value: formatQuantity(month.hc), 'aria-label': 'Headcount',
    }));
    const step = (delta) => {
      const current = parseDecimal(hcInput.value) || 0;
      hcInput.value = formatQuantity(Math.max(0, roundMoney(current + delta)));
      hcInput.dispatchEvent(new Event('input'));
    };
    const unit = moneyField('Valor unitário (R$)', month.unitario, `${uid}-unit`);
    body = h(
      'div',
      { class: 'hc-grid' },
      h(
        'div',
        { class: 'field' },
        h('span', { class: 'field-label', text: 'Headcount' }),
        h(
          'div',
          { class: 'stepper' },
          h('button', { type: 'button', 'aria-label': 'Diminuir', text: '−', onClick: () => step(-1) }),
          hcInput,
          h('button', { type: 'button', 'aria-label': 'Aumentar', text: '+', onClick: () => step(1) }),
        ),
      ),
      h('span', { class: 'hc-times', text: '×' }),
      unit.wrap,
    );
    readValues = () => {
      const hc = parseDecimal(hcInput.value);
      const unitario = parseDecimal(unit.input.value);
      return hc === null || unitario === null ? null : { hc: roundMoney(hc), unitario: roundMoney(unitario) };
    };
  } else {
    const field = moneyField('Valor do mês (R$)', month.valor, `${uid}-valor`);
    body = field.wrap;
    readValues = () => {
      const valor = parseDecimal(field.input.value);
      return valor === null ? null : { valor: roundMoney(valor) };
    };
  }

  const refresh = () => {
    const values = readValues();
    if (values === null) {
      result.textContent = '—';
      return;
    }
    const cost = isHeadcount ? roundMoney(values.hc * values.unitario) : values.valor;
    const months = replicate.checked ? 12 - monthIndex : 1;
    result.textContent = months > 1 ? `${formatMoney(cost)} × ${months} meses` : formatMoney(cost);
  };

  let unregister = () => {};
  const popover = h('div', {
    class: 'popover', role: 'dialog', 'aria-label': `Editar ${MONTHS_LONG[monthIndex]} de ${item.nome}`,
  });

  // Acompanha a célula quando a página ou a tabela rolam (captura pega qualquer contêiner).
  const reposition = () => positionFloating(popover, anchor);

  const close = () => {
    unregister();
    window.removeEventListener('scroll', reposition, true);
    window.removeEventListener('resize', reposition);
    popover.remove();
    anchor.classList.remove('is-active');
    document.removeEventListener('mousedown', onOutside, true); // eslint-disable-line no-use-before-define
    activeClose = null;
  };

  const save = () => {
    const values = readValues();
    if (values === null) {
      errors.textContent = 'Informe valores numéricos válidos (ex.: 1.234,56).';
      return;
    }
    const patches = [];
    const last = replicate.checked ? 11 : monthIndex;
    for (let index = monthIndex; index <= last; index += 1) patches.push({ index, ...values });
    close();
    anchor.focus();
    onSave(patches);
  };

  function onOutside(event) {
    if (!popover.contains(event.target)) close();
  }

  const form = h(
    'form',
    {
      novalidate: true,
      onSubmit: (event) => { event.preventDefault(); save(); },
      onInput: refresh,
      onChange: refresh,
    },
    h('div', { class: 'cell-editor-title', text: `${item.nome} · ${MONTHS_LONG[monthIndex]}` }),
    h('div', { class: 'cell-editor-sub', text: isHeadcount ? 'Custo = headcount × valor unitário' : 'Valor fixo mensal' }),
    body,
    h('div', { class: 'result-line' }, h('span', { text: 'Custo' }), result),
    monthIndex < 11 && h('label', { class: 'editor-check' }, replicate, `Replicar até Dezembro (${12 - monthIndex} meses)`),
    item.status !== STATUS.PENDING && h('div', { class: 'editor-warn' }, icon('alert'), h('span', { text: 'Alterar valores reabre a decisão deste item (volta para "Em análise").' })),
    errors,
    h(
      'div',
      { class: 'editor-actions' },
      h('button', {
        type: 'button', class: 'btn btn-ghost btn-sm', text: 'Cancelar', onClick: () => { close(); anchor.focus(); },
      }),
      h('button', { type: 'submit', class: 'btn btn-primary btn-sm', text: 'Salvar' }),
    ),
  );

  popover.appendChild(form);
  document.body.appendChild(popover);
  anchor.classList.add('is-active');
  positionFloating(popover, anchor);
  window.addEventListener('scroll', reposition, { capture: true, passive: true });
  window.addEventListener('resize', reposition, { passive: true });
  refresh();
  unregister = pushLayer(() => { close(); anchor.focus(); });
  window.setTimeout(() => document.addEventListener('mousedown', onOutside, true), 0);
  activeClose = close;

  const firstInput = /** @type {HTMLInputElement} */ (popover.querySelector('input'));
  firstInput.focus();
  firstInput.select();
};

/**
 * Fecha o editor aberto (ex.: antes de re-renderizar).
 * @returns {void}
 */
const closeCellEditor = () => { if (activeClose) activeClose(); };

export { openCellEditor, closeCellEditor };
