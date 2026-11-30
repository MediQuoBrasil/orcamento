/**
 * @fileoverview Drawer de criação/edição de item: dados, como o custo é calculado (valor fixo,
 * headcount × valor, reajuste do valor/hora, base + progressão, base + % progressivo ou escala de
 * plantões), parâmetros do cálculo, 12 meses,
 * ferramentas de preenchimento rápido, prévia anual e justificativa.
 */

import { h, clear, icon } from '../core/dom.js';
import {
  MONTHS_SHORT, MONTHS_LONG, formatMoney, formatDecimal, formatQuantity, parseDecimal, toInputValue, roundMoney,
} from '../core/format.js';
import {
  itemMonthValues, itemYearTotal, sortedCategories, newId, STATUS,
} from '../core/model.js';
import {
  ITEM_TYPES, TYPE_META, TYPE_ORDER, CALC_LIMITS, isUnitPriced, convertItem, emptyMonths, normalizeMonth,
  recomputeMonths, monthCost, hourlyTotals, hourlyRateDiff, weeklyHours, monthPercent, plantaoTotals, brDate,
} from '../core/calc.js';
import {
  DAYS, PLANTAO_LIMITS, shiftHours, isIsoDate, qtdWithShift, qtdWithoutShift, buildPlantaoQtd, scheduleSlice,
} from '../core/plantao.js';
import {
  REFERENCE_SHIFTS, REFERENCE_HOLIDAYS, REFERENCE_SOS_HOURS, REFERENCE_ADDITIONAL_HOURS, christmasMonthIndex,
} from '../core/plantao-ref.js';
import {
  shiftLabel, monthTabs, monthPanel, yearTable,
} from '../core/plantao-ui.js';
import { sparkBars } from '../core/charts.js';
import { pushLayer, confirmDialog, showToast } from '../core/ui.js';

/** @typedef {import('../core/types.js').BudgetItem} BudgetItem */
/** @typedef {import('../core/types.js').BudgetSnapshot} BudgetSnapshot */
/** @typedef {import('../core/types.js').ItemType} ItemType */
/** @typedef {import('../core/types.js').MonthEntry} MonthEntry */
/** @typedef {import('../core/types.js').HourlyCalc} HourlyCalc */
/** @typedef {import('../core/types.js').ProgressionCalc} ProgressionCalc */
/** @typedef {import('../core/types.js').PercentCalc} PercentCalc */
/** @typedef {import('../core/types.js').PlantaoCalc} PlantaoCalc */

const LIMITS = Object.freeze({ NAME: 120, DETAIL: 160, JUSTIFICATION: 2000 });

/**
 * @typedef {Object} DrawerOptions
 * @property {BudgetSnapshot} snapshot
 * @property {?BudgetItem} item Item existente (null = novo).
 * @property {string} categoryId Categoria padrão para item novo.
 * @property {function(BudgetItem): Promise<boolean>} onSave Retorna true se salvou.
 * @property {function(BudgetItem): Promise<boolean>} [onDelete]
 * @property {function(BudgetItem): void} [onDuplicate]
 * @property {BudgetItem} [prefill] Rascunho inicial para item novo (ex.: duplicação).
 */

/**
 * Cria um rascunho de item novo.
 * @param {string} categoryId Categoria.
 * @returns {BudgetItem} Rascunho.
 */
const blankItem = (categoryId) => ({
  id: newId(),
  categoriaId: categoryId,
  nome: '',
  detalhe: '',
  tipo: ITEM_TYPES.FIXED,
  calculo: null,
  ordem: 0,
  justificativa: '',
  status: STATUS.PENDING,
  motivoDecisao: '',
  decididoPor: '',
  decididoEm: '',
  criadoEm: '',
  atualizadoEm: '',
  meses: emptyMonths(ITEM_TYPES.FIXED, null),
});

/**
 * Select de meses.
 * @param {number} selected Índice selecionado.
 * @param {string} label Rótulo acessível.
 * @returns {HTMLSelectElement} Select.
 */
const monthSelect = (selected, label) => /** @type {HTMLSelectElement} */ (h(
  'select',
  { class: 'select', 'aria-label': label },
  MONTHS_LONG.map((name, index) => h('option', { value: String(index), text: name, selected: index === selected })),
));

/**
 * Nome exibido de uma progressão.
 * @param {{nome: string}} driver Progressão.
 * @param {number} index Posição.
 * @returns {string} Nome.
 */
const driverName = (driver, index) => driver.nome.trim() || `Progressão ${index + 1}`;

/**
 * Nome exibido de um profissional (reajuste do valor/hora).
 * @param {{nome: string}} person Profissional.
 * @param {number} index Posição.
 * @returns {string} Nome.
 */
const personName = (person, index) => person.nome.trim() || `Profissional ${index + 1}`;

/**
 * Select de hora cheia (00h–23h).
 * @param {number} selected Hora selecionada.
 * @param {string} label Rótulo acessível.
 * @returns {HTMLSelectElement} Select.
 */
const hourSelect = (selected, label) => /** @type {HTMLSelectElement} */ (h(
  'select',
  { class: 'select pl-hour-select', 'aria-label': label },
  Array.from({ length: 24 }, (_, hour) => h('option', { value: String(hour), text: `${String(hour).padStart(2, '0')}h`, selected: hour === selected % 24 })),
));

/**
 * Aplica a escala de referência (portal, 353 h/semana) ao item: plantões, feriados de 2027 (se o ano
 * for 2027), SOS de 20 h/mês e 24 h de adicional no mês do Natal/Ano Novo.
 * @param {BudgetItem} item Item do tipo plantao (mutado).
 * @returns {void}
 */
const applyReferenceSchedule = (item) => {
  const calc = /** @type {PlantaoCalc} */ (item.calculo);
  calc.plantoes = REFERENCE_SHIFTS.map((shift) => ({ nome: shift.nome, inicio: shift.inicio, fim: shift.fim }));
  if (calc.ano === 2027) calc.feriados = REFERENCE_HOLIDAYS.map((holiday) => ({ ...holiday }));
  const christmas = christmasMonthIndex(calc.inicioVigencia);
  const counts = REFERENCE_SHIFTS.map((shift) => [...shift.dias]);
  item.meses = item.meses.map((_, index) => normalizeMonth(
    { qtd: buildPlantaoQtd(counts, REFERENCE_SOS_HOURS, index === christmas ? REFERENCE_ADDITIONAL_HOURS : 0) },
    item.tipo,
    calc,
    index,
  ));
};

/**
 * Abre o drawer do item.
 * @param {DrawerOptions} options Opções.
 * @returns {void}
 */
