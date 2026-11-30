/**
 * @fileoverview Componentes visuais da escala de plantões, compartilhados pelo /admin/ e pela página
 * principal: relação semanal de plantões (editável ou somente leitura), memória de cálculo do mês,
 * curva de calor (plantonistas por hora), seletor de mês e tabela anual.
 */

import { h, clear } from './dom.js';
import {
  MONTHS_SHORT, MONTHS_LONG, formatMoney, formatDecimal, formatQuantity, parseDecimal, roundMoney,
} from './format.js';
import {
  DAYS, SUNDAY_INDEX, WEEKDAYS_SHORT, WEEKDAYS_LONG, PLANTAO_LIMITS, shiftHours, shiftPeriod, slotCount,
  dayHours, shiftWeeklyHours, plantaoMonthDetail, hourlyCoverage, sosHours, additionalHours,
} from './plantao.js';
import { brDate } from './calc.js';

/** @typedef {import('./types.js').PlantaoCalc} PlantaoCalc */
/** @typedef {import('./types.js').BudgetItem} BudgetItem */

/** Cabeçalho do domingo, que também é a escala dos feriados. */
const SUNDAY_LABEL = 'Dom/Fer';

/**
 * Nome exibido de um plantão.
 * @param {{nome: string}} shift Plantão.
 * @param {number} index Posição.
 * @returns {string} Nome.
 */
const shiftLabel = (shift, index) => (shift.nome || '').trim() || `Plantão ${index + 1}`;

/**
 * Seletor de mês (12 botões).
 * @param {{selected: number, onSelect: function(number): void, label?: string}} props Props.
 * @returns {HTMLElement} Grupo.
 */
const monthTabs = ({ selected, onSelect, label = 'Mês da escala' }) => h(
  'div',
  { class: 'segmented pl-tabs', role: 'group', 'aria-label': label },
  MONTHS_SHORT.map((month, index) => h('button', {
    type: 'button',
    'aria-pressed': String(index === selected),
    title: MONTHS_LONG[index],
    text: month,
    onClick: () => onSelect(index),
  })),
);

/**
 * Relação semanal de plantões de um mês: plantões × dias (plantonistas), horas por dia e por semana.
 * No modo editável, cada célula aceita um inteiro de 0 a 20; a tabela não é recriada ao digitar.
 * @param {{calc: PlantaoCalc, qtd: number[], editable?: boolean, monthIndex: number,
 *   onChange?: function(number[]): void, onValidity?: function(boolean): void}} props Props.
 * @returns {HTMLElement} Tabela.
 */
