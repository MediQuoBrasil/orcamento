/**
 * @fileoverview Exportação para Excel (.xlsx) com ExcelJS, carregado sob demanda.
 * - Aba "Orçamento": categorias com subtotais (fórmulas SUM), itens, status/decisão e totais por
 *   status (SUMIFS). Editar um valor no Excel atualiza os totais.
 * - Aba "Memória de cálculo": quantidades, valores unitários e fórmulas dos itens calculados
 *   (headcount, reajuste do valor/hora, base + progressão, base + % progressivo e escala de plantões).
 * - Aba "Escala de plantões" (quando há itens desse tipo): relação semanal de plantões de cada mês.
 * Toda fórmula é gravada com o resultado já calculado, para abrir certo em qualquer leitor.
 * Textos entram como células de texto (nunca como fórmula): sem risco de injeção de fórmula.
 */

import {
  MONTHS_SHORT, MONTHS_LONG, formatDateTime, roundMoney,
} from '../core/format.js';
import {
  itemMonthValues, itemYearTotal, sumItems, summarize, sortedCategories, itemsOfCategory, STATUS,
} from '../core/model.js';
import {
  ITEM_TYPES, TYPE_META, isUnitPriced, monthCost, monthPercent, brDate,
} from '../core/calc.js';
import {
  DAYS, SUNDAY_INDEX, WEEKDAYS_SHORT, WEEKDAYS_LONG, plantaoMonthDetail, shiftHours, shiftPeriod, slotCount,
} from '../core/plantao.js';
import { loadVendorScript } from './vendor-loader.js';
import { downloadBlob, fileNameFor } from './download.js';

/** @typedef {import('../core/types.js').BudgetSnapshot} BudgetSnapshot */
/** @typedef {import('../core/types.js').BudgetItem} BudgetItem */
/** @typedef {import('../core/types.js').Category} Category */
/** @typedef {import('../core/types.js').ProgressionCalc} ProgressionCalc */
/** @typedef {import('../core/types.js').HourlyCalc} HourlyCalc */
/** @typedef {import('../core/types.js').PercentCalc} PercentCalc */
/** @typedef {import('../core/types.js').PlantaoCalc} PlantaoCalc */

const STATUS_LABEL = Object.freeze({ aprovado: 'Aprovado', pendente: 'Em análise', recusado: 'Recusado' });
const STATUS_COLOR = Object.freeze({ aprovado: 'FF0A7D1E', pendente: 'FF9A6700', recusado: 'FFB3261E' });
/** Paleta categórica do tema claro (slots 1–8), boa para impressão. */
const CATEGORY_HEX = Object.freeze(['257DE0', 'F47230', '00B894', 'F2A600', 'EE7FAC', '008A17', '6A4CE2', 'EC4647']);
const BRAND = 'FF491E9C';
const MUTED = 'FF6E5F8A';
const MONEY = '#,##0.00;-#,##0.00;"–"';
const BORDER = { style: 'thin', color: { argb: 'FFDDD5EC' } };

/** Colunas da aba "Orçamento" (1-based): E = ano, F–Q = meses. */
const COL = Object.freeze({
  CATEGORY: 1, ITEM: 2, DETAIL: 3, TYPE: 4, YEAR: 5, FIRST_MONTH: 6, STATUS: 18, DECIDED_BY: 19, DECIDED_AT: 20, NOTE: 21, JUSTIFICATION: 22,
});
const HEADER_ROW = 4;

/**
 * Letra da coluna (1 → A, 27 → AA).
 * @param {number} index Coluna 1-based.
 * @returns {string} Letra.
 */
const colLetter = (index) => {
  let n = index;
  let letters = '';
  while (n > 0) {
    const rest = (n - 1) % 26;
    letters = String.fromCharCode(65 + rest) + letters;
    n = Math.floor((n - 1) / 26);
  }
  return letters;
};

/**
 * Cor da categoria misturada com branco (ARGB).
 * @param {number} slot Slot 1–8.
 * @param {number} amount Proporção da cor (0–1).
 * @returns {string} ARGB.
 */
