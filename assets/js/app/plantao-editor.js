/**
 * @fileoverview Editor de um mês da escala de plantões na página principal (modal): plantonistas de
 * cada plantão por dia da semana, SOS e horas com adicional, com memória de cálculo e curva de calor
 * atualizadas ao digitar. Opção de replicar a escala e o SOS para os meses seguintes. Plantões,
 * feriados, valor da hora e adicional são definidos no /admin/.
 */

import { h, icon } from '../core/dom.js';
import { MONTHS_LONG, formatMoney } from '../core/format.js';
import { openModal } from '../core/ui.js';
import { STATUS } from '../core/model.js';
import { normalizeMonth } from '../core/calc.js';
import { DAYS } from '../core/plantao.js';
import { monthPanel } from '../core/plantao-ui.js';

/** @typedef {import('../core/types.js').BudgetItem} BudgetItem */
/** @typedef {import('../core/types.js').PlantaoCalc} PlantaoCalc */
/** @typedef {import('./cell-editor.js').MonthPatch} MonthPatch */

/**
 * Patches dos meses a gravar: o mês editado e, se pedido, a mesma escala e SOS nos meses seguintes
 * (o adicional de Natal/Ano Novo de cada mês seguinte é preservado).
 * @param {BudgetItem} item Item.
 * @param {number} monthIndex Mês editado.
 * @param {number[]} qtd Quantidades editadas.
 * @param {boolean} replicate Replicar até Dezembro.
 * @returns {MonthPatch[]} Patches.
 */
const buildPatches = (item, monthIndex, qtd, replicate) => {
  const slots = /** @type {PlantaoCalc} */ (item.calculo).plantoes.length * DAYS;
  const patches = [{ index: monthIndex, qtd }];
  if (!replicate) return patches;
  for (let index = monthIndex + 1; index < 12; index += 1) {
    const own = item.meses[index].qtd;
    patches.push({ index, qtd: [...qtd.slice(0, slots + 1), own[slots + 1] || 0] });
  }
  return patches;
};

/**
 * Abre o editor do mês.
 * @param {BudgetItem} item Item do tipo plantao.
 * @param {number} monthIndex Mês 0–11.
 * @param {{onSave: function(MonthPatch[]): void}} handlers Callback de salvar.
 * @returns {void}
 */
const openPlantaoEditor = (item, monthIndex, { onSave }) => {
  const calc = /** @type {PlantaoCalc} */ (item.calculo);
  let current = [...item.meses[monthIndex].qtd];
  let valid = true;
  const result = h('strong', { text: formatMoney(item.meses[monthIndex].valor) });
  const replicate = /** @type {HTMLInputElement} */ (h('input', { type: 'checkbox' }));
  const errors = h('div', { class: 'field-hint', role: 'alert' });
  const refresh = () => {
    if (!valid) {
      result.textContent = '—';
      return;
    }
    const cost = normalizeMonth({ qtd: current }, item.tipo, calc, monthIndex).valor;
    const original = item.meses[monthIndex].valor;
    const diff = cost - original;
    result.textContent = Math.abs(diff) < 0.005
      ? formatMoney(cost)
      : `${formatMoney(cost)} (${diff > 0 ? '+' : '−'}${formatMoney(Math.abs(diff))})`;
  };

  const body = h(
    'div',
    { class: 'pl-editor' },
    monthPanel({
      calc,
      qtd: current,
      monthIndex,
      editable: true,
      onChange: (next) => {
        current = next;
        refresh();
      },
      onValidity: (ok) => {
        valid = ok;
        errors.textContent = ok ? '' : 'Plantonistas: inteiros de 0 a 20. Horas: números de 0 a 744.';
        refresh();
      },
    }),
    h('div', { class: 'result-line' }, h('span', { text: `Custo de ${MONTHS_LONG[monthIndex]}` }), result),
    monthIndex < 11 && h('label', { class: 'editor-check' }, replicate, `Replicar a escala e o SOS até Dezembro (${12 - monthIndex} meses; o adicional de Natal/Ano Novo de cada mês não muda)`),
    item.status !== STATUS.PENDING && h('div', { class: 'editor-warn' }, icon('alert'), h('span', { text: 'Alterar valores reabre a decisão deste item (volta para "Em análise").' })),
    errors,
  );

  openModal({
    title: `${item.nome} · escala de ${MONTHS_LONG[monthIndex]}`,
    body,
    width: 1180,
    actions: [
      { label: 'Cancelar', variant: 'btn-ghost' },
      {
        label: 'Salvar',
        variant: 'btn-primary',
        submit: true,
        onClick: () => {
          if (!valid) {
            errors.textContent = 'Corrija os valores destacados em vermelho.';
            return false;
          }
          onSave(buildPatches(item, monthIndex, current, replicate.checked));
          return true;
        },
      },
    ],
  });
};

export default openPlantaoEditor;
