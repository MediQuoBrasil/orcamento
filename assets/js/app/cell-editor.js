/**
 * @fileoverview Popover de edição de um mês, conforme o tipo do item:
 * valor fixo; headcount × valor unitário; as horas semanais de cada profissional (reajuste do
 * valor/hora); as quantidades de cada progressão; ou o percentual de aumento sobre a base (% progressivo).
 * Valores e parâmetros (bases, valores, profissionais) são definidos no /admin/.
 * Opção de replicar para os meses seguintes.
 */

import { h, icon } from '../core/dom.js';
import {
  MONTHS_LONG, formatMoney, parseDecimal, toInputValue, roundMoney, formatQuantity,
} from '../core/format.js';
import { pushLayer, positionFloating } from '../core/ui.js';
import { STATUS } from '../core/model.js';
import {
  ITEM_TYPES, TYPE_META, CALC_LIMITS, isUnitPriced, normalizeMonth, hourlyRateDiff, monthPercent,
} from '../core/calc.js';

/** @typedef {import('../core/types.js').BudgetItem} BudgetItem */
/** @typedef {import('../core/types.js').ProgressionCalc} ProgressionCalc */
/** @typedef {import('../core/types.js').HourlyCalc} HourlyCalc */
/** @typedef {import('../core/types.js').PercentCalc} PercentCalc */

/**
 * @typedef {Object} MonthPatch
 * @property {number} index Mês 0–11.
 * @property {number} [valor] Valor (fixo).
 * @property {number} [hc] Headcount.
 * @property {number} [unitario] Valor unitário.
 * @property {number[]} [qtd] Quantidades das progressões, horas semanais dos profissionais ou [percentual].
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
 * Campo de quantidade com botões − / +.
 * @param {string} label Rótulo.
 * @param {?number} value Valor inicial.
 * @param {string} id Id do input.
 * @param {string} [hint] Dica abaixo do rótulo.
 * @returns {{wrap: HTMLElement, input: HTMLInputElement}} Campo.
 */
const stepperField = (label, value, id, hint) => {
  const input = /** @type {HTMLInputElement} */ (h('input', {
    id, inputmode: 'decimal', autocomplete: 'off', value: formatQuantity(value || 0), 'aria-label': label,
  }));
  const step = (delta) => {
    const current = parseDecimal(input.value) || 0;
    input.value = formatQuantity(Math.max(0, roundMoney(current + delta)));
    input.dispatchEvent(new Event('input', { bubbles: true }));
  };
  const wrap = h(
    'div',
    { class: 'field' },
    h('span', { class: 'field-label', text: label }),
    hint && h('span', { class: 'field-hint', text: hint }),
    h(
      'div',
      { class: 'stepper' },
      h('button', { type: 'button', 'aria-label': `Diminuir ${label}`, text: '−', onClick: () => step(-1) }),
      input,
      h('button', { type: 'button', 'aria-label': `Aumentar ${label}`, text: '+', onClick: () => step(1) }),
    ),
  );
  return { wrap, input };
};

/**
 * Corpo do editor e leitor de valores para o tipo do item.
 * @param {BudgetItem} item Item.
 * @param {number} monthIndex Mês.
 * @param {string} uid Prefixo de ids.
 * @returns {{body: HTMLElement, sub: string, readValues: function(): ?Object}} Partes.
 */