const weekMatrix = ({
  calc, qtd, editable = false, monthIndex, onChange, onValidity,
}) => {
  const working = [...qtd];
  const invalid = new Set();
  const dayCells = WEEKDAYS_SHORT.map(() => h('td', { class: 'num pl-day-total' }));
  const weekCell = h('td', { class: 'num pl-week-total' });
  const rowTotals = calc.plantoes.map(() => h('td', { class: 'num pl-row-total' }));

  const refresh = () => {
    const perDay = dayHours(calc, working);
    perDay.forEach((hours, day) => { dayCells[day].textContent = `${formatQuantity(hours)} h`; });
    weekCell.textContent = `${formatQuantity(perDay.reduce((sum, hours) => sum + hours, 0))} h`;
    shiftWeeklyHours(calc, working).forEach((hours, index) => { rowTotals[index].textContent = formatQuantity(hours); });
  };

  /**
   * Célula de um plantão em um dia.
   * @param {number} shiftIndex Plantão.
   * @param {number} day Dia 0–6.
   * @returns {HTMLTableCellElement} Célula.
   */
  const slotCell = (shiftIndex, day) => {
    const count = slotCount(working, shiftIndex, day);
    if (!editable) {
      return h('td', { class: ['num', 'pl-slot', count === 0 && 'is-zero', count > 1 && 'is-multi'] }, count === 0 ? '·' : String(count));
    }
    const key = `${shiftIndex}:${day}`;
    const input = /** @type {HTMLInputElement} */ (h('input', {
      class: ['input', 'pl-count', count === 0 && 'is-zero'],
      inputmode: 'numeric',
      autocomplete: 'off',
      value: String(count),
      'aria-label': `Plantonistas de ${shiftLabel(calc.plantoes[shiftIndex], shiftIndex)} (${shiftPeriod(calc.plantoes[shiftIndex])}) na ${WEEKDAYS_LONG[day]} em ${MONTHS_LONG[monthIndex]}`,
    }));
    input.addEventListener('focus', () => input.select());
    input.addEventListener('input', () => {
      const raw = input.value.trim();
      const parsed = raw === '' ? 0 : parseDecimal(raw);
      const valid = parsed !== null && Number.isInteger(parsed) && parsed <= PLANTAO_LIMITS.MAX_PER_SLOT;
      input.classList.toggle('is-invalid', !valid);
      if (!valid) invalid.add(key);
      else invalid.delete(key);
      if (onValidity) onValidity(invalid.size === 0);
      if (!valid) return;
      working[shiftIndex * DAYS + day] = parsed;
      input.classList.toggle('is-zero', parsed === 0);
      refresh();
      if (onChange) onChange([...working]);
    });
    input.addEventListener('blur', () => { if (!invalid.has(key)) input.value = String(slotCount(working, shiftIndex, day)); });
    return h('td', { class: 'pl-slot' }, input);
  };

  const body = h('tbody', {}, calc.plantoes.map((shift, shiftIndex) => h(
    'tr',
    {},
    h('th', {
      scope: 'row', class: 'pl-shift-name', dataset: { shift: shiftIndex }, text: shiftLabel(shift, shiftIndex),
    }),
    h('td', { class: 'pl-period', text: shiftPeriod(shift) }),
    h('td', { class: 'num pl-hours', text: formatQuantity(shiftHours(shift)) }),
    WEEKDAYS_SHORT.map((_, day) => slotCell(shiftIndex, day)),
    rowTotals[shiftIndex],
  )));
  refresh();

  return h(
    'div',
    { class: 'pl-matrix-wrap' },
    h(
      'table',
      { class: ['pl-matrix', editable && 'is-editable'] },
      h('thead', {}, h(
        'tr',
        {},
        h('th', { scope: 'col', text: 'Plantão' }),
        h('th', { scope: 'col', text: 'Período' }),
        h('th', { scope: 'col', class: 'num', text: 'h' }),
        WEEKDAYS_SHORT.map((day, index) => h('th', {
          scope: 'col', class: 'num', title: index === SUNDAY_INDEX ? 'Domingo e feriados' : WEEKDAYS_LONG[index], text: index === SUNDAY_INDEX ? SUNDAY_LABEL : day,
        })),
        h('th', { scope: 'col', class: 'num', title: 'Horas por semana do plantão', text: 'h/sem' }),
      )),
      body,
      h('tfoot', {}, h(
        'tr',
        {},
        h('th', { scope: 'row', colspan: 3, text: 'Horas por dia' }),
        dayCells,
        weekCell,
      )),
    ),
    calc.plantoes.length === 0 && h('p', { class: 'field-hint pl-empty', text: 'Nenhum plantão cadastrado. Cadastre os plantões (nome e horário) no /admin/.' }),
  );
};

/**
 * Memória de cálculo do mês: dias da vigência × horas do dia, SOS, adicional e custos.
 * @param {{calc: PlantaoCalc, qtd: number[], monthIndex: number}} props Props.
 * @returns {HTMLElement} Bloco.
 */