const categoryTint = (slot, amount) => {
  const hex = CATEGORY_HEX[(Math.max(1, Math.min(8, slot)) - 1)];
  const channels = [0, 2, 4].map((offset) => Number.parseInt(hex.slice(offset, offset + 2), 16));
  const mixed = channels.map((value) => Math.round(value * amount + 255 * (1 - amount)));
  return `FF${mixed.map((value) => value.toString(16).padStart(2, '0')).join('').toUpperCase()}`;
};

/**
 * Preenchimento sólido.
 * @param {string} argb Cor.
 * @returns {Object} Fill do ExcelJS.
 */
const solid = (argb) => ({ type: 'pattern', pattern: 'solid', fgColor: { argb } });

/**
 * Fórmula com resultado em cache.
 * @param {string} expression Fórmula (sintaxe em inglês, sem "=").
 * @param {number} result Resultado calculado.
 * @returns {{formula: string, result: number}} Valor de célula.
 */
const formula = (expression, result) => ({ formula: expression, result: roundMoney(result) });

/**
 * Cabeçalho de tabela (linha estilizada).
 * @param {*} worksheet Aba.
 * @param {number} rowNumber Linha.
 * @param {string[]} labels Títulos.
 * @returns {void}
 */
const writeHeader = (worksheet, rowNumber, labels) => {
  const row = worksheet.getRow(rowNumber);
  row.values = labels;
  row.height = 22;
  row.eachCell((cell) => {
    cell.font = { bold: true, color: { argb: 'FFFFFFFF' } };
    cell.fill = solid(BRAND);
    cell.alignment = { vertical: 'middle', horizontal: 'center', wrapText: true };
  });
};

/**
 * Título e subtítulo da aba.
 * @param {*} worksheet Aba.
 * @param {string} title Título.
 * @param {string} subtitle Subtítulo.
 * @returns {void}
 */
const writeTitle = (worksheet, title, subtitle) => {
  const titleCell = worksheet.getCell('A1');
  titleCell.value = title;
  titleCell.font = { bold: true, size: 16, color: { argb: BRAND } };
  const subCell = worksheet.getCell('A2');
  subCell.value = subtitle;
  subCell.font = { size: 10, color: { argb: MUTED } };
};

/**
 * Aba principal.
 * @param {*} workbook Workbook.
 * @param {BudgetSnapshot} snapshot Snapshot.
 * @param {string} subtitle Linha de contexto (exportado em/por).
 * @returns {void}
 */