const openItemDrawer = ({
  snapshot, item, categoryId, onSave, onDelete, onDuplicate, prefill,
}) => {
  const isNew = !item;
  /** @type {BudgetItem} */
  const draft = item ? structuredClone(item) : (prefill || blankItem(categoryId));
  const initialJson = JSON.stringify(draft);
  const invalid = new Set();
  const categories = sortedCategories(snapshot);
  const colorOf = () => (categories.find((category) => category.id === draft.categoriaId) || { cor: 1 }).cor;
  const progression = () => /** @type {ProgressionCalc} */ (draft.calculo);
  const hourly = () => /** @type {HourlyCalc} */ (draft.calculo);
  const percent = () => /** @type {PercentCalc} */ (draft.calculo);
  const plantao = () => /** @type {PlantaoCalc} */ (draft.calculo);
  let plantaoMonthIndex = 0;

  // ─── Campos básicos ─────────────────────────────────────
  const nameInput = /** @type {HTMLInputElement} */ (h('input', {
    class: 'input', id: 'itemName', maxlength: LIMITS.NAME, value: draft.nome, placeholder: 'Ex.: Psicologia, Google Workspace…', required: true,
  }));
  const detailInput = /** @type {HTMLInputElement} */ (h('input', {
    class: 'input', id: 'itemDetail', maxlength: LIMITS.DETAIL, value: draft.detalhe, placeholder: 'Ex.: Licença por usuário',
  }));
  const categorySelect = /** @type {HTMLSelectElement} */ (h(
    'select',
    { class: 'select', id: 'itemCategory' },
    categories.map((category) => h('option', { value: category.id, text: category.nome, selected: category.id === draft.categoriaId })),
  ));
  const justificationInput = /** @type {HTMLTextAreaElement} */ (h('textarea', {
    class: 'textarea', id: 'itemJustification', maxlength: LIMITS.JUSTIFICATION, value: draft.justificativa, placeholder: 'Por que este custo é necessário? Quem aprova verá este texto.', rows: 4,
  }));
  const justificationCount = h('span', { class: 'field-hint' });
  const updateCount = () => { justificationCount.textContent = `${justificationInput.value.length}/${LIMITS.JUSTIFICATION} · opcional`; };
  updateCount();

  nameInput.addEventListener('input', () => { draft.nome = nameInput.value; nameInput.classList.remove('is-invalid'); });
  detailInput.addEventListener('input', () => { draft.detalhe = detailInput.value; });
  categorySelect.addEventListener('change', () => { draft.categoriaId = categorySelect.value; renderPreview(); }); // eslint-disable-line no-use-before-define
  justificationInput.addEventListener('input', () => { draft.justificativa = justificationInput.value; updateCount(); });

  // ─── Regiões dinâmicas ──────────────────────────────────
  const preview = h('div', { class: 'preview-card' });
  const typeGroup = h('div', { class: 'segmented type-segmented', role: 'group', 'aria-label': 'Como o custo é calculado' });
  const typeHint = h('span', { class: 'field-hint' });
  const params = h('div', { class: 'calc-params' });
  const tools = h('div', { class: 'tools' });
  const grid = h('div', {});

  /**
   * Input numérico pt-BR validado ao digitar (inválido fica vermelho e bloqueia o salvar).
   * @param {{value: ?number, key: string, label: string, onValue: function(?number): void,
   *   money?: boolean, className?: string, placeholder?: string}} props Props.
   * @returns {HTMLInputElement} Input.
   */
  const numberInput = ({
    value, key, label, onValue, money = true, className = '', placeholder = '',
  }) => {
    const format = (number) => {
      if (number === null) return '';
      return money ? toInputValue(number) : formatQuantity(number);
    };
    let current = value;
    const input = /** @type {HTMLInputElement} */ (h('input', {
      class: ['input', money && 'input-money', className],
      inputmode: 'decimal',
      autocomplete: 'off',
      'aria-label': label,
      placeholder,
      value: format(value),
    }));
    input.addEventListener('input', () => {
      const raw = input.value.trim();
      let parsed = parseDecimal(raw);
      if (raw === '') parsed = 0;
      else if (parsed === null) {
        invalid.add(key);
        input.classList.add('is-invalid');
        return;
      }
      invalid.delete(key);
      input.classList.remove('is-invalid');
      current = parsed === null ? null : roundMoney(parsed);
      onValue(current);
    });
    input.addEventListener('blur', () => { if (!invalid.has(key)) input.value = format(current); });
    return input;
  };

  /**
   * Prévia do total anual.
   * @returns {void}
   */
  function renderPreview() {
    const total = itemYearTotal(draft);
    const values = itemMonthValues(draft);
    const activeMonths = values.filter((value) => value > 0).length;
    let sub = `${activeMonths} ${activeMonths === 1 ? 'mês' : 'meses'} com custo · média ${formatMoney(total / 12)}/mês`;
    if (draft.tipo === ITEM_TYPES.HOURLY) {
      const totals = hourlyTotals(draft);
      const calc = hourly();
      sub = `${formatQuantity(totals.hours)} h no ano × ${formatMoney(hourlyRateDiff(calc))}/h de reajuste (${formatMoney(calc.valorAtual)} → ${formatMoney(calc.valorNovo)}) · média ${formatMoney(total / 12)}/mês`;
    } else if (draft.tipo === ITEM_TYPES.PROGRESSION) {
      const baseYear = roundMoney(progression().base * 12);
      sub = `Base ${formatMoney(baseYear)}/ano + progressões ${formatMoney(roundMoney(total - baseYear))}/ano`;
    } else if (draft.tipo === ITEM_TYPES.PERCENT) {
      const baseYear = roundMoney(percent().base * 12);
      const first = monthPercent(draft.meses[0].qtd);
      const last = monthPercent(draft.meses[11].qtd);
      sub = `Base ${formatMoney(baseYear)}/ano + aumentos ${formatMoney(roundMoney(total - baseYear))}/ano · Jan +${formatQuantity(first)}% → Dez +${formatQuantity(last)}%`;
    } else if (draft.tipo === ITEM_TYPES.PLANTAO) {
      const totals = plantaoTotals(draft);
      sub = `${formatQuantity(totals.horasPlantao)} h de plantão + ${formatQuantity(totals.horasSos)} h de SOS × ${formatMoney(plantao().valorHora)} + adicional ${formatMoney(totals.custoAdicional)} · média ${formatMoney(total / 12)}/mês`;
    }
    clear(preview).append(
      h(
        'div',
        {},
        h('div', { class: 'eyebrow', text: `Total no ano ${snapshot.config.ano}` }),
        h('div', { class: 'preview-total', text: formatMoney(total) }),
        h('div', { class: 'preview-sub', text: sub }),
      ),
      sparkBars(values, colorOf(), { width: 150, height: 44 }),
    );
  }

  // ─── Grade dos meses ────────────────────────────────────

  /**
   * Grade para valor fixo e tipos por unidade (cards por mês).
   * @returns {HTMLElement} Grade.
   */
  const renderCardsGrid = () => {
    const unitPriced = isUnitPriced(draft.tipo);
    const meta = TYPE_META[draft.tipo];
    const wrap = h('div', { class: 'month-grid' });
    MONTHS_SHORT.forEach((label, index) => {
      const month = draft.meses[index];
      if (!unitPriced) {
        wrap.appendChild(h(
          'div',
          { class: 'month-card' },
          h('div', { class: 'month-label' }, h('span', { text: label })),
          numberInput({
            value: month.valor,
            key: `${index}:valor`,
            label: `Valor de ${MONTHS_LONG[index]}`,
            onValue: (value) => { month.valor = value; renderPreview(); },
          }),
        ));
        return;
      }
      const result = h('div', { class: 'month-result', text: `= ${formatMoney(month.valor)}` });
      const update = () => {
        month.valor = monthCost(month, draft);
        result.textContent = `= ${formatMoney(month.valor)}`;
        renderPreview();
      };
      wrap.appendChild(h(
        'div',
        { class: 'month-card' },
        h('div', { class: 'month-label' }, h('span', { text: label })),
        h(
          'div',
          { class: 'month-hc' },
          numberInput({
            value: month.hc, key: `${index}:hc`, money: false, label: `${meta.qtyLabel} de ${MONTHS_LONG[index]}`, onValue: (value) => { month.hc = value; update(); },
          }),
          h('span', { text: '×' }),
          numberInput({
            value: month.unitario, key: `${index}:unit`, label: `${meta.unitLabel} de ${MONTHS_LONG[index]}`, onValue: (value) => { month.unitario = value; update(); },
          }),
        ),
        result,
      ));
    });
    return wrap;
  };

  /**
   * Grade da progressão: uma linha por mês, uma coluna de quantidade por progressão.
   * @returns {HTMLElement} Tabela.
   */
  const renderProgressionGrid = () => {
    const calc = progression();
    const costCells = [];
    const sumCells = calc.progressoes.map(() => h('td', { class: 'num' }));
    const totalCell = h('td', { class: 'num prog-cost' });
    const refreshTotals = () => {
      sumCells.forEach((cell, driverIndex) => {
        cell.textContent = formatQuantity(roundMoney(draft.meses.reduce((sum, month) => sum + (month.qtd[driverIndex] || 0), 0)));
      });
      totalCell.textContent = formatMoney(itemYearTotal(draft));
    };
    const body = h('tbody', {}, MONTHS_SHORT.map((label, index) => {
      const month = draft.meses[index];
      const cost = h('td', { class: 'num prog-cost', text: formatMoney(month.valor) });
      costCells.push(cost);
      return h(
        'tr',
        {},
        h('th', { scope: 'row', text: label }),
        calc.progressoes.map((driver, driverIndex) => h('td', {}, numberInput({
          value: month.qtd[driverIndex],
          key: `${index}:q${driverIndex}`,
          money: false,
          className: 'input-qty',
          label: `Quantidade de ${driverName(driver, driverIndex)} em ${MONTHS_LONG[index]}`,
          onValue: (value) => {
            month.qtd[driverIndex] = value;
            month.valor = monthCost(month, draft);
            cost.textContent = formatMoney(month.valor);
            refreshTotals();
            renderPreview();
          },
        }))),
        cost,
      );
    }));
    refreshTotals();
    return h(
      'div',
      { class: 'prog-grid-wrap' },
      h(
        'table',
        { class: 'prog-grid' },
        h('thead', {}, h(
          'tr',
          {},
          h('th', { scope: 'col', text: 'Mês' }),
          calc.progressoes.map((driver, driverIndex) => h(
            'th',
            { scope: 'col' },
            h('span', { class: 'driver-th-name', dataset: { driver: driverIndex }, text: driverName(driver, driverIndex) }),
            h('small', { text: `${formatMoney(driver.unitario)}/un.` }),
          )),
          h('th', { scope: 'col' }, 'Custo do mês', h('small', { text: `base ${formatMoney(calc.base)}` })),
        )),
        body,
        h('tfoot', {}, h('tr', {}, h('th', { scope: 'row', text: 'Ano' }), sumCells, totalCell)),
      ),
      calc.progressoes.length === 0 && h('p', { class: 'field-hint prog-empty', text: 'Sem progressões, o custo de cada mês é só o valor base. Adicione uma progressão acima para informar quantidades por mês.' }),
    );
  };

  /**
   * Grade do reajuste do valor/hora: uma linha por mês, uma coluna de horas semanais por profissional.
   * @returns {HTMLElement} Tabela.
   */
  const renderHourlyGrid = () => {
    const calc = hourly();
    const yearHours = calc.profissionais.map(() => h('td', { class: 'num' }));
    const yearMonthHours = h('td', { class: 'num' });
    const totalCell = h('td', { class: 'num prog-cost' });
    const refreshTotals = () => {
      yearHours.forEach((cell, personIndex) => {
        const hours = draft.meses.reduce((sum, month) => sum + (month.qtd[personIndex] || 0) * calc.semanasMes, 0);
        cell.textContent = `${formatQuantity(roundMoney(hours))} h`;
      });
      yearMonthHours.textContent = `${formatQuantity(roundMoney(draft.meses.reduce((sum, month) => sum + (month.hc || 0), 0)))} h`;
      totalCell.textContent = formatDecimal(itemYearTotal(draft));
    };
    const body = h('tbody', {}, MONTHS_SHORT.map((label, index) => {
      const monthHours = h('td', { class: 'num' });
      const cost = h('td', { class: 'num prog-cost' });
      const paint = () => {
        const month = draft.meses[index];
        monthHours.textContent = `${formatQuantity(month.hc)} h`;
        monthHours.title = `${formatQuantity(weeklyHours(month.qtd))} h/semana × ${formatQuantity(calc.semanasMes)} semanas`;
        cost.textContent = formatDecimal(month.valor);
      };
      paint();
      return h(
        'tr',
        {},
        h('th', { scope: 'row', text: label }),
        calc.profissionais.map((person, personIndex) => h('td', {}, numberInput({
          value: draft.meses[index].qtd[personIndex],
          key: `${index}:p${personIndex}`,
          money: false,
          className: 'input-qty input-hours',
          label: `Horas semanais de ${personName(person, personIndex)} em ${MONTHS_LONG[index]}`,
          onValue: (value) => {
            const qtd = [...draft.meses[index].qtd];
            qtd[personIndex] = value;
            draft.meses[index] = normalizeMonth({ qtd }, draft.tipo, calc);
            paint();
            refreshTotals();
            renderPreview();
          },
        }))),
        monthHours,
        cost,
      );
    }));
    refreshTotals();
    return h(
      'div',
      { class: 'prog-grid-wrap' },
      h(
        'table',
        { class: 'prog-grid' },
        h('thead', {}, h(
          'tr',
          {},
          h('th', { scope: 'col', text: 'Mês' }),
          calc.profissionais.map((person, personIndex) => h(
            'th',
            { scope: 'col' },
            h('span', { class: 'driver-th-name', dataset: { person: personIndex }, text: personName(person, personIndex) }),
            h('small', { text: 'h/semana' }),
          )),
          h('th', { scope: 'col' }, 'Horas no mês', h('small', { text: `Σ h/sem × ${formatQuantity(calc.semanasMes)}` })),
          h('th', { scope: 'col' }, 'Custo (R$)', h('small', { text: `× ${formatMoney(hourlyRateDiff(calc))}/h` })),
        )),
        body,
        h('tfoot', {}, h('tr', {}, h('th', { scope: 'row', text: 'Ano' }), yearHours, yearMonthHours, totalCell)),
      ),
      calc.profissionais.length === 0 && h('p', { class: 'field-hint prog-empty', text: 'Adicione os profissionais acima para informar as horas semanais de cada um.' }),
    );
  };

  /**
   * Grade do base + % progressivo: uma linha por mês com o percentual de aumento sobre a base.
   * @returns {HTMLElement} Tabela.
   */
  const renderPercentGrid = () => {
    const calc = percent();
    const totalCell = h('td', { class: 'num prog-cost' });
    const increaseCell = h('td', { class: 'num' });
    const refreshTotals = () => {
      const total = itemYearTotal(draft);
      totalCell.textContent = formatMoney(total);
      increaseCell.textContent = `+${formatMoney(roundMoney(total - calc.base * 12))}`;
    };
    const body = h('tbody', {}, MONTHS_SHORT.map((label, index) => {
      const increase = h('td', { class: 'num' });
      const cost = h('td', { class: 'num prog-cost' });
      const paint = () => {
        const month = draft.meses[index];
        increase.textContent = `+${formatMoney(roundMoney(month.valor - calc.base))}`;
        cost.textContent = formatMoney(month.valor);
      };
      paint();
      const key = `${index}:pct`;
      const input = numberInput({
        value: monthPercent(draft.meses[index].qtd),
        key,
        money: false,
        className: 'input-qty',
        label: `Percentual de aumento sobre a base em ${MONTHS_LONG[index]}`,
        onValue: (value) => {
          if (value > CALC_LIMITS.MAX_PERCENT) {
            invalid.add(key);
            input.classList.add('is-invalid');
            return;
          }
          draft.meses[index] = normalizeMonth({ qtd: [value] }, draft.tipo, calc);
          paint();
          refreshTotals();
          renderPreview();
        },
      });
      return h('tr', {}, h('th', { scope: 'row', text: label }), h('td', {}, input), increase, cost);
    }));
    refreshTotals();
    return h(
      'div',
      { class: 'prog-grid-wrap' },
      h(
        'table',
        { class: 'prog-grid' },
        h('thead', {}, h(
          'tr',
          {},
          h('th', { scope: 'col', text: 'Mês' }),
          h('th', { scope: 'col' }, '% de aumento', h('small', { text: 'sobre a base' })),
          h('th', { scope: 'col' }, 'Aumento', h('small', { text: 'R$ no mês' })),
          h('th', { scope: 'col' }, 'Custo do mês', h('small', { text: `base ${formatMoney(calc.base)}` })),
        )),
        body,
        h('tfoot', {}, h('tr', {}, h('th', { scope: 'row', text: 'Ano' }), h('td', {}), increaseCell, totalCell)),
      ),
    );
  };

  /**
   * Grade da escala de plantões: seletor de mês, relação semanal editável do mês (com SOS, adicional,
   * memória de cálculo e curva de calor) e tabela anual.
   * @returns {HTMLElement} Bloco.
   */
  const renderPlantaoGrid = () => {
    const calc = plantao();
    const index = plantaoMonthIndex;
    const yearSlot = h('div', {});
    const selectMonth = (next) => {
      plantaoMonthIndex = next;
      renderGrid(); // eslint-disable-line no-use-before-define
    };
    const paintYear = () => clear(yearSlot).appendChild(yearTable({ item: draft, selected: index, onSelect: selectMonth }));
    paintYear();
    return h(
      'div',
      { class: 'pl-admin-grid' },
      monthTabs({ selected: index, onSelect: selectMonth }),
      monthPanel({
        calc,
        qtd: draft.meses[index].qtd,
        monthIndex: index,
        editable: true,
        onChange: (qtd) => {
          draft.meses[index] = normalizeMonth({ qtd }, draft.tipo, calc, index);
          paintYear();
          renderPreview();
        },
        onValidity: (valid) => {
          if (valid) invalid.delete(`${index}:plantao`);
          else invalid.add(`${index}:plantao`);
        },
      }),
      h('div', { class: 'pl-section-title', text: 'Resumo do ano (clique no mês para ver ou editar a escala)' }),
      yearSlot,
    );
  };

  /**
   * Grade dos 12 meses conforme o tipo.
   * @returns {void}
   */
  function renderGrid() {
    [...invalid].filter((key) => /^\d+:/.test(key)).forEach((key) => invalid.delete(key));
    let content = renderCardsGrid;
    if (draft.tipo === ITEM_TYPES.PROGRESSION) content = renderProgressionGrid;
    if (draft.tipo === ITEM_TYPES.HOURLY) content = renderHourlyGrid;
    if (draft.tipo === ITEM_TYPES.PERCENT) content = renderPercentGrid;
    if (draft.tipo === ITEM_TYPES.PLANTAO) content = renderPlantaoGrid;
    clear(grid).appendChild(content());
  }

  /**
   * Aplica uma transformação aos meses e re-renderiza.
   * @param {function(MonthEntry, number): MonthEntry} fn Transformação.
   * @returns {void}
   */
  const applyToMonths = (fn) => {
    draft.meses = draft.meses.map((month, index) => {
      const next = fn({ ...month, qtd: month.qtd ? [...month.qtd] : null }, index);
      if (draft.tipo === ITEM_TYPES.HOURLY || draft.tipo === ITEM_TYPES.PERCENT || draft.tipo === ITEM_TYPES.PLANTAO) {
        return normalizeMonth(next, draft.tipo, draft.calculo, index);
      }
      next.valor = monthCost(next, draft);
      return next;
    });
    renderGrid();
    renderPreview();
  };

  // ─── Parâmetros do cálculo ──────────────────────────────

  /**
   * Parâmetros do reajuste do valor/hora: valores atual e novo, semanas por mês e profissionais.
   * @param {?number} focusPerson Profissional cujo nome recebe o foco após renderizar.
   * @returns {void}
   */
  const renderHourlyParams = (focusPerson) => {
    const calc = hourly();
    const afterCalcChange = () => {
      recomputeMonths(draft);
      renderGrid();
      renderPreview();
    };
    const personRows = calc.profissionais.map((person, index) => {
      const nameField = /** @type {HTMLInputElement} */ (h('input', {
        class: 'input driver-name person-name',
        maxlength: CALC_LIMITS.DRIVER_NAME,
        value: person.nome,
        placeholder: 'Ex.: Thamyres',
        'aria-label': `Nome do profissional ${index + 1}`,
      }));
      // Atualiza os rótulos da tabela e das ferramentas no lugar (sem re-renderizar e perder o foco).
      nameField.addEventListener('input', () => {
        person.nome = nameField.value;
        nameField.classList.remove('is-invalid');
        const label = personName(person, index);
        grid.querySelectorAll(`.driver-th-name[data-person="${index}"]`).forEach((el) => { el.textContent = label; });
        tools.querySelectorAll(`option[data-person="${index}"]`).forEach((el) => { el.textContent = label; });
      });
      return h(
        'div',
        { class: 'driver-row' },
        nameField,
        h('button', {
          type: 'button',
          class: 'icon-btn',
          title: 'Remover profissional',
          'aria-label': `Remover ${personName(person, index)}`,
          onClick: () => {
            calc.profissionais.splice(index, 1);
            draft.meses.forEach((month) => month.qtd.splice(index, 1));
            afterCalcChange();
            renderParams(); // eslint-disable-line no-use-before-define
            renderTools(); // eslint-disable-line no-use-before-define
          },
        }, icon('trash')),
      );
    });
    const full = calc.profissionais.length >= CALC_LIMITS.MAX_PROFESSIONALS;
    const weeksInput = numberInput({
      value: calc.semanasMes,
      key: 'param:semanasMes',
      money: false,
      label: 'Semanas por mês',
      onValue: (value) => {
        const valid = value >= CALC_LIMITS.MIN_WEEKS && value <= CALC_LIMITS.MAX_WEEKS;
        weeksInput.classList.toggle('is-invalid', !valid);
        if (!valid) {
          invalid.add('param:semanasMes');
          return;
        }
        calc.semanasMes = value;
        afterCalcChange();
      },
    });
    params.append(
      h(
        'div',
        { class: 'form-row hourly-rates' },
        h(
          'label',
          { class: 'field params-field' },
          h('span', { class: 'field-label', text: 'Valor atual da hora (R$)' }),
          numberInput({
            value: calc.valorAtual, key: 'param:valorAtual', label: 'Valor atual da hora', placeholder: 'Ex.: 30,00', onValue: (value) => { calc.valorAtual = value; afterCalcChange(); },
          }),
        ),
        h(
          'label',
          { class: 'field params-field' },
          h('span', { class: 'field-label', text: 'Valor novo da hora (R$)' }),
          numberInput({
            value: calc.valorNovo, key: 'param:valorNovo', label: 'Valor novo da hora', placeholder: 'Ex.: 35,00', onValue: (value) => { calc.valorNovo = value; afterCalcChange(); },
          }),
        ),
        h(
          'label',
          { class: 'field params-field' },
          h('span', { class: 'field-label', text: 'Semanas por mês' }),
          weeksInput,
        ),
      ),
      h('span', { class: 'field-hint', text: 'O orçamento considera só a diferença: horas do mês × (valor novo − valor atual). Horas do mês = horas semanais × semanas por mês.' }),
      h(
        'div',
        { class: 'field' },
        h('span', { class: 'field-label', text: 'Profissionais' }),
        h('span', { class: 'field-hint', text: 'As horas semanais de cada profissional, mês a mês, vão na tabela abaixo. Se alguém aumentar as horas durante o ano, altere a partir do mês da mudança.' }),
        h('div', { class: 'driver-list' }, personRows),
        h('button', {
          type: 'button',
          class: 'btn btn-secondary btn-sm add-driver',
          disabled: full,
          title: full ? `Máximo de ${CALC_LIMITS.MAX_PROFESSIONALS} profissionais` : 'Adicionar profissional',
          onClick: () => {
            calc.profissionais.push({ nome: '' });
            draft.meses.forEach((month) => month.qtd.push(0));
            afterCalcChange();
            renderParams(calc.profissionais.length - 1); // eslint-disable-line no-use-before-define
            renderTools(); // eslint-disable-line no-use-before-define
          },
        }, icon('plus'), 'Adicionar profissional'),
      ),
    );
    if (focusPerson !== null) {
      const target = /** @type {?HTMLInputElement} */ (params.querySelectorAll('.person-name')[focusPerson]);
      if (target) target.focus();
    }
  };

  /**
   * Parâmetros do base + % progressivo: valor base mensal.
   * @returns {void}
   */
  const renderPercentParams = () => {
    const calc = percent();
    params.append(h(
      'label',
      { class: 'field params-field' },
      h('span', { class: 'field-label', text: 'Valor base (R$ por mês)' }),
      numberInput({
        value: calc.base,
        key: 'param:base',
        label: 'Valor base mensal',
        placeholder: 'Ex.: 10.000,00',
        onValue: (value) => {
          calc.base = value;
          recomputeMonths(draft);
          renderGrid();
          renderPreview();
        },
      }),
      h('span', { class: 'field-hint', text: 'Ex.: quanto o serviço custa hoje por mês. O percentual de cada mês incide sempre sobre esta base (aumento linear, não composto): custo do mês = base × (1 + % do mês). Os percentuais vão na tabela abaixo.' }),
    ));
  };

  /**
   * Parâmetros da escala de plantões: valor da hora, adicional, calendário (ano e início da vigência),
   * feriados e plantões cadastrados.
   * @param {?number} focusShift Plantão cujo nome recebe o foco após renderizar.
   * @returns {void}
   */
  const renderPlantaoParams = (focusShift) => {
    const calc = plantao();
    const afterCalcChange = () => {
      recomputeMonths(draft);
      renderGrid();
      renderPreview();
    };
    // Inteiro sem separador de milhar (ano "2027", dia "21"); inválido fica vermelho e bloqueia o salvar.
    const intField = (key, value, label, min, max, apply) => {
      const input = /** @type {HTMLInputElement} */ (h('input', {
        class: 'input', inputmode: 'numeric', autocomplete: 'off', 'aria-label': label, value: String(value),
      }));
      input.addEventListener('input', () => {
        const raw = input.value.trim();
        const next = /^\d+$/.test(raw) ? Number(raw) : Number.NaN;
        const valid = Number.isInteger(next) && next >= min && next <= max;
        input.classList.toggle('is-invalid', !valid);
        if (!valid) {
          invalid.add(key);
          return;
        }
        invalid.delete(key);
        apply(next);
        afterCalcChange();
      });
      return input;
    };
    const pctInput = numberInput({
      value: calc.adicionalPct,
      key: 'param:adicionalPct',
      money: false,
      label: 'Adicional de Natal/Ano Novo (%)',
      onValue: (value) => {
        const valid = value <= PLANTAO_LIMITS.MAX_ADDITIONAL_PCT;
        pctInput.classList.toggle('is-invalid', !valid);
        if (!valid) {
          invalid.add('param:adicionalPct');
          return;
        }
        calc.adicionalPct = value;
        afterCalcChange();
      },
    });

    // Feriados.
    const holidayDate = /** @type {HTMLInputElement} */ (h('input', { class: 'input', type: 'date', 'aria-label': 'Data do feriado' }));
    const holidayName = /** @type {HTMLInputElement} */ (h('input', {
      class: 'input', maxlength: PLANTAO_LIMITS.NAME, placeholder: 'Ex.: Tiradentes', 'aria-label': 'Nome do feriado',
    }));
    const holidayChips = calc.feriados.map((holiday, index) => h(
      'span',
      { class: 'pl-chip' },
      h('b', { text: brDate(holiday.data) }),
      holiday.nome,
      h('button', {
        type: 'button',
        class: 'pl-chip-x',
        'aria-label': `Remover feriado ${brDate(holiday.data)}`,
        onClick: () => {
          calc.feriados.splice(index, 1);
          afterCalcChange();
          renderParams(); // eslint-disable-line no-use-before-define
        },
      }, icon('x', 12)),
    ));
    const addHoliday = () => {
      const date = holidayDate.value;
      if (!isIsoDate(date)) {
        showToast('Escolha a data do feriado.', 'error');
        return;
      }
      if (calc.feriados.some((holiday) => holiday.data === date)) {
        showToast('Essa data já está cadastrada.', 'error');
        return;
      }
      if (calc.feriados.length >= PLANTAO_LIMITS.MAX_HOLIDAYS) {
        showToast(`Máximo de ${PLANTAO_LIMITS.MAX_HOLIDAYS} feriados.`, 'error');
        return;
      }
      calc.feriados.push({ data: date, nome: holidayName.value.trim() });
      calc.feriados.sort((a, b) => a.data.localeCompare(b.data));
      afterCalcChange();
      renderParams(); // eslint-disable-line no-use-before-define
    };

    // Plantões.
    const shiftRows = calc.plantoes.map((shift, index) => {
      const nameField = /** @type {HTMLInputElement} */ (h('input', {
        class: 'input driver-name shift-name',
        maxlength: PLANTAO_LIMITS.NAME,
        value: shift.nome,
        placeholder: 'Ex.: Variável/time Leandro',
        'aria-label': `Nome do plantão ${index + 1}`,
      }));
      // Atualiza o rótulo na relação semanal no lugar (sem re-renderizar e perder o foco).
      nameField.addEventListener('input', () => {
        shift.nome = nameField.value;
        nameField.classList.remove('is-invalid');
        grid.querySelectorAll(`.pl-shift-name[data-shift="${index}"]`).forEach((el) => { el.textContent = shiftLabel(shift, index); });
      });
      const hoursText = h('span', { class: 'pl-shift-hours', text: `${shiftHours(shift)} h` });
      const startSelect = hourSelect(shift.inicio, `Início do plantão ${index + 1}`);
      const endSelect = hourSelect(shift.fim, `Fim do plantão ${index + 1}`);
      const onTime = () => {
        shift.inicio = Number(startSelect.value);
        shift.fim = Number(endSelect.value);
        hoursText.textContent = `${shiftHours(shift)} h`;
        afterCalcChange();
      };
      startSelect.addEventListener('change', onTime);
      endSelect.addEventListener('change', onTime);
      return h(
        'div',
        { class: 'driver-row pl-shift-row' },
        nameField,
        startSelect,
        h('span', { class: 'driver-sep', text: 'a' }),
        endSelect,
        hoursText,
        h('button', {
          type: 'button',
          class: 'icon-btn',
          title: 'Remover plantão',
          'aria-label': `Remover plantão ${index + 1}`,
          onClick: () => {
            calc.plantoes.splice(index, 1);
            draft.meses = draft.meses.map((month) => ({ ...month, qtd: qtdWithoutShift(month.qtd, index) }));
            afterCalcChange();
            renderParams(); // eslint-disable-line no-use-before-define
          },
        }, icon('trash')),
      );
    });
    const full = calc.plantoes.length >= PLANTAO_LIMITS.MAX_SHIFTS;

    params.append(
      h(
        'div',
        { class: 'form-row hourly-rates pl-rates' },
        h(
          'label',
          { class: 'field params-field' },
          h('span', { class: 'field-label', text: 'Valor da hora (R$)' }),
          numberInput({
            value: calc.valorHora, key: 'param:valorHora', label: 'Valor da hora', placeholder: 'Ex.: 100,00', onValue: (value) => { calc.valorHora = value; afterCalcChange(); },
          }),
          h('span', { class: 'field-hint', text: 'Vale para plantões e SOS.' }),
        ),
        h(
          'label',
          { class: 'field params-field' },
          h('span', { class: 'field-label', text: 'Adicional Natal/Ano Novo (%)' }),
          pctInput,
          h('span', { class: 'field-hint', text: 'Ex.: 50 = +R$ 50/h sobre R$ 100.' }),
        ),
        h(
          'label',
          { class: 'field params-field' },
          h('span', { class: 'field-label', text: 'Ano do calendário' }),
          intField('param:ano', calc.ano, 'Ano do calendário', PLANTAO_LIMITS.MIN_YEAR, PLANTAO_LIMITS.MAX_YEAR, (value) => { calc.ano = value; }),
        ),
        h(
          'label',
          { class: 'field params-field' },
          h('span', { class: 'field-label', text: 'Vigência começa no dia' }),
          intField('param:inicioVigencia', calc.inicioVigencia, 'Dia de início da vigência', PLANTAO_LIMITS.MIN_START_DAY, PLANTAO_LIMITS.MAX_START_DAY, (value) => { calc.inicioVigencia = value; }),
          h('span', { class: 'field-hint', text: '21 = Janeiro vai de 21/12 a 20/01; 1 = mês civil.' }),
        ),
      ),
      h(
        'div',
        { class: 'field' },
        h('span', { class: 'field-label', text: `Feriados (${calc.feriados.length})` }),
        h('span', { class: 'field-hint', text: 'Em feriado roda a escala de domingo (coluna Dom/Fer). Inclua os feriados do fim do ano anterior que caem na vigência de Janeiro.' }),
        h('div', { class: 'pl-chips' }, holidayChips.length ? holidayChips : h('span', { class: 'field-hint', text: 'Nenhum feriado cadastrado.' })),
        h(
          'div',
          { class: 'tools-row pl-holiday-add' },
          holidayDate,
          holidayName,
          h('button', {
            type: 'button', class: 'btn btn-secondary btn-sm', onClick: addHoliday,
          }, icon('plus'), 'Adicionar feriado'),
          calc.ano === 2027 && h('button', {
            type: 'button',
            class: 'btn btn-ghost btn-sm',
            text: 'Usar feriados de referência 2027',
            title: 'Substitui a lista pelos feriados cadastrados no Portal da Transparência (inclui 24, 25 e 31/12/2026)',
            onClick: () => {
              calc.feriados = REFERENCE_HOLIDAYS.map((holiday) => ({ ...holiday }));
              afterCalcChange();
              renderParams(); // eslint-disable-line no-use-before-define
            },
          }),
        ),
      ),
      h(
        'div',
        { class: 'field' },
        h('span', { class: 'field-label', text: `Plantões (${calc.plantoes.length})` }),
        h('span', { class: 'field-hint', text: 'Cada plantão é um horário (ex.: 19h a 07h vira o dia = 12 h). Quantos plantonistas cobrem cada plantão em cada dia da semana vai na relação abaixo, mês a mês.' }),
        h('div', { class: 'driver-list' }, shiftRows),
        h(
          'div',
          { class: 'tools-row' },
          h('button', {
            type: 'button',
            class: 'btn btn-secondary btn-sm add-driver',
            disabled: full,
            title: full ? `Máximo de ${PLANTAO_LIMITS.MAX_SHIFTS} plantões` : 'Adicionar plantão',
            onClick: () => {
              const count = calc.plantoes.length;
              calc.plantoes.push({ nome: '', inicio: 7, fim: 19 });
              draft.meses = draft.meses.map((month) => ({ ...month, qtd: qtdWithShift(month.qtd, count) }));
              afterCalcChange();
              renderParams(calc.plantoes.length - 1); // eslint-disable-line no-use-before-define
            },
          }, icon('plus'), 'Adicionar plantão'),
          h('button', {
            type: 'button',
            class: 'btn btn-ghost btn-sm',
            text: 'Carregar escala de referência (353 h/sem)',
            title: 'Escala do Portal da Transparência (Janeiro/2027) em todos os meses, SOS de 20 h/mês e 24 h de adicional no mês do Natal/Ano Novo',
            onClick: async () => {
              if (calc.plantoes.length > 0) {
                const ok = await confirmDialog({
                  title: 'Substituir a escala?',
                  text: 'Os plantões, a relação de todos os meses, o SOS e o adicional serão substituídos pela escala de referência.',
                  confirmLabel: 'Substituir',
                });
                if (!ok) return;
              }
              applyReferenceSchedule(draft);
              renderParams(); // eslint-disable-line no-use-before-define
              renderGrid();
              renderPreview();
            },
          }),
        ),
      ),
    );
    if (focusShift !== null) {
      const target = /** @type {?HTMLInputElement} */ (params.querySelectorAll('.shift-name')[focusShift]);
      if (target) target.focus();
    }
  };

  /**
   * Parâmetros do item (reajuste do valor/hora; base e progressões; base do % progressivo; escala de plantões).
   * @param {?number} [focusDriver] Progressão ou profissional cujo nome recebe o foco após renderizar.
   * @returns {void}
   */
  function renderParams(focusDriver = null) {
    [...invalid].filter((key) => key.startsWith('param:')).forEach((key) => invalid.delete(key));
    clear(params);
    params.hidden = ![ITEM_TYPES.HOURLY, ITEM_TYPES.PROGRESSION, ITEM_TYPES.PERCENT, ITEM_TYPES.PLANTAO].includes(draft.tipo);
    if (draft.tipo === ITEM_TYPES.HOURLY) {
      renderHourlyParams(focusDriver);
      return;
    }
    if (draft.tipo === ITEM_TYPES.PLANTAO) {
      renderPlantaoParams(focusDriver);
      return;
    }
    if (draft.tipo === ITEM_TYPES.PERCENT) {
      renderPercentParams();
      return;
    }
    if (draft.tipo !== ITEM_TYPES.PROGRESSION) return;

    const calc = progression();
    const afterCalcChange = () => {
      recomputeMonths(draft);
      renderGrid();
      renderPreview();
    };
    const driverRows = calc.progressoes.map((driver, index) => {
      const nameField = /** @type {HTMLInputElement} */ (h('input', {
        class: 'input driver-name',
        maxlength: CALC_LIMITS.DRIVER_NAME,
        value: driver.nome,
        placeholder: 'Ex.: Profissional adicional',
        'aria-label': `Nome da progressão ${index + 1}`,
      }));
      // Atualiza os rótulos da tabela e das ferramentas no lugar (sem re-renderizar e perder o foco).
      nameField.addEventListener('input', () => {
        driver.nome = nameField.value;
        nameField.classList.remove('is-invalid');
        const label = driverName(driver, index);
        grid.querySelectorAll(`.driver-th-name[data-driver="${index}"]`).forEach((el) => { el.textContent = label; });
        tools.querySelectorAll(`option[data-driver="${index}"]`).forEach((el) => { el.textContent = label; });
      });
      return h(
        'div',
        { class: 'driver-row' },
        nameField,
        h('span', { class: 'driver-sep', text: '+ R$' }),
        numberInput({
          value: driver.unitario,
          key: `param:unit${index}`,
          className: 'driver-unit',
          label: `Valor por unidade de ${driverName(driver, index)}`,
          onValue: (value) => { driver.unitario = value; afterCalcChange(); },
        }),
        h('span', { class: 'driver-sep', text: 'por unidade' }),
        h('button', {
          type: 'button',
          class: 'icon-btn',
          title: 'Remover progressão',
          'aria-label': `Remover ${driverName(driver, index)}`,
          onClick: () => {
            calc.progressoes.splice(index, 1);
            draft.meses.forEach((month) => month.qtd.splice(index, 1));
            afterCalcChange();
            renderParams();
            renderTools(); // eslint-disable-line no-use-before-define
          },
        }, icon('trash')),
      );
    });

    const full = calc.progressoes.length >= CALC_LIMITS.MAX_DRIVERS;
    params.append(
      h(
        'label',
        { class: 'field params-field' },
        h('span', { class: 'field-label', text: 'Valor base (R$ por mês)' }),
        numberInput({
          value: calc.base, key: 'param:base', label: 'Valor base mensal', onValue: (value) => { calc.base = value; afterCalcChange(); },
        }),
        h('span', { class: 'field-hint', text: 'Ex.: mensalidade do plano. Entra em todos os meses.' }),
      ),
      h(
        'div',
        { class: 'field' },
        h('span', { class: 'field-label', text: 'Progressões' }),
        h('span', { class: 'field-hint', text: 'Valor somado por unidade adicional. Uma progressão (+X por unidade) ou várias (+X e +Y). A quantidade de cada mês vai na tabela abaixo.' }),
        h('div', { class: 'driver-list' }, driverRows),
        h('button', {
          type: 'button',
          class: 'btn btn-secondary btn-sm add-driver',
          disabled: full,
          title: full ? `Máximo de ${CALC_LIMITS.MAX_DRIVERS} progressões` : 'Adicionar progressão',
          onClick: () => {
            calc.progressoes.push({ nome: '', unitario: 0 });
            draft.meses.forEach((month) => month.qtd.push(0));
            afterCalcChange();
            renderParams(calc.progressoes.length - 1);
            renderTools(); // eslint-disable-line no-use-before-define
          },
        }, icon('plus'), 'Adicionar progressão'),
      ),
    );
    if (focusDriver !== null) {
      const target = /** @type {?HTMLInputElement} */ (params.querySelectorAll('.driver-name')[focusDriver]);
      if (target) target.focus();
    }
  }

  // ─── Preenchimento rápido ───────────────────────────────

  /**
   * Ferramentas para valor fixo e tipos por unidade.
   * @returns {void}
   */
  const renderUnitTools = () => {
    const unitPriced = isUnitPriced(draft.tipo);
    const meta = TYPE_META[draft.tipo];
    const first = draft.meses[0];
    const valueInput = /** @type {HTMLInputElement} */ (h('input', {
      class: 'input input-money', inputmode: 'decimal', 'aria-label': unitPriced ? `${meta.unitLabel} base` : 'Valor base', placeholder: '0,00', value: toInputValue(unitPriced ? first.unitario : first.valor),
    }));
    const qtyInput = /** @type {HTMLInputElement} */ (h('input', {
      class: 'input narrow', inputmode: 'decimal', 'aria-label': unitPriced ? `${meta.qtyLabel} base` : '', value: formatQuantity(first.hc || 0),
    }));
    const onlyMonth = monthSelect(0, 'Mês do lançamento único');
    const pctInput = /** @type {HTMLInputElement} */ (h('input', {
      class: 'input narrow', inputmode: 'decimal', 'aria-label': 'Percentual de reajuste', placeholder: '5',
    }));
    const fromMonth = monthSelect(6, 'Reajuste a partir do mês');

    const readBase = () => {
      const value = parseDecimal(valueInput.value);
      const qty = unitPriced ? parseDecimal(qtyInput.value) : 0;
      if (value === null || qty === null) {
        showToast('Informe valores numéricos válidos.', 'error');
        return null;
      }
      return { value: roundMoney(value), qty: roundMoney(qty) };
    };
    const setMonth = (month, base) => (unitPriced
      ? { ...month, hc: base.qty, unitario: base.value }
      : { ...month, valor: base.value });
    const zeroMonth = (month) => (unitPriced ? { ...month, hc: 0 } : { ...month, valor: 0 });

    tools.append(
      h('div', { class: 'tools-title' }, icon('sparkle'), 'Preenchimento rápido'),
      h(
        'div',
        { class: 'tools-row' },
        unitPriced && qtyInput,
        unitPriced && h('span', { text: '×' }),
        valueInput,
        h('button', {
          type: 'button',
          class: 'btn btn-secondary btn-sm',
          text: 'Aplicar a todos os meses',
          onClick: () => { const base = readBase(); if (base) applyToMonths((month) => setMonth(month, base)); },
        }),
        h('span', { text: 'ou só em' }),
        onlyMonth,
        h('button', {
          type: 'button',
          class: 'btn btn-secondary btn-sm',
          text: 'Lançamento único',
          title: 'Coloca o valor apenas no mês escolhido e zera os demais (ex.: anuidades)',
          onClick: () => {
            const base = readBase();
            const target = Number(onlyMonth.value);
            if (base) applyToMonths((month, index) => (index === target ? setMonth(month, base) : zeroMonth(month)));
          },
        }),
      ),
      h(
        'div',
        { class: 'tools-row' },
        h('span', { text: unitPriced ? `Reajustar ${meta.unitLabel.toLowerCase()} em` : 'Reajustar em' }),
        pctInput,
        h('span', { text: '% a partir de' }),
        fromMonth,
        h('button', {
          type: 'button',
          class: 'btn btn-secondary btn-sm',
          text: 'Aplicar reajuste',
          onClick: () => {
            const pct = parseDecimal(pctInput.value.replace('%', ''));
            if (pct === null) {
              showToast('Informe o percentual (ex.: 5 ou 4,5).', 'error');
              return;
            }
            const factor = 1 + pct / 100;
            const start = Number(fromMonth.value);
            applyToMonths((month, index) => {
              if (index < start) return month;
              return unitPriced
                ? { ...month, unitario: roundMoney((month.unitario || 0) * factor) }
                : { ...month, valor: roundMoney((month.valor || 0) * factor) };
            });
            showToast(`Reajuste de ${pctInput.value}% aplicado a partir de ${MONTHS_LONG[start]}.`, 'success');
          },
        }),
        h('div', { class: 'grow' }),
        h('button', {
          type: 'button',
          class: 'btn btn-ghost btn-sm',
          text: `Copiar ${MONTHS_LONG[0]} → todos`,
          onClick: () => { const base = { ...draft.meses[0] }; applyToMonths(() => ({ ...base })); },
        }),
        h('button', {
          type: 'button',
          class: 'btn btn-ghost btn-sm',
          text: 'Zerar',
          onClick: () => applyToMonths(zeroMonth),
        }),
      ),
    );
  };

  /**
   * Ferramentas da progressão: quantidade fixa ou crescimento mensal por progressão.
   * @returns {void}
   */
  const renderProgressionTools = () => {
    const calc = progression();
    tools.append(h('div', { class: 'tools-title' }, icon('sparkle'), 'Preenchimento rápido'));
    if (calc.progressoes.length === 0) {
      tools.append(h('div', { class: 'tools-row', text: 'Adicione uma progressão para preencher as quantidades dos meses.' }));
      return;
    }
    const driverSelect = /** @type {HTMLSelectElement} */ (h(
      'select',
      { class: 'select', 'aria-label': 'Progressão' },
      calc.progressoes.map((driver, index) => h('option', { value: String(index), dataset: { driver: index }, text: driverName(driver, index) })),
    ));
    const qtyInput = /** @type {HTMLInputElement} */ (h('input', {
      class: 'input narrow', inputmode: 'decimal', 'aria-label': 'Quantidade em todos os meses', placeholder: '0',
    }));
    const startInput = /** @type {HTMLInputElement} */ (h('input', {
      class: 'input narrow', inputmode: 'decimal', 'aria-label': 'Quantidade inicial', placeholder: '3',
    }));
    const stepInput = /** @type {HTMLInputElement} */ (h('input', {
      class: 'input narrow', inputmode: 'decimal', 'aria-label': 'Aumento por mês', placeholder: '3',
    }));
    const fromMonth = monthSelect(0, 'Crescimento a partir do mês');

    /**
     * Lê números dos campos (mensagem de erro se algum for inválido).
     * @param {HTMLInputElement[]} inputs Campos.
     * @returns {?number[]} Valores.
     */
    const readNumbers = (inputs) => {
      const values = inputs.map((input) => parseDecimal(input.value.trim() || '0'));
      if (values.some((value) => value === null)) {
        showToast('Informe quantidades numéricas válidas.', 'error');
        return null;
      }
      return values.map(roundMoney);
    };
    const setQty = (month, index, value) => {
      const qtd = [...month.qtd];
      qtd[index] = Math.max(0, roundMoney(value));
      return { ...month, qtd };
    };

    tools.append(
      h(
        'div',
        { class: 'tools-row' },
        driverSelect,
        h('span', { text: 'quantidade' }),
        qtyInput,
        h('button', {
          type: 'button',
          class: 'btn btn-secondary btn-sm',
          text: 'Aplicar a todos os meses',
          onClick: () => {
            const values = readNumbers([qtyInput]);
            if (!values) return;
            const driverIndex = Number(driverSelect.value);
            applyToMonths((month) => setQty(month, driverIndex, values[0]));
          },
        }),
      ),
      h(
        'div',
        { class: 'tools-row' },
        h('span', { text: 'ou começar em' }),
        startInput,
        h('span', { text: 'e somar' }),
        stepInput,
        h('span', { text: 'por mês a partir de' }),
        fromMonth,
        h('button', {
          type: 'button',
          class: 'btn btn-secondary btn-sm',
          text: 'Aplicar crescimento',
          title: 'Ex.: começar em 3 e somar 3 por mês → 3, 6, 9… (os meses anteriores ficam zerados)',
          onClick: () => {
            const values = readNumbers([startInput, stepInput]);
            if (!values) return;
            const [start, step] = values;
            const driverIndex = Number(driverSelect.value);
            const from = Number(fromMonth.value);
            applyToMonths((month, index) => setQty(month, driverIndex, index < from ? 0 : start + step * (index - from)));
          },
        }),
        h('div', { class: 'grow' }),
        h('button', {
          type: 'button',
          class: 'btn btn-ghost btn-sm',
          text: 'Zerar quantidades',
          onClick: () => applyToMonths((month) => ({ ...month, qtd: month.qtd.map(() => 0) })),
        }),
      ),
    );
  };

  /**
   * Ferramentas do reajuste do valor/hora: horas semanais de um profissional a partir de um mês.
   * @returns {void}
   */
  const renderHourlyTools = () => {
    const calc = hourly();
    tools.append(h('div', { class: 'tools-title' }, icon('sparkle'), 'Preenchimento rápido'));
    if (calc.profissionais.length === 0) {
      tools.append(h('div', { class: 'tools-row', text: 'Adicione um profissional para preencher as horas semanais.' }));
      return;
    }
    const personSelect = /** @type {HTMLSelectElement} */ (h(
      'select',
      { class: 'select', 'aria-label': 'Profissional' },
      calc.profissionais.map((person, index) => h('option', { value: String(index), dataset: { person: index }, text: personName(person, index) })),
    ));
    const hoursInput = /** @type {HTMLInputElement} */ (h('input', {
      class: 'input narrow', inputmode: 'decimal', 'aria-label': 'Horas semanais', placeholder: '37',
    }));
    const fromMonth = monthSelect(0, 'A partir do mês');
    tools.append(
      h(
        'div',
        { class: 'tools-row' },
        personSelect,
        hoursInput,
        h('span', { text: 'h/semana a partir de' }),
        fromMonth,
        h('button', {
          type: 'button',
          class: 'btn btn-secondary btn-sm',
          text: 'Aplicar',
          title: 'Define as horas semanais do profissional do mês escolhido até Dezembro (os meses anteriores não mudam)',
          onClick: () => {
            const hours = parseDecimal(hoursInput.value.trim());
            if (hours === null || hours < 0 || hours > CALC_LIMITS.MAX_WEEKLY_HOURS) {
              showToast(`Informe as horas semanais (0 a ${CALC_LIMITS.MAX_WEEKLY_HOURS}).`, 'error');
              return;
            }
            const personIndex = Number(personSelect.value);
            const start = Number(fromMonth.value);
            applyToMonths((month, index) => {
              if (index < start) return month;
              const qtd = [...month.qtd];
              qtd[personIndex] = roundMoney(hours);
              return { ...month, qtd };
            });
            showToast(`${personName(calc.profissionais[personIndex], personIndex)}: ${formatQuantity(roundMoney(hours))} h/semana a partir de ${MONTHS_LONG[start]}.`, 'success');
          },
        }),
        h('div', { class: 'grow' }),
        h('button', {
          type: 'button',
          class: 'btn btn-ghost btn-sm',
          text: 'Zerar horas',
          onClick: () => applyToMonths((month) => ({ ...month, qtd: month.qtd.map(() => 0) })),
        }),
      ),
    );
  };

  /**
   * Ferramentas do base + % progressivo: progressão aritmética do percentual ou o mesmo % em todos os meses.
   * @returns {void}
   */
  const renderPercentTools = () => {
    const startInput = /** @type {HTMLInputElement} */ (h('input', {
      class: 'input narrow', inputmode: 'decimal', 'aria-label': 'Percentual no primeiro mês', placeholder: '5',
    }));
    const stepInput = /** @type {HTMLInputElement} */ (h('input', {
      class: 'input narrow', inputmode: 'decimal', 'aria-label': 'Percentual somado por mês', placeholder: '5',
    }));
    const fromMonth = monthSelect(0, 'Progressão a partir do mês');
    const flatInput = /** @type {HTMLInputElement} */ (h('input', {
      class: 'input narrow', inputmode: 'decimal', 'aria-label': 'Percentual em todos os meses', placeholder: '0',
    }));

    /**
     * Lê percentuais dos campos (vazio = 0; mensagem de erro se algum for inválido ou negativo).
     * @param {HTMLInputElement[]} inputs Campos.
     * @returns {?number[]} Percentuais.
     */
    const readPercents = (inputs) => {
      const values = inputs.map((input) => parseDecimal(input.value.replace('%', '').trim() || '0'));
      if (values.some((value) => value === null || value < 0)) {
        showToast('Informe percentuais válidos (ex.: 5 ou 4,5).', 'error');
        return null;
      }
      return values.map(roundMoney);
    };
    const setPercent = (month, value) => ({ ...month, qtd: [roundMoney(value)] });

    tools.append(
      h('div', { class: 'tools-title' }, icon('sparkle'), 'Preenchimento rápido'),
      h(
        'div',
        { class: 'tools-row' },
        h('span', { text: 'Começar com' }),
        startInput,
        h('span', { text: '% em' }),
        fromMonth,
        h('span', { text: 'e somar' }),
        stepInput,
        h('span', { text: '% por mês' }),
        h('button', {
          type: 'button',
          class: 'btn btn-secondary btn-sm',
          text: 'Aplicar progressão',
          title: 'Ex.: começar com 5% em Janeiro e somar 5% por mês → 5%, 10%, 15% … 60% em Dezembro (os meses anteriores ficam só com a base)',
          onClick: () => {
            const values = readPercents([startInput, stepInput]);
            if (!values) return;
            const [start, step] = values;
            const from = Number(fromMonth.value);
            const last = roundMoney(start + step * (11 - from));
            if (last > CALC_LIMITS.MAX_PERCENT) {
              showToast(`O percentual de Dezembro ficaria em ${formatQuantity(last)}% (máximo ${CALC_LIMITS.MAX_PERCENT}%).`, 'error');
              return;
            }
            applyToMonths((month, index) => setPercent(month, index < from ? 0 : start + step * (index - from)));
            showToast(`${MONTHS_LONG[from]} +${formatQuantity(start)}% → Dezembro +${formatQuantity(last)}%.`, 'success');
          },
        }),
      ),
      h(
        'div',
        { class: 'tools-row' },
        h('span', { text: 'ou o mesmo percentual' }),
        flatInput,
        h('span', { text: '% em todos os meses' }),
        h('button', {
          type: 'button',
          class: 'btn btn-secondary btn-sm',
          text: 'Aplicar a todos os meses',
          onClick: () => {
            const values = readPercents([flatInput]);
            if (!values) return;
            if (values[0] > CALC_LIMITS.MAX_PERCENT) {
              showToast(`Máximo de ${CALC_LIMITS.MAX_PERCENT}%.`, 'error');
              return;
            }
            applyToMonths((month) => setPercent(month, values[0]));
          },
        }),
        h('div', { class: 'grow' }),
        h('button', {
          type: 'button',
          class: 'btn btn-ghost btn-sm',
          text: 'Zerar percentuais',
          onClick: () => applyToMonths((month) => setPercent(month, 0)),
        }),
      ),
    );
  };

  /**
   * Ferramentas da escala de plantões: copiar a escala de um mês para os seguintes, SOS a partir de um
   * mês e horas com adicional em um único mês.
   * @returns {void}
   */
  const renderPlantaoTools = () => {
    const sourceMonth = monthSelect(0, 'Copiar a escala do mês');
    const targetMonth = monthSelect(1, 'Copiar a partir do mês');
    const sosInput = /** @type {HTMLInputElement} */ (h('input', {
      class: 'input narrow', inputmode: 'decimal', 'aria-label': 'Horas de SOS por mês', placeholder: '20',
    }));
    const sosFrom = monthSelect(0, 'SOS a partir do mês');
    const extraInput = /** @type {HTMLInputElement} */ (h('input', {
      class: 'input narrow', inputmode: 'decimal', 'aria-label': 'Horas com adicional', placeholder: '24',
    }));
    const extraMonth = monthSelect(christmasMonthIndex(plantao().inicioVigencia), 'Mês do adicional');
    const readHours = (input) => {
      const value = parseDecimal(input.value.replace(/h/i, '').trim() || '0');
      if (value === null || value > PLANTAO_LIMITS.MAX_MONTH_HOURS) {
        showToast(`Informe as horas (0 a ${PLANTAO_LIMITS.MAX_MONTH_HOURS}).`, 'error');
        return null;
      }
      return roundMoney(value);
    };
    const slots = () => plantao().plantoes.length * DAYS;
    tools.append(
      h('div', { class: 'tools-title' }, icon('sparkle'), 'Preenchimento rápido'),
      h(
        'div',
        { class: 'tools-row' },
        h('span', { text: 'Copiar a escala de' }),
        sourceMonth,
        h('span', { text: 'para' }),
        targetMonth,
        h('span', { text: 'até Dezembro' }),
        h('button', {
          type: 'button',
          class: 'btn btn-secondary btn-sm',
          text: 'Copiar escala',
          title: 'Copia os plantonistas de cada plantão/dia (SOS e adicional de cada mês não mudam)',
          onClick: () => {
            const from = Number(sourceMonth.value);
            const start = Number(targetMonth.value);
            const schedule = scheduleSlice(plantao(), draft.meses[from].qtd);
            applyToMonths((month, index) => (index < start || index === from
              ? month
              : { ...month, qtd: [...schedule, ...month.qtd.slice(slots())] }));
            showToast(`Escala de ${MONTHS_LONG[from]} copiada de ${MONTHS_LONG[start]} a Dezembro.`, 'success');
          },
        }),
      ),
      h(
        'div',
        { class: 'tools-row' },
        h('span', { text: 'SOS:' }),
        sosInput,
        h('span', { text: 'h por mês a partir de' }),
        sosFrom,
        h('button', {
          type: 'button',
          class: 'btn btn-secondary btn-sm',
          text: 'Aplicar SOS',
          onClick: () => {
            const hours = readHours(sosInput);
            if (hours === null) return;
            const start = Number(sosFrom.value);
            applyToMonths((month, index) => {
              if (index < start) return month;
              const qtd = [...month.qtd];
              qtd[slots()] = hours;
              return { ...month, qtd };
            });
            showToast(`SOS de ${formatQuantity(hours)} h/mês a partir de ${MONTHS_LONG[start]}.`, 'success');
          },
        }),
      ),
      h(
        'div',
        { class: 'tools-row' },
        h('span', { text: 'Adicional Natal/Ano Novo:' }),
        extraInput,
        h('span', { text: 'h só em' }),
        extraMonth,
        h('button', {
          type: 'button',
          class: 'btn btn-secondary btn-sm',
          text: 'Aplicar adicional',
          title: 'Coloca as horas com adicional só no mês escolhido e zera os demais (com vigência de 21 a 20, o Natal e o Ano Novo caem em Janeiro: 21/12 a 20/01)',
          onClick: () => {
            const hours = readHours(extraInput);
            if (hours === null) return;
            const target = Number(extraMonth.value);
            applyToMonths((month, index) => {
              const qtd = [...month.qtd];
              qtd[slots() + 1] = index === target ? hours : 0;
              return { ...month, qtd };
            });
            showToast(`${formatQuantity(hours)} h com adicional em ${MONTHS_LONG[target]}.`, 'success');
          },
        }),
      ),
    );
  };

  /**
   * Ferramentas de preenchimento rápido conforme o tipo.
   * @returns {void}
   */
  function renderTools() {
    clear(tools);
    if (draft.tipo === ITEM_TYPES.PLANTAO) renderPlantaoTools();
    else if (draft.tipo === ITEM_TYPES.PROGRESSION) renderProgressionTools();
    else if (draft.tipo === ITEM_TYPES.HOURLY) renderHourlyTools();
    else if (draft.tipo === ITEM_TYPES.PERCENT) renderPercentTools();
    else renderUnitTools();
  }

  /**
   * Segmentado "Como o custo é calculado".
   * @returns {void}
   */
  function renderTypeGroup() {
    clear(typeGroup);
    TYPE_ORDER.forEach((typeId) => {
      typeGroup.appendChild(h('button', {
        type: 'button',
        'aria-pressed': String(draft.tipo === typeId),
        text: TYPE_META[typeId].label,
        onClick: () => {
          if (draft.tipo === typeId) return;
          const toProgression = typeId === ITEM_TYPES.PROGRESSION;
          const toHourly = typeId === ITEM_TYPES.HOURLY;
          const toPercent = typeId === ITEM_TYPES.PERCENT;
          const toPlantao = typeId === ITEM_TYPES.PLANTAO;
          Object.assign(draft, convertItem(draft, /** @type {ItemType} */ (typeId)));
          if (toPlantao) {
            plantao().ano = snapshot.config.ano;
            applyReferenceSchedule(draft);
            plantaoMonthIndex = 0;
          }
          renderTypeGroup();
          renderParams();
          renderTools();
          renderGrid();
          renderPreview();
          if (toProgression) showToast('Valor base preenchido com o custo de Janeiro. Ajuste a base e adicione as progressões.');
          if (toHourly) showToast('Informe os valores atual e novo da hora e adicione os profissionais com as horas semanais.');
          if (toPercent) showToast('Valor base preenchido com o custo de Janeiro. Ajuste a base e use o preenchimento rápido para a progressão do %.');
          if (toPlantao) showToast('Escala de referência carregada (353 h/sem, SOS 20 h/mês, adicional de Natal/Ano Novo). Ajuste os plantões e a relação de cada mês.');
        },
      }));
    });
    typeHint.textContent = TYPE_META[draft.tipo].hint;
    drawer.classList.toggle('drawer-wide', draft.tipo === ITEM_TYPES.PLANTAO); // eslint-disable-line no-use-before-define
  }

  // ─── Estrutura do drawer ────────────────────────────────
  let unregister = () => {};
  const overlay = h('div', { class: 'drawer-overlay' });
  const saveButton = /** @type {HTMLButtonElement} */ (h('button', { type: 'submit', class: 'btn btn-primary', text: isNew ? 'Criar item' : 'Salvar alterações' }));

  const destroy = () => {
    unregister();
    overlay.remove();
    drawer.remove(); // eslint-disable-line no-use-before-define
  };

  const requestClose = async () => {
    if (JSON.stringify(draft) !== initialJson) {
      const discard = await confirmDialog({
        title: 'Descartar alterações?', text: 'As mudanças neste item ainda não foram salvas.', confirmLabel: 'Descartar', danger: true,
      });
      if (!discard) return;
    }
    destroy();
  };

  /**
   * Validações do lado do cliente (o servidor valida de novo).
   * @returns {boolean} true se pode salvar.
   */
  const validateDraft = () => {
    if (!draft.nome) {
      nameInput.classList.add('is-invalid');
      nameInput.focus();
      showToast('Dê um nome ao item.', 'error');
      return false;
    }
    if (invalid.size > 0) {
      showToast('Corrija os valores destacados em vermelho.', 'error');
      return false;
    }
    if (draft.tipo === ITEM_TYPES.PROGRESSION) {
      const unnamed = progression().progressoes.findIndex((driver) => !driver.nome.trim());
      if (unnamed >= 0) {
        const field = /** @type {?HTMLInputElement} */ (params.querySelectorAll('.driver-name')[unnamed]);
        if (field) {
          field.classList.add('is-invalid');
          field.focus();
        }
        showToast('Dê um nome a cada progressão (ex.: Profissional adicional).', 'error');
        return false;
      }
    }
    if (draft.tipo === ITEM_TYPES.HOURLY) {
      const calc = hourly();
      const unnamed = calc.profissionais.findIndex((person) => !person.nome.trim());
      if (unnamed >= 0) {
        const field = /** @type {?HTMLInputElement} */ (params.querySelectorAll('.person-name')[unnamed]);
        if (field) {
          field.classList.add('is-invalid');
          field.focus();
        }
        showToast('Dê um nome a cada profissional.', 'error');
        return false;
      }
      if (calc.valorNovo < calc.valorAtual) {
        showToast('O valor novo da hora deve ser maior ou igual ao valor atual.', 'error');
        return false;
      }
    }
    if (draft.tipo === ITEM_TYPES.PLANTAO) {
      const unnamed = plantao().plantoes.findIndex((shift) => !shift.nome.trim());
      if (unnamed >= 0) {
        const field = /** @type {?HTMLInputElement} */ (params.querySelectorAll('.shift-name')[unnamed]);
        if (field) {
          field.classList.add('is-invalid');
          field.focus();
        }
        showToast('Dê um nome a cada plantão.', 'error');
        return false;
      }
    }
    return true;
  };

  const handleSave = async () => {
    draft.nome = nameInput.value.trim();
    draft.detalhe = detailInput.value.trim();
    draft.justificativa = justificationInput.value.trim();
    if (draft.tipo === ITEM_TYPES.PROGRESSION) {
      progression().progressoes.forEach((driver) => { driver.nome = driver.nome.trim(); });
    }
    if (draft.tipo === ITEM_TYPES.HOURLY) {
      hourly().profissionais.forEach((person) => { person.nome = person.nome.trim(); });
    }
    if (draft.tipo === ITEM_TYPES.PLANTAO) {
      plantao().plantoes.forEach((shift) => { shift.nome = shift.nome.trim(); });
    }
    if (!validateDraft()) return;
    saveButton.disabled = true;
    saveButton.textContent = 'Salvando…';
    const ok = await onSave(draft);
    saveButton.disabled = false;
    saveButton.textContent = isNew ? 'Criar item' : 'Salvar alterações';
    if (ok) destroy();
  };

  const decided = !isNew && draft.status !== STATUS.PENDING;

  const drawer = h(
    'form',
    {
      class: 'drawer',
      role: 'dialog',
      'aria-modal': 'true',
      'aria-labelledby': 'drawerTitle',
      novalidate: true,
      onSubmit: (event) => { event.preventDefault(); handleSave(); },
    },
    h(
      'div',
      { class: 'drawer-head' },
      h('h2', { class: 'drawer-title', id: 'drawerTitle', text: isNew ? 'Novo item' : `Editar · ${draft.nome}` }),
      h('button', {
        type: 'button', class: 'icon-btn', 'aria-label': 'Fechar', onClick: requestClose,
      }, icon('x')),
    ),
    h(
      'div',
      { class: 'drawer-body' },
      decided && h('div', { class: 'status-note' }, icon('alert'), h('span', { text: `Este item está ${draft.status === STATUS.APPROVED ? 'aprovado' : 'recusado'}. Alterar valores ou o tipo reabre a decisão (volta para "Em análise").` })),
      preview,
      h(
        'div',
        { class: 'form-row' },
        h('label', { class: 'field', for: 'itemName' }, h('span', { class: 'field-label', text: 'Nome do item *' }), nameInput),
        h('label', { class: 'field', for: 'itemCategory' }, h('span', { class: 'field-label', text: 'Categoria' }), categorySelect),
      ),
      h('label', { class: 'field', for: 'itemDetail' }, h('span', { class: 'field-label', text: 'Detalhe' }), detailInput, h('span', { class: 'field-hint', text: 'Subtítulo exibido abaixo do nome (cargo, tipo de contrato, observação).' })),
      h(
        'div',
        { class: 'field' },
        h('span', { class: 'field-label', text: 'Como o custo é calculado' }),
        typeGroup,
        typeHint,
      ),
      params,
      tools,
      grid,
      h('label', { class: 'field', for: 'itemJustification' }, h('span', { class: 'field-label', text: 'Justificativa' }), justificationInput, justificationCount),
    ),
    h(
      'div',
      { class: 'drawer-foot' },
      !isNew && onDelete && h('button', {
        type: 'button',
        class: 'btn btn-danger-soft btn-sm',
        onClick: async () => {
          const deleted = await onDelete(draft);
          if (deleted) destroy();
        },
      }, icon('trash'), 'Excluir'),
      !isNew && onDuplicate && h('button', {
        type: 'button',
        class: 'btn btn-ghost btn-sm',
        onClick: () => { destroy(); onDuplicate(draft); },
      }, icon('copy'), 'Duplicar'),
      h('div', { class: 'grow' }),
      h('button', {
        type: 'button', class: 'btn btn-ghost', text: 'Cancelar', onClick: requestClose,
      }),
      saveButton,
    ),
  );

  overlay.addEventListener('mousedown', requestClose);
  document.body.append(overlay, drawer);
  unregister = pushLayer(requestClose);

  renderTypeGroup();
  renderParams();
  renderTools();
  renderGrid();
  renderPreview();
  nameInput.focus();
};

/**
 * Abre o drawer como cópia (novo item pré-preenchido) de um item existente.
 * @param {Omit<DrawerOptions, 'item'|'prefill'> & {source: BudgetItem}} options Opções.
 * @returns {void}
 */
const openDuplicateDrawer = ({ source, ...options }) => openItemDrawer({
  ...options,
  item: null,
  categoryId: source.categoriaId,
  prefill: {
    ...structuredClone(source),
    id: newId(),
    nome: `${source.nome} (cópia)`,
    status: STATUS.PENDING,
    motivoDecisao: '',
    decididoPor: '',
    decididoEm: '',
  },
});

export { openItemDrawer, openDuplicateDrawer };