const monthSummary = ({ calc, qtd, monthIndex }) => {
  const detail = plantaoMonthDetail(calc, qtd, monthIndex);
  const { calendario, horasDia } = detail;
  const rows = WEEKDAYS_SHORT.map((day, index) => {
    const days = calendario.porDia[index];
    return h(
      'tr',
      {},
      h('th', { scope: 'row', text: WEEKDAYS_LONG[index] }),
      h('td', { class: 'num', text: formatQuantity(days) }),
      h('td', { class: 'num', text: `${formatQuantity(horasDia[index])} h` }),
      h('td', { class: 'num', text: `${formatQuantity(days * horasDia[index])} h` }),
    );
  });
  const holidayCount = calendario.feriados.length;
  const additionalRate = roundMoney(calc.valorHora * calc.adicionalPct / 100);
  return h(
    'div',
    { class: 'pl-summary' },
    h('div', { class: 'pl-summary-head' }, h('strong', { text: MONTHS_LONG[monthIndex] }), h('span', { text: `Vigência ${brDate(calendario.inicio)} a ${brDate(calendario.fim)} · ${calendario.dias} dias` })),
    h(
      'table',
      { class: 'pl-calc' },
      h('thead', {}, h('tr', {}, h('th', { text: 'Dia' }), h('th', { class: 'num', text: 'Dias' }), h('th', { class: 'num', text: 'Escala' }), h('th', { class: 'num', text: 'Horas' }))),
      h(
        'tbody',
        {},
        rows,
        h(
          'tr',
          { class: holidayCount ? 'pl-holiday-row' : '' },
          h('th', { scope: 'row', title: 'Feriados rodam com a escala de domingo', text: 'Feriados (escala de domingo)' }),
          h('td', { class: 'num', text: formatQuantity(holidayCount) }),
          h('td', { class: 'num', text: `${formatQuantity(horasDia[SUNDAY_INDEX])} h` }),
          h('td', { class: 'num', text: `${formatQuantity(holidayCount * horasDia[SUNDAY_INDEX])} h` }),
        ),
      ),
      h('tfoot', {}, h('tr', {}, h('th', { scope: 'row', text: 'Horas de plantão' }), h('td', { class: 'num', text: formatQuantity(calendario.dias) }), h('td', { class: 'num', text: `${formatQuantity(detail.horasSemana)} h/sem` }), h('td', { class: 'num', text: `${formatQuantity(detail.horasPlantao)} h` }))),
    ),
    holidayCount > 0 && h('p', { class: 'pl-holidays', text: calendario.feriados.map((holiday) => `${brDate(holiday.data).slice(0, 5)} ${holiday.nome || 'Feriado'}`).join(' · ') }),
    h(
      'dl',
      { class: 'pl-costs' },
      h('dt', { text: `Plantões · ${formatQuantity(detail.horasPlantao)} h × ${formatMoney(calc.valorHora)}` }),
      h('dd', { text: formatMoney(detail.custoPlantao) }),
      h('dt', { text: `SOS · ${formatQuantity(detail.horasSos)} h × ${formatMoney(calc.valorHora)}` }),
      h('dd', { text: formatMoney(detail.custoSos) }),
      h('dt', { text: `Adicional Natal/Ano Novo · ${formatQuantity(detail.horasAdicional)} h × ${formatMoney(additionalRate)} (+${formatQuantity(calc.adicionalPct)}%)` }),
      h('dd', { text: formatMoney(detail.custoAdicional) }),
      h('dt', { class: 'pl-total', text: 'Custo do mês' }),
      h('dd', { class: 'pl-total', text: formatMoney(detail.total) }),
    ),
  );
};

/**
 * Curva de calor da semana: plantonistas em serviço em cada hora (madrugada costuma ter 1).
 * @param {{calc: PlantaoCalc, qtd: number[]}} props Props.
 * @returns {HTMLElement} Bloco.
 */
const heatmap = ({ calc, qtd }) => {
  const grid = hourlyCoverage(calc, qtd);
  const max = Math.max(1, ...grid.flat());
  const night = grid.flatMap((row) => row.slice(0, 6));
  const nightMin = Math.min(...night);
  const nightMax = Math.max(...night);
  const nightText = nightMin === nightMax ? `${formatQuantity(nightMax)}` : `${formatQuantity(nightMin)} a ${formatQuantity(nightMax)}`;
  const peak = Math.max(...grid.flat());
  const hoursHead = Array.from({ length: 24 }, (_, hour) => h('span', { class: 'pl-heat-hour', text: hour % 3 === 0 ? String(hour).padStart(2, '0') : '' }));
  const rows = grid.map((row, day) => [
    h('span', { class: 'pl-heat-day', text: WEEKDAYS_SHORT[day] }),
    row.map((count, hour) => {
      const ratio = count / max;
      return h('span', {
        class: ['pl-heat-cell', ratio > 0.55 && 'is-strong', count === 0 && 'is-empty'],
        style: { '--heat': ratio.toFixed(3) },
        title: `${WEEKDAYS_LONG[day]} ${String(hour).padStart(2, '0')}h: ${count} plantonista${count === 1 ? '' : 's'}`,
        text: count === 0 ? '' : String(count),
      });
    }),
  ]);
  return h(
    'div',
    { class: 'pl-heat' },
    h('div', { class: 'pl-heat-title' }, h('strong', { text: 'Curva de calor · plantonistas por hora' }), h('span', { text: `Madrugada (00h–06h): ${nightText} · pico: ${formatQuantity(peak)}` })),
    h('div', { class: 'pl-heat-grid', role: 'img', 'aria-label': `Plantonistas por hora da semana. Madrugada: ${nightText}; pico: ${peak}.` }, h('span', {}), hoursHead, rows),
    h('p', { class: 'field-hint', text: 'Plantões que viram o dia (ex.: 19h a 07h) aparecem nas primeiras horas do dia seguinte. Feriados seguem a linha de domingo.' }),
  );
};