const buildBudgetSheet = (workbook, snapshot, subtitle) => {
  const ws = workbook.addWorksheet('Orçamento', {
    views: [{ state: 'frozen', xSplit: 2, ySplit: HEADER_ROW }],
    properties: { defaultRowHeight: 18 },
  });
  ws.columns = [24, 30, 30, 20, 16, ...MONTHS_SHORT.map(() => 13), 13, 16, 17, 40, 50].map((width) => ({ width }));
  writeTitle(ws, snapshot.config.titulo, subtitle);
  writeHeader(ws, HEADER_ROW, [
    'Categoria', 'Item', 'Detalhe', 'Cálculo', `Ano ${snapshot.config.ano}`, ...MONTHS_SHORT,
    'Status', 'Decidido por', 'Decidido em', 'Justificativa da decisão', 'Justificativa do item',
  ]);

  let rowNumber = HEADER_ROW + 1;
  sortedCategories(snapshot).forEach((category) => {
    const items = itemsOfCategory(snapshot, category.id);
    const totals = sumItems(items);
    const catRow = ws.getRow(rowNumber);
    const first = rowNumber + 1;
    const last = rowNumber + items.length;
    catRow.getCell(COL.CATEGORY).value = category.nome;
    catRow.getCell(COL.ITEM).value = `${items.length} ${items.length === 1 ? 'item' : 'itens'}`;
    catRow.getCell(COL.DETAIL).value = category.descricao || '';
    for (let col = COL.YEAR; col < COL.STATUS; col += 1) {
      const letter = colLetter(col);
      const result = col === COL.YEAR ? totals.year : totals.months[col - COL.FIRST_MONTH];
      catRow.getCell(col).value = items.length > 0 ? formula(`SUM(${letter}${first}:${letter}${last})`, result) : 0;
      catRow.getCell(col).numFmt = MONEY;
    }
    for (let col = 1; col <= COL.JUSTIFICATION; col += 1) {
      const cell = catRow.getCell(col);
      cell.font = { bold: true };
      cell.fill = solid(categoryTint(category.cor, 0.18));
      cell.border = { top: BORDER, bottom: BORDER };
    }
    catRow.getCell(COL.CATEGORY).border = { left: { style: 'thick', color: { argb: categoryTint(category.cor, 1) } }, top: BORDER, bottom: BORDER };
    rowNumber += 1;

    items.forEach((item) => {
      const row = ws.getRow(rowNumber);
      const rejected = item.status === STATUS.REJECTED;
      row.getCell(COL.CATEGORY).value = category.nome;
      row.getCell(COL.CATEGORY).font = { color: { argb: MUTED } };
      row.getCell(COL.ITEM).value = item.nome;
      row.getCell(COL.ITEM).font = { bold: true };
      row.getCell(COL.DETAIL).value = item.detalhe;
      row.getCell(COL.TYPE).value = TYPE_META[item.tipo].label;
      row.getCell(COL.YEAR).value = formula(`SUM(F${rowNumber}:Q${rowNumber})`, itemYearTotal(item));
      itemMonthValues(item).forEach((value, index) => { row.getCell(COL.FIRST_MONTH + index).value = value; });
      for (let col = COL.YEAR; col < COL.STATUS; col += 1) {
        const cell = row.getCell(col);
        cell.numFmt = MONEY;
        if (rejected) cell.font = { strike: true, color: { argb: MUTED } };
      }
      row.getCell(COL.STATUS).value = STATUS_LABEL[item.status];
      row.getCell(COL.STATUS).font = { bold: true, color: { argb: STATUS_COLOR[item.status] } };
      row.getCell(COL.DECIDED_BY).value = item.decididoPor;
      const decidedAt = item.decididoEm ? new Date(item.decididoEm) : null;
      if (decidedAt && !Number.isNaN(decidedAt.getTime())) {
        row.getCell(COL.DECIDED_AT).value = decidedAt;
        row.getCell(COL.DECIDED_AT).numFmt = 'dd/mm/yyyy hh:mm';
      }
      row.getCell(COL.NOTE).value = item.motivoDecisao;
      row.getCell(COL.JUSTIFICATION).value = item.justificativa;
      row.eachCell({ includeEmpty: true }, (cell) => {
        cell.alignment = { vertical: 'top', wrapText: cell.col === COL.NOTE || cell.col === COL.JUSTIFICATION || cell.col === COL.DETAIL };
        cell.border = { bottom: BORDER };
      });
      rowNumber += 1;
    });
  });

  const lastData = rowNumber - 1;
  ws.autoFilter = { from: { row: HEADER_ROW, column: 1 }, to: { row: Math.max(lastData, HEADER_ROW), column: COL.JUSTIFICATION } };

  // Totais por status (SUMIFS sobre a coluna Status) e total geral.
  const summary = summarize(snapshot.itens);
  rowNumber += 1;
  const statusRows = [
    [STATUS.APPROVED, summary.approved],
    [STATUS.PENDING, summary.pending],
    [STATUS.REJECTED, summary.rejected],
  ].map(([status, totals]) => {
    const row = ws.getRow(rowNumber);
    row.getCell(COL.ITEM).value = STATUS_LABEL[status];
    row.getCell(COL.ITEM).font = { bold: true, color: { argb: STATUS_COLOR[status] } };
    for (let col = COL.YEAR; col < COL.STATUS; col += 1) {
      const letter = colLetter(col);
      const range = `${letter}$${HEADER_ROW + 1}:${letter}$${Math.max(lastData, HEADER_ROW + 1)}`;
      const statusRange = `$R$${HEADER_ROW + 1}:$R$${Math.max(lastData, HEADER_ROW + 1)}`;
      const result = col === COL.YEAR ? totals.year : totals.months[col - COL.FIRST_MONTH];
      row.getCell(col).value = formula(`SUMIFS(${range},${statusRange},"${STATUS_LABEL[status]}")`, result);
      row.getCell(col).numFmt = MONEY;
    }
    rowNumber += 1;
    return row.number;
  });
  const totalRow = ws.getRow(rowNumber);
  totalRow.getCell(COL.ITEM).value = 'Total do orçamento';
  for (let col = COL.ITEM; col < COL.STATUS; col += 1) {
    const cell = totalRow.getCell(col);
    if (col >= COL.YEAR) {
      const letter = colLetter(col);
      const result = col === COL.YEAR ? summary.requested.year : summary.requested.months[col - COL.FIRST_MONTH];
      cell.value = formula(`SUM(${letter}${statusRows[0]}:${letter}${statusRows[2]})`, result);
      cell.numFmt = MONEY;
    }
    cell.font = { bold: true };
    cell.fill = solid('FFECE5F7');
    cell.border = { top: { style: 'medium', color: { argb: BRAND } } };
  }
};