const buildEditor = (item, monthIndex, uid) => {
  const month = item.meses[monthIndex];
  if (isUnitPriced(item.tipo)) {
    const meta = TYPE_META[item.tipo];
    const qty = stepperField(meta.qtyLabel, month.hc, `${uid}-qty`);
    const unit = moneyField(`${meta.unitLabel} (R$)`, month.unitario, `${uid}-unit`);
    return {
      body: h('div', { class: 'hc-grid' }, qty.wrap, h('span', { class: 'hc-times', text: '×' }), unit.wrap),
      sub: `Custo = ${meta.qtyLabel.toLowerCase()} × ${meta.unitLabel.toLowerCase()}`,
      readValues: () => {
        const hc = parseDecimal(qty.input.value);
        const unitario = parseDecimal(unit.input.value);
        return hc === null || unitario === null ? null : { hc: roundMoney(hc), unitario: roundMoney(unitario) };
      },
    };
  }
  if (item.tipo === ITEM_TYPES.HOURLY) {
    const calc = /** @type {HourlyCalc} */ (item.calculo);
    const fields = calc.profissionais.map((person, index) => stepperField(
      person.nome || `Profissional ${index + 1}`,
      month.qtd[index],
      `${uid}-p${index}`,
      'horas por semana',
    ));
    return {
      body: h(
        'div',
        { class: 'prog-editor' },
        h('div', { class: 'prog-editor-base' }, h('span', { text: 'Valor da hora' }), h('strong', { text: `${formatMoney(calc.valorAtual)} → ${formatMoney(calc.valorNovo)}` })),
        fields.map((field) => field.wrap),
      ),
      sub: `Custo = horas semanais × ${formatQuantity(calc.semanasMes)} semanas × ${formatMoney(hourlyRateDiff(calc))}/h de reajuste`,
      readValues: () => {
        const qtd = fields.map((field) => parseDecimal(field.input.value));
        return qtd.some((value) => value === null) ? null : { qtd: qtd.map(roundMoney) };
      },
    };
  }
  if (item.tipo === ITEM_TYPES.PROGRESSION) {
    const calc = /** @type {ProgressionCalc} */ (item.calculo);
    const fields = calc.progressoes.map((driver, index) => stepperField(
      driver.nome || `Progressão ${index + 1}`,
      month.qtd[index],
      `${uid}-q${index}`,
      `${formatMoney(driver.unitario)} por unidade`,
    ));
    return {
      body: h(
        'div',
        { class: 'prog-editor' },
        h('div', { class: 'prog-editor-base' }, h('span', { text: 'Valor base' }), h('strong', { text: formatMoney(calc.base) })),
        fields.map((field) => field.wrap),
      ),
      sub: 'Custo = base + quantidade × valor de cada progressão',
      readValues: () => {
        const qtd = fields.map((field) => parseDecimal(field.input.value));
        return qtd.some((value) => value === null) ? null : { qtd: qtd.map(roundMoney) };
      },
    };
  }
  if (item.tipo === ITEM_TYPES.PERCENT) {
    const calc = /** @type {PercentCalc} */ (item.calculo);
    const field = stepperField('% de aumento sobre a base', monthPercent(month.qtd), `${uid}-pct`, 'Ex.: 5 = +5% sobre a base');
    return {
      body: h(
        'div',
        { class: 'prog-editor' },
        h('div', { class: 'prog-editor-base' }, h('span', { text: 'Valor base' }), h('strong', { text: formatMoney(calc.base) })),
        field.wrap,
      ),
      sub: 'Custo = base × (1 + % do mês)',
      readValues: () => {
        const pct = parseDecimal(field.input.value.replace('%', ''));
        return pct === null || pct > CALC_LIMITS.MAX_PERCENT ? null : { qtd: [roundMoney(pct)] };
      },
    };
  }
  const field = moneyField('Valor do mês (R$)', month.valor, `${uid}-valor`);
  return {
    body: field.wrap,
    sub: 'Valor fixo mensal',
    readValues: () => {
      const valor = parseDecimal(field.input.value);
      return valor === null ? null : { valor: roundMoney(valor) };
    },
  };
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
  const uid = `ce-${Date.now()}`;
  const { body, sub, readValues } = buildEditor(item, monthIndex, uid);

  const result = h('strong', {});
  const replicate = /** @type {HTMLInputElement} */ (h('input', { type: 'checkbox' }));
  const errors = h('div', { class: 'field-hint', role: 'alert' });

  const refresh = () => {
    const values = readValues();
    if (values === null) {
      result.textContent = '—';
      return;
    }
    const cost = normalizeMonth(values, item.tipo, item.calculo, monthIndex).valor;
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
    h('div', { class: 'cell-editor-sub', text: sub }),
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
