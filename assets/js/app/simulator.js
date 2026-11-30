/**
 * @fileoverview Simulador local do valor novo da hora (itens "Reajuste do valor/hora").
 * Mostra quanto o reajuste custaria no ano com outro valor novo de hora, mantendo as horas de cada
 * mês e o valor atual. Nada é gravado: o orçamento continua usando o valor definido no /admin/.
 */

import { h, icon } from '../core/dom.js';
import {
  formatMoney, formatPercent, formatQuantity, parseDecimal, toInputValue, roundMoney,
} from '../core/format.js';
import { pushLayer, positionFloating } from '../core/ui.js';
import { hourlyTotals, simulateHourly } from '../core/calc.js';

/** @typedef {import('../core/types.js').BudgetItem} BudgetItem */
/** @typedef {import('../core/types.js').HourlyCalc} HourlyCalc */

let activeClose = null;

/**
 * Linha "rótulo · valor" do resumo.
 * @param {string} label Rótulo.
 * @param {Node|string} value Valor.
 * @returns {HTMLElement} Linha.
 */
const summaryRow = (label, value) => h('div', { class: 'sim-row' }, h('span', { text: label }), h('span', { class: 'num' }, value));

/**
 * Diferença com sinal ("+R$ 1.200,00 (+12,5%)").
 * @param {number} diff Diferença.
 * @param {number} base Base para o percentual.
 * @returns {string} Texto.
 */
const signedDiff = (diff, base) => {
  if (Math.abs(diff) < 0.005) return 'sem diferença';
  const sign = diff > 0 ? '+' : '−';
  const pct = base > 0 ? ` (${sign}${formatPercent(Math.abs(diff) / base)})` : '';
  return `${sign}${formatMoney(Math.abs(diff))}${pct}`;
};

/**
 * Abre o simulador ancorado ao botão do item.
 * @param {HTMLElement} anchor Botão que abriu.
 * @param {BudgetItem} item Item do tipo hora.
 * @returns {void}
 */
const openHourlySimulator = (anchor, item) => {
  if (activeClose) activeClose();
  const totals = hourlyTotals(item);
  const { valorAtual, valorNovo } = /** @type {HourlyCalc} */ (item.calculo);
  const inputId = `sim-${Date.now()}`;
  const input = /** @type {HTMLInputElement} */ (h('input', {
    class: 'input input-money', id: inputId, inputmode: 'decimal', autocomplete: 'off', value: toInputValue(valorNovo),
  }));
  const result = h('strong', {});
  const details = h('div', { class: 'sim-details' });

  const refresh = () => {
    const rate = parseDecimal(input.value);
    details.replaceChildren();
    if (rate === null) {
      result.textContent = '—';
      details.append(h('div', { class: 'field-hint', text: 'Informe um valor válido (ex.: 32,50).' }));
      return;
    }
    const simulated = simulateHourly(item, roundMoney(rate));
    result.textContent = formatMoney(simulated);
    details.append(
      summaryRow(`Orçado no ano (${formatMoney(valorAtual)} → ${formatMoney(valorNovo)})`, formatMoney(totals.budget)),
      summaryRow('Diferença para o orçado', signedDiff(simulated - totals.budget, totals.budget)),
      summaryRow(`Gasto total das horas a ${formatMoney(valorAtual)}/h`, formatMoney(totals.atCurrent)),
      summaryRow(`Gasto total das horas a ${formatMoney(Math.max(roundMoney(rate), valorAtual))}/h`, formatMoney(roundMoney(totals.atCurrent + simulated))),
    );
    if (rate < valorAtual) details.append(h('div', { class: 'field-hint', text: 'Abaixo do valor atual não há reajuste: custo zero.' }));
  };

  /**
   * Atalho de valor.
   * @param {string} label Rótulo.
   * @param {number} rate Valor.
   * @returns {HTMLButtonElement} Botão.
   */
  const chip = (label, rate) => /** @type {HTMLButtonElement} */ (h('button', {
    type: 'button',
    class: 'sim-chip',
    onClick: () => {
      input.value = toInputValue(rate);
      refresh();
      input.focus();
    },
  }, label, h('b', { text: formatMoney(rate) })));

  let unregister = () => {};
  const popover = h('div', { class: 'popover sim-popover', role: 'dialog', 'aria-label': `Simular valor novo da hora de ${item.nome}` });
  const reposition = () => positionFloating(popover, anchor);

  const close = () => {
    unregister();
    window.removeEventListener('scroll', reposition, true);
    window.removeEventListener('resize', reposition);
    document.removeEventListener('mousedown', onOutside, true); // eslint-disable-line no-use-before-define
    popover.remove();
    activeClose = null;
  };

  function onOutside(event) {
    if (!popover.contains(event.target) && event.target !== anchor && !anchor.contains(event.target)) close();
  }

  popover.append(
    h('div', { class: 'cell-editor-title', text: `Simular valor novo da hora · ${item.nome}` }),
    h('div', { class: 'cell-editor-sub', text: `Mantém as horas (${formatQuantity(totals.hours)} h no ano, média ${formatQuantity(roundMoney(totals.hours / 12))} h/mês) e o valor atual de ${formatMoney(valorAtual)}/h.` }),
    h('label', { class: 'field', for: inputId }, h('span', { class: 'field-label', text: 'Valor novo da hora (R$)' }), input),
    h(
      'div',
      { class: 'sim-chips' },
      chip('Orçado ', valorNovo),
    ),
    h('div', { class: 'result-line' }, h('span', { text: 'Custo do reajuste no ano' }), result),
    details,
    h('div', { class: 'sim-note' }, icon('info'), h('span', { text: 'Simulação local: não altera o orçamento. O valor oficial é definido no /admin/.' })),
    h('div', { class: 'editor-actions' }, h('button', {
      type: 'button', class: 'btn btn-ghost btn-sm', text: 'Fechar', onClick: () => { close(); anchor.focus(); },
    })),
  );
  input.addEventListener('input', refresh);

  refresh();
  document.body.appendChild(popover);
  positionFloating(popover, anchor);
  window.addEventListener('scroll', reposition, { capture: true, passive: true });
  window.addEventListener('resize', reposition, { passive: true });
  unregister = pushLayer(() => { close(); anchor.focus(); });
  window.setTimeout(() => document.addEventListener('mousedown', onOutside, true), 0);
  activeClose = close;
  input.focus();
  input.select();
};

/**
 * Fecha o simulador aberto (ex.: antes de re-renderizar a tabela).
 * @returns {void}
 */
const closeHourlySimulator = () => { if (activeClose) activeClose(); };

export { openHourlySimulator, closeHourlySimulator };