/**
 * Linha da memória de cálculo.
 * @param {*} ws Aba.
 * @param {number} rowNumber Linha.
 * @param {{label: string, unit?: ?number, values: Array<number|Object>, total?: ?Object, money?: boolean}} spec Conteúdo.
 * @returns {void}
 */
const writeMemoRow = (ws, rowNumber, {
  label, unit = null, values, total = null, money = true,
}) => {
  const row = ws.getRow(rowNumber);
  row.getCell(2).value = label;
  if (unit !== null) {
    row.getCell(3).value = unit;
    row.getCell(3).numFmt = MONEY;
  }
  if (total !== null) row.getCell(4).value = total;
  values.forEach((value, index) => { row.getCell(5 + index).value = value; });
  for (let col = 4; col <= 16; col += 1) row.getCell(col).numFmt = money ? MONEY : 'General';
};

/**
 * Memória de cálculo da escala de plantões: dias da vigência por dia da semana (fora feriados),
 * feriados, horas da escala por dia, horas de plantão (SUMPRODUCT), SOS, adicional e custo em fórmulas.
 * @param {*} ws Aba.
 * @param {number} start Primeira linha do bloco (após o título).
 * @param {BudgetItem} item Item do tipo plantao.
 * @param {number[]} costs Custos mensais calculados.
 * @returns {number} Próxima linha livre.
 */