/**
 * Editor (ou visualização) de um mês: relação semanal, SOS, adicional, memória de cálculo e curva de calor.
 * @param {{calc: PlantaoCalc, qtd: number[], monthIndex: number, editable?: boolean,
 *   onChange?: function(number[]): void, onValidity?: function(boolean): void}} props Props.
 * @returns {HTMLElement} Bloco.
 */
const monthPanel = ({
  calc, qtd, monthIndex, editable = false, onChange, onValidity,
}) => {
  let current = [...qtd];
  const invalid = new Set();
  const summarySlot = h('div', {});
  const heatSlot = h('div', {});
  const paint = () => {
    clear(summarySlot).appendChild(monthSummary({ calc, qtd: current, monthIndex }));
    clear(heatSlot).appendChild(heatmap({ calc, qtd: current }));
  };
  const report = () => { if (onValidity) onValidity(invalid.size === 0); };
  const slots = calc.plantoes.length * DAYS;

  /**
   * Campo de horas do mês (SOS ou adicional).
   * @param {string} label Rótulo.
   * @param {number} offset 0 = SOS, 1 = adicional.
   * @param {string} hint Dica.
   * @returns {HTMLElement} Campo.
   */
  const hoursField = (label, offset, hint) => {
    const value = offset === 0 ? sosHours(calc, current) : additionalHours(calc, current);
    if (!editable) {
      return h('div', { class: 'pl-extra' }, h('span', { class: 'field-label', text: label }), h('strong', { text: `${formatQuantity(value)} h` }), h('span', { class: 'field-hint', text: hint }));
    }
    const key = `extra:${offset}`;
    const input = /** @type {HTMLInputElement} */ (h('input', {
      class: 'input pl-hours-input', inputmode: 'decimal', autocomplete: 'off', value: formatQuantity(value), 'aria-label': `${label} em ${MONTHS_LONG[monthIndex]}`,
    }));
    input.addEventListener('input', () => {
      const raw = input.value.replace(/h/i, '').trim();
      const parsed = raw === '' ? 0 : parseDecimal(raw);
      const valid = parsed !== null && parsed <= PLANTAO_LIMITS.MAX_MONTH_HOURS;
      input.classList.toggle('is-invalid', !valid);
      if (!valid) invalid.add(key);
      else invalid.delete(key);
      report();
      if (!valid) return;
      current = [...current];
      current[slots + offset] = roundMoney(parsed);
      paint();
      if (onChange) onChange([...current]);
    });
    return h('label', { class: 'field pl-extra' }, h('span', { class: 'field-label', text: label }), h('span', { class: 'pl-hours-box' }, input, h('span', { text: 'h' })), h('span', { class: 'field-hint', text: hint }));
  };

  const matrix = weekMatrix({
    calc,
    qtd: current,
    editable,
    monthIndex,
    onChange: (next) => {
      current = [...next.slice(0, slots), ...current.slice(slots)];
      paint();
      if (onChange) onChange([...current]);
    },
    onValidity: (valid) => {
      if (valid) invalid.delete('matrix');
      else invalid.add('matrix');
      report();
    },
  });
  paint();
  return h(
    'div',
    { class: 'pl-panel' },
    h(
      'div',
      { class: 'pl-panel-main' },
      h('div', { class: 'pl-section-title', text: `Relação de plantões por semana · ${MONTHS_LONG[monthIndex]}` }),
      editable && h('p', { class: 'field-hint', text: 'Informe quantos plantonistas cobrem cada plantão em cada dia (0 = sem plantão). A coluna Dom/Fer vale para domingos e feriados.' }),
      matrix,
      h(
        'div',
        { class: 'pl-extras' },
        hoursField('SOS (banco de horas emergencial)', 0, `Pago a ${formatMoney(calc.valorHora)}/h`),
        hoursField('Horas com adicional de Natal/Ano Novo', 1, `+${formatQuantity(calc.adicionalPct)}% sobre ${formatMoney(calc.valorHora)}/h (ex.: 12 h no Natal + 12 h no Ano Novo)`),
      ),
      heatSlot,
    ),
    h('div', { class: 'pl-panel-side' }, summarySlot),
  );
};