const writePlantaoMemo = (ws, start, item, costs) => {
  const calc = /** @type {PlantaoCalc} */ (item.calculo);
  const details = item.meses.map((month, index) => plantaoMonthDetail(calc, month.qtd, index));
  const months = MONTHS_SHORT.map((_, index) => colLetter(5 + index));
  const sumOf = (rowNumber, result) => formula(`SUM(E${rowNumber}:P${rowNumber})`, result);
  const total = (values) => values.reduce((sum, value) => sum + value, 0);
  const rateRow = start;
  writeMemoRow(ws, rateRow, { label: 'Valor da hora (R$) · plantão e SOS', unit: calc.valorHora, values: [] });
  const pctRow = rateRow + 1;
  writeMemoRow(ws, pctRow, { label: 'Adicional Natal/Ano Novo (%)', unit: calc.adicionalPct, values: [] });
  ws.getRow(pctRow).getCell(3).numFmt = 'General';
  const rangeRow = pctRow + 1;
  writeMemoRow(ws, rangeRow, { label: 'Vigência', values: details.map((detail) => `${brDate(detail.calendario.inicio).slice(0, 5)}–${brDate(detail.calendario.fim).slice(0, 5)}`), money: false });
  const daysRow = rangeRow + 1;
  WEEKDAYS_LONG.forEach((day, index) => {
    const values = details.map((detail) => detail.calendario.porDia[index]);
    writeMemoRow(ws, daysRow + index, {
      label: `Dias · ${day}`, values, total: sumOf(daysRow + index, total(values)), money: false,
    });
  });
  const holidayRow = daysRow + DAYS;
  const holidayCounts = details.map((detail) => detail.calendario.feriados.length);
  writeMemoRow(ws, holidayRow, {
    label: 'Dias · Feriados (escala de domingo)', values: holidayCounts, total: sumOf(holidayRow, total(holidayCounts)), money: false,
  });
  const hoursRow = holidayRow + 1;
  WEEKDAYS_LONG.forEach((day, index) => {
    writeMemoRow(ws, hoursRow + index, {
      label: `Horas da escala · ${index === SUNDAY_INDEX ? 'Domingo/Feriado' : day}`,
      values: details.map((detail) => detail.horasDia[index]),
      money: false,
    });
  });
  const plantaoRow = hoursRow + DAYS;
  const lastDay = daysRow + DAYS - 1;
  const lastHours = hoursRow + DAYS - 1;
  const plantaoHours = details.map((detail) => detail.horasPlantao);
  writeMemoRow(ws, plantaoRow, {
    label: 'Horas de plantão no mês',
    values: months.map((letter, index) => formula(
      `SUMPRODUCT(${letter}${daysRow}:${letter}${lastDay},${letter}${hoursRow}:${letter}${lastHours})+${letter}${holidayRow}*${letter}${lastHours}`,
      plantaoHours[index],
    )),
    total: sumOf(plantaoRow, total(plantaoHours)),
    money: false,
  });
  const sosRow = plantaoRow + 1;
  const sos = details.map((detail) => detail.horasSos);
  writeMemoRow(ws, sosRow, {
    label: 'Horas de SOS', values: sos, total: sumOf(sosRow, total(sos)), money: false,
  });
  const extraRow = sosRow + 1;
  const extra = details.map((detail) => detail.horasAdicional);
  writeMemoRow(ws, extraRow, {
    label: 'Horas com adicional Natal/Ano Novo', values: extra, total: sumOf(extraRow, total(extra)), money: false,
  });
  const costRow = extraRow + 1;
  writeMemoRow(ws, costRow, {
    label: 'Custo (R$)',
    values: months.map((letter, index) => formula(
      `ROUND(${letter}${plantaoRow}*$C$${rateRow}+${letter}${sosRow}*$C$${rateRow}+${letter}${extraRow}*$C$${rateRow}*$C$${pctRow}/100,2)`,
      costs[index],
    )),
    total: sumOf(costRow, total(costs)),
  });
  ws.getRow(costRow).font = { bold: true };
  return costRow + 2;
};

/**
 * Bloco de um item calculado na memória de cálculo.
 * @param {*} ws Aba.
 * @param {number} start Linha inicial.
 * @param {Category} category Categoria.
 * @param {BudgetItem} item Item.
 * @returns {number} Próxima linha livre.
 */
const writeMemoItem = (ws, start, category, item) => {
  let r = start;
  const titleRow = ws.getRow(r);
  titleRow.getCell(1).value = `${category.nome} · ${item.nome}`;
  titleRow.getCell(2).value = TYPE_META[item.tipo].label;
  for (let col = 1; col <= 16; col += 1) {
    titleRow.getCell(col).font = { bold: true };
    titleRow.getCell(col).fill = solid(categoryTint(category.cor, 0.14));
  }
  r += 1;
  const months = MONTHS_SHORT.map((_, index) => colLetter(5 + index));
  const sumOf = (rowNumber, result) => formula(`SUM(E${rowNumber}:P${rowNumber})`, result);
  const costs = item.meses.map((month) => monthCost(month, item));

  if (item.tipo === ITEM_TYPES.HOURLY) {
    const calc = /** @type {HourlyCalc} */ (item.calculo);
    const currentRow = r;
    writeMemoRow(ws, currentRow, { label: 'Valor atual da hora (R$)', unit: calc.valorAtual, values: [] });
    const newRow = currentRow + 1;
    writeMemoRow(ws, newRow, { label: 'Valor novo da hora (R$)', unit: calc.valorNovo, values: [] });
    const weeksRow = newRow + 1;
    writeMemoRow(ws, weeksRow, { label: 'Semanas por mês', unit: calc.semanasMes, values: [] });
    ws.getRow(weeksRow).getCell(3).numFmt = 'General';
    calc.profissionais.forEach((person, index) => {
      writeMemoRow(ws, weeksRow + 1 + index, {
        label: `Horas/semana · ${person.nome || `Profissional ${index + 1}`}`,
        values: item.meses.map((month) => month.qtd[index] || 0),
        money: false,
      });
    });
    const people = calc.profissionais.length;
    const hoursRow = weeksRow + 1 + people;
    const hours = item.meses.map((month) => month.hc || 0);
    writeMemoRow(ws, hoursRow, {
      label: 'Horas no mês',
      values: people === 0 ? hours : months.map((letter, index) => formula(
        `ROUND(SUM(${letter}${weeksRow + 1}:${letter}${hoursRow - 1})*$C$${weeksRow},2)`,
        hours[index],
      )),
      total: sumOf(hoursRow, roundMoney(hours.reduce((sum, value) => sum + value, 0))),
      money: false,
    });
    const costRow = hoursRow + 1;
    writeMemoRow(ws, costRow, {
      label: 'Custo do reajuste (R$)',
      values: months.map((letter, index) => formula(`ROUND(${letter}${hoursRow}*MAX(0,$C$${newRow}-$C$${currentRow}),2)`, costs[index])),
      total: sumOf(costRow, costs.reduce((sum, value) => sum + value, 0)),
    });
    ws.getRow(costRow).font = { bold: true };
    return costRow + 2;
  }

  if (item.tipo === ITEM_TYPES.PLANTAO) return writePlantaoMemo(ws, r, item, costs);

  if (item.tipo === ITEM_TYPES.PERCENT) {
    const calc = /** @type {PercentCalc} */ (item.calculo);
    const baseRow = r;
    writeMemoRow(ws, baseRow, { label: 'Valor base (R$)', unit: calc.base, values: [] });
    const pctRow = baseRow + 1;
    writeMemoRow(ws, pctRow, {
      label: '% de aumento sobre a base', values: item.meses.map((month) => monthPercent(month.qtd)), money: false,
    });
    const costRow = pctRow + 1;
    writeMemoRow(ws, costRow, {
      label: 'Custo (R$)',
      values: months.map((letter, index) => formula(`ROUND($C$${baseRow}*(1+${letter}${pctRow}/100),2)`, costs[index])),
      total: sumOf(costRow, costs.reduce((sum, value) => sum + value, 0)),
    });
    ws.getRow(costRow).font = { bold: true };
    return costRow + 2;
  }

  if (isUnitPriced(item.tipo)) {
    const meta = TYPE_META[item.tipo];
    const qtyRow = r;
    writeMemoRow(ws, qtyRow, {
      label: meta.qtyLabel, values: item.meses.map((month) => month.hc), money: false,
    });
    const unitRow = qtyRow + 1;
    writeMemoRow(ws, unitRow, { label: `${meta.unitLabel} (R$)`, values: item.meses.map((month) => month.unitario) });
    const costRow = unitRow + 1;
    writeMemoRow(ws, costRow, {
      label: 'Custo (R$)',
      values: months.map((letter, index) => formula(`ROUND(${letter}${qtyRow}*${letter}${unitRow},2)`, costs[index])),
      total: sumOf(costRow, costs.reduce((sum, value) => sum + value, 0)),
    });
    ws.getRow(costRow).font = { bold: true };
    return costRow + 2;
  }

  const calc = /** @type {ProgressionCalc} */ (item.calculo);
  const baseRow = r;
  writeMemoRow(ws, baseRow, { label: 'Valor base (R$)', values: item.meses.map(() => calc.base), total: sumOf(baseRow, calc.base * 12) });
  const driverRows = calc.progressoes.map((driver, index) => {
    const rowNumber = baseRow + 1 + index;
    const quantities = item.meses.map((month) => month.qtd[index] || 0);
    writeMemoRow(ws, rowNumber, {
      label: `Qtd · ${driver.nome || `Progressão ${index + 1}`}`,
      unit: driver.unitario,
      values: quantities,
      total: sumOf(rowNumber, quantities.reduce((sum, value) => sum + value, 0)),
      money: false,
    });
    return rowNumber;
  });
  const costRow = baseRow + 1 + calc.progressoes.length;
  writeMemoRow(ws, costRow, {
    label: 'Custo (R$)',
    values: months.map((letter, index) => {
      const terms = driverRows.map((rowNumber) => `${letter}${rowNumber}*$C$${rowNumber}`);
      return formula(`ROUND(${[`${letter}${baseRow}`, ...terms].join('+')},2)`, costs[index]);
    }),
    total: sumOf(costRow, costs.reduce((sum, value) => sum + value, 0)),
  });
  ws.getRow(costRow).font = { bold: true };
  return costRow + 2;
};