/**
 * Tabela anual (uma linha por mês) para justificar o total: dias, feriados, horas e custo.
 * @param {{item: BudgetItem, selected?: number, onSelect?: function(number): void}} props Props.
 * @returns {HTMLElement} Tabela.
 */
const yearTable = ({ item, selected = -1, onSelect }) => {
  const calc = /** @type {PlantaoCalc} */ (item.calculo);
  const details = item.meses.map((month, index) => plantaoMonthDetail(calc, month.qtd, index));
  const sum = (key) => roundMoney(details.reduce((acc, detail) => acc + detail[key], 0));
  const sumCalendar = (key) => details.reduce((acc, detail) => acc + (key === 'feriados' ? detail.calendario.feriados.length : detail.calendario.dias), 0);
  return h(
    'div',
    { class: 'pl-year-wrap' },
    h(
      'table',
      { class: 'pl-year' },
      h('thead', {}, h(
        'tr',
        {},
        h('th', { scope: 'col', text: 'Mês' }),
        h('th', { scope: 'col', text: 'Vigência' }),
        h('th', { scope: 'col', class: 'num', text: 'Dias' }),
        h('th', { scope: 'col', class: 'num', text: 'Feriados' }),
        h('th', { scope: 'col', class: 'num', text: 'h/semana' }),
        h('th', { scope: 'col', class: 'num', text: 'Horas plantão' }),
        h('th', { scope: 'col', class: 'num', text: 'SOS (h)' }),
        h('th', { scope: 'col', class: 'num', text: 'Adicional (h)' }),
        h('th', { scope: 'col', class: 'num', text: 'Custo (R$)' }),
      )),
      h('tbody', {}, details.map((detail, index) => h(
        'tr',
        { class: index === selected && 'is-selected' },
        h('th', { scope: 'row' }, onSelect
          ? h('button', {
            type: 'button', class: 'link-btn', text: MONTHS_SHORT[index], title: `Ver a escala de ${MONTHS_LONG[index]}`, onClick: () => onSelect(index),
          })
          : MONTHS_SHORT[index]),
        h('td', { class: 'pl-range', text: `${brDate(detail.calendario.inicio).slice(0, 5)} a ${brDate(detail.calendario.fim).slice(0, 5)}` }),
        h('td', { class: 'num', text: formatQuantity(detail.calendario.dias) }),
        h('td', { class: 'num', text: formatQuantity(detail.calendario.feriados.length) }),
        h('td', { class: 'num', text: formatQuantity(detail.horasSemana) }),
        h('td', { class: 'num', text: formatQuantity(detail.horasPlantao) }),
        h('td', { class: 'num', text: formatQuantity(detail.horasSos) }),
        h('td', { class: 'num', text: formatQuantity(detail.horasAdicional) }),
        h('td', { class: 'num pl-cost', text: formatDecimal(detail.total) }),
      ))),
      h('tfoot', {}, h(
        'tr',
        {},
        h('th', { scope: 'row', text: 'Ano' }),
        h('td', {}),
        h('td', { class: 'num', text: formatQuantity(sumCalendar('dias')) }),
        h('td', { class: 'num', text: formatQuantity(sumCalendar('feriados')) }),
        h('td', {}),
        h('td', { class: 'num', text: formatQuantity(sum('horasPlantao')) }),
        h('td', { class: 'num', text: formatQuantity(sum('horasSos')) }),
        h('td', { class: 'num', text: formatQuantity(sum('horasAdicional')) }),
        h('td', { class: 'num pl-cost', text: formatDecimal(sum('total')) }),
      )),
    ),
  );
};

export {
  shiftLabel,
  monthTabs,
  weekMatrix,
  monthSummary,
  heatmap,
  monthPanel,
  yearTable,
};