/**
 * Aba "Memória de cálculo" (só quando há itens calculados).
 * @param {*} workbook Workbook.
 * @param {BudgetSnapshot} snapshot Snapshot.
 * @returns {void}
 */
const buildMemoSheet = (workbook, snapshot) => {
  const entries = sortedCategories(snapshot).flatMap((category) => itemsOfCategory(snapshot, category.id)
    .filter((item) => item.tipo !== ITEM_TYPES.FIXED)
    .map((item) => ({ category, item })));
  if (entries.length === 0) return;
  const ws = workbook.addWorksheet('Memória de cálculo', {
    views: [{ state: 'frozen', xSplit: 2, ySplit: HEADER_ROW }],
  });
  ws.columns = [34, 36, 15, 16, ...MONTHS_SHORT.map(() => 12)].map((width) => ({ width }));
  writeTitle(ws, 'Memória de cálculo', 'Itens com headcount, reajuste do valor/hora, base + progressão, base + % progressivo ou escala de plantões. Linhas "Custo" são fórmulas.');
  writeHeader(ws, HEADER_ROW, ['Item', 'Componente', 'Valor por unidade', 'Ano', ...MONTHS_SHORT]);
  let rowNumber = HEADER_ROW + 1;
  entries.forEach(({ category, item }) => { rowNumber = writeMemoItem(ws, rowNumber, category, item); });
};

/**
 * Aba "Escala de plantões": para cada item desse tipo, a relação semanal de cada mês (plantonistas por
 * plantão e dia, horas por dia e por semana em fórmulas) — material para justificar o custo.
 * @param {*} workbook Workbook.
 * @param {BudgetSnapshot} snapshot Snapshot.
 * @returns {void}
 */
const buildPlantaoSheet = (workbook, snapshot) => {
  const entries = sortedCategories(snapshot).flatMap((category) => itemsOfCategory(snapshot, category.id)
    .filter((item) => item.tipo === ITEM_TYPES.PLANTAO)
    .map((item) => ({ category, item })));
  if (entries.length === 0) return;
  const ws = workbook.addWorksheet('Escala de plantões', { views: [{ state: 'frozen', ySplit: HEADER_ROW }] });
  ws.columns = [30, 12, 8, ...WEEKDAYS_SHORT.map(() => 9), 11].map((width) => ({ width }));
  writeTitle(ws, 'Escala de plantões', 'Relação semanal de cada mês: plantonistas por plantão e dia (Dom/Fer vale para domingos e feriados). Horas em fórmulas.');
  const labels = ['Plantão', 'Período', 'h', ...WEEKDAYS_SHORT.map((day, index) => (index === SUNDAY_INDEX ? 'Dom/Fer' : day)), 'h/semana'];
  writeHeader(ws, HEADER_ROW, labels);
  const firstDayCol = 4;
  const lastDayCol = firstDayCol + DAYS - 1;
  const weekCol = lastDayCol + 1;
  let r = HEADER_ROW + 1;
  entries.forEach(({ category, item }) => {
    const calc = /** @type {PlantaoCalc} */ (item.calculo);
    item.meses.forEach((month, monthIndex) => {
      const detail = plantaoMonthDetail(calc, month.qtd, monthIndex);
      const head = ws.getRow(r);
      head.getCell(1).value = `${item.nome} · ${MONTHS_LONG[monthIndex]} (${brDate(detail.calendario.inicio)} a ${brDate(detail.calendario.fim)}) · ${detail.horasSemana} h/semana · ${detail.horasPlantao} h no mês`;
      for (let col = 1; col <= weekCol; col += 1) {
        head.getCell(col).font = { bold: true };
        head.getCell(col).fill = solid(categoryTint(category.cor, 0.14));
      }
      r += 1;
      const first = r;
      calc.plantoes.forEach((shift, shiftIndex) => {
        const row = ws.getRow(r);
        row.getCell(1).value = shift.nome;
        row.getCell(2).value = shiftPeriod(shift);
        row.getCell(3).value = shiftHours(shift);
        let count = 0;
        for (let day = 0; day < DAYS; day += 1) {
          const value = slotCount(month.qtd, shiftIndex, day);
          count += value;
          row.getCell(firstDayCol + day).value = value;
        }
        row.getCell(weekCol).value = formula(`C${r}*SUM(${colLetter(firstDayCol)}${r}:${colLetter(lastDayCol)}${r})`, count * shiftHours(shift));
        r += 1;
      });
      const last = r - 1;
      const foot = ws.getRow(r);
      foot.getCell(1).value = 'Horas por dia';
      for (let day = 0; day < DAYS; day += 1) {
        const letter = colLetter(firstDayCol + day);
        foot.getCell(firstDayCol + day).value = calc.plantoes.length > 0
          ? formula(`SUMPRODUCT($C${first}:$C${last},${letter}${first}:${letter}${last})`, detail.horasDia[day])
          : 0;
      }
      foot.getCell(weekCol).value = calc.plantoes.length > 0
        ? formula(`SUM(${colLetter(weekCol)}${first}:${colLetter(weekCol)}${last})`, detail.horasSemana)
        : 0;
      foot.font = { bold: true };
      r += 2;
    });
  });
};

/**
 * Gera e baixa o .xlsx do orçamento.
 * @param {BudgetSnapshot} snapshot Snapshot atual.
 * @param {{reviewer: string}} context Quem exportou (vai no subtítulo e nas propriedades).
 * @returns {Promise<void>} Promessa.
 */
const exportXlsx = async (snapshot, { reviewer }) => {
  const started = performance.now();
  const ExcelJS = await loadVendorScript('exceljs/exceljs.bare.min.js', 'ExcelJS');
  const workbook = new ExcelJS.Workbook();
  const now = new Date();
  workbook.creator = 'Orçamento · MediQuo';
  workbook.lastModifiedBy = reviewer || 'Orçamento';
  workbook.created = now;
  workbook.modified = now;
  workbook.title = snapshot.config.titulo;
  const subtitle = [snapshot.config.subtitulo, `exportado em ${formatDateTime(now.toISOString())}${reviewer ? ` por ${reviewer}` : ''}`]
    .filter(Boolean).join(' · ');
  buildBudgetSheet(workbook, snapshot, subtitle);
  buildMemoSheet(workbook, snapshot);
  buildPlantaoSheet(workbook, snapshot);
  const buffer = await workbook.xlsx.writeBuffer();
  downloadBlob(
    new Blob([buffer], { type: 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet' }),
    fileNameFor(snapshot.config.titulo, 'xlsx'),
  );
  console.info('[export] xlsx', { ms: Math.round(performance.now() - started), itens: snapshot.itens.length });
};

export default exportXlsx;
