/**
 * @fileoverview Tipos de cálculo de custo: metadados de exibição e regras puras
 * (custo do mês, normalização, conversão entre tipos, simulação e textos explicativos).
 * Sem DOM e sem rede. As mesmas fórmulas são aplicadas no servidor (02_Validation.gs).
 */

import {
  roundMoney, formatDecimal, formatMoney, formatQuantity,
} from './format.js';

/** @typedef {import('./types.js').ItemType} ItemType */
/** @typedef {import('./types.js').MonthEntry} MonthEntry */
/** @typedef {import('./types.js').BudgetItem} BudgetItem */
/** @typedef {import('./types.js').ItemCalc} ItemCalc */
/** @typedef {import('./types.js').HourlyCalc} HourlyCalc */
/** @typedef {import('./types.js').ProgressionCalc} ProgressionCalc */
/** @typedef {import('./types.js').ProgressionDriver} ProgressionDriver */

const MONTHS = 12;

const ITEM_TYPES = Object.freeze({
  FIXED: 'fixo',
  HEADCOUNT: 'headcount',
  HOURLY: 'hora',
  PROGRESSION: 'progressao',
});

const CALC_LIMITS = Object.freeze({ MAX_DRIVERS: 6, DRIVER_NAME: 60 });

/**
 * @typedef {Object} TypeMeta
 * @property {ItemType} id
 * @property {string} label Rótulo no seletor "Como o custo é calculado".
 * @property {string} chip Texto do chip junto ao nome ('' = sem chip).
 * @property {string} formula Fórmula curta (tooltip do chip).
 * @property {string} hint Explicação exibida no admin.
 * @property {string} [qtyLabel] Rótulo da quantidade (tipos por unidade).
 * @property {string} [unitLabel] Rótulo do valor unitário (tipos por unidade).
 * @property {string} [qtySuffix] Sufixo da quantidade nas células (ex.: " h").
 */

/** @type {Readonly<Record<ItemType, TypeMeta>>} */
const TYPE_META = Object.freeze({
  fixo: {
    id: 'fixo',
    label: 'Valor fixo',
    chip: '',
    formula: 'Valor informado mês a mês',
    hint: 'Valor fixo: informe o custo de cada mês (ex.: assinatura, anuidade, pró-labore).',
  },
  headcount: {
    id: 'headcount',
    label: 'Headcount × valor',
    chip: 'HC',
    formula: 'Headcount × valor unitário',
    hint: 'Headcount × valor: informe quantas pessoas/licenças e o valor unitário em cada mês (ex.: Workspace 50,39 × usuários).',
    qtyLabel: 'Headcount',
    unitLabel: 'Valor unitário',
    qtySuffix: '',
  },
  hora: {
    id: 'hora',
    label: 'Valor/hora × horas',
    chip: 'HORA',
    formula: 'Horas simuladas × valor da hora',
    hint: 'Valor/hora × horas: informe as horas simuladas e o valor da hora em cada mês. O orçamento usa estes valores; na página principal a diretoria pode simular outros valores de hora sem alterar nada.',
    qtyLabel: 'Horas',
    unitLabel: 'Valor da hora',
    qtySuffix: ' h',
  },
  progressao: {
    id: 'progressao',
    label: 'Base + progressão',
    chip: 'BASE+',
    formula: 'Valor base + quantidade × valor de cada progressão',
    hint: 'Base + progressão: valor base mensal mais um valor por unidade adicional, com a quantidade de cada mês (ex.: AgendaZap R$ 314 + R$ 4,70 por profissional adicional + R$ 0,30 por serviço).',
  },
});

/** Ordem de exibição no seletor. */
const TYPE_ORDER = Object.freeze([ITEM_TYPES.FIXED, ITEM_TYPES.HEADCOUNT, ITEM_TYPES.HOURLY, ITEM_TYPES.PROGRESSION]);

/**
 * Indica se o valor é um tipo de cálculo conhecido.
 * @param {*} value Valor.
 * @returns {boolean} true se for um ItemType.
 */
const isItemType = (value) => TYPE_ORDER.includes(value);

/**
 * Tipos calculados como quantidade × valor unitário (usam `hc` e `unitario`).
 * @param {ItemType} type Tipo.
 * @returns {boolean} true para headcount e hora.
 */
const isUnitPriced = (type) => type === ITEM_TYPES.HEADCOUNT || type === ITEM_TYPES.HOURLY;

/**
 * Converte qualquer entrada em número finito não negativo arredondado a 2 casas.
 * Uso exclusivo para normalizar dados já validados pelo servidor/cache.
 * @param {*} value Valor.
 * @returns {number} Número ≥ 0.
 */
const toAmount = (value) => {
  const number = Number(value);
  return Number.isFinite(number) && number > 0 ? roundMoney(number) : 0;
};

/**
 * Quantidade × unitário em centavos.
 * @param {?number} qty Quantidade.
 * @param {?number} unit Valor unitário.
 * @returns {number} Custo.
 */
const unitCost = (qty, unit) => roundMoney((qty || 0) * (unit || 0));

/**
 * Parte variável de um mês da progressão (Σ quantidade × valor unitário), sem arredondar.
 * @param {ProgressionDriver[]} drivers Progressões.
 * @param {?number[]} qtd Quantidades do mês.
 * @returns {number} Valor variável.
 */
const rawExtra = (drivers, qtd) => drivers.reduce(
  (sum, driver, index) => sum + ((qtd && qtd[index]) || 0) * (driver.unitario || 0),
  0,
);

/**
 * Custo de um mês da progressão: base + Σ (quantidade × valor), arredondado uma única vez.
 * @param {ProgressionCalc} calc Parâmetros.
 * @param {?number[]} qtd Quantidades do mês.
 * @returns {number} Custo.
 */
const progressionCost = (calc, qtd) => roundMoney((calc.base || 0) + rawExtra(calc.progressoes, qtd));

/**
 * Custo de um mês conforme o tipo do item.
 * @param {MonthEntry} month Mês.
 * @param {Pick<BudgetItem, 'tipo'|'calculo'>} item Item (tipo e parâmetros).
 * @returns {number} Custo.
 */
const monthCost = (month, item) => {
  if (isUnitPriced(item.tipo)) return unitCost(month.hc, month.unitario);
  if (item.tipo === ITEM_TYPES.PROGRESSION && item.calculo) {
    return progressionCost(/** @type {ProgressionCalc} */ (item.calculo), month.qtd);
  }
  return roundMoney(month.valor || 0);
};

/**
 * Parâmetros normalizados para o tipo (preenche padrões, descarta lixo).
 * @param {ItemType} type Tipo.
 * @param {*} calc Parâmetros recebidos.
 * @returns {ItemCalc} Parâmetros.
 */
const normalizeCalc = (type, calc) => {
  const source = calc && typeof calc === 'object' ? calc : {};
  if (type === ITEM_TYPES.HOURLY) {
    const raw = source.valorAtual;
    const current = Number(raw);
    const missing = raw === null || raw === undefined || raw === '';
    return { valorAtual: missing || !Number.isFinite(current) || current < 0 ? null : roundMoney(current) };
  }
  if (type === ITEM_TYPES.PROGRESSION) {
    const drivers = Array.isArray(source.progressoes) ? source.progressoes : [];
    return {
      base: toAmount(source.base),
      progressoes: drivers.slice(0, CALC_LIMITS.MAX_DRIVERS).map((driver) => ({
        nome: String((driver && driver.nome) || '').slice(0, CALC_LIMITS.DRIVER_NAME),
        unitario: toAmount(driver && driver.unitario),
      })),
    };
  }
  return null;
};

/**
 * Mês normalizado para o tipo, com `valor` sempre recalculado.
 * @param {*} month Mês recebido.
 * @param {ItemType} type Tipo.
 * @param {ItemCalc} calc Parâmetros já normalizados.
 * @returns {MonthEntry} Mês.
 */
const normalizeMonth = (month, type, calc) => {
  const source = month && typeof month === 'object' ? month : {};
  if (isUnitPriced(type)) {
    const hc = toAmount(source.hc);
    const unitario = toAmount(source.unitario);
    return {
      valor: unitCost(hc, unitario), hc, unitario, qtd: null,
    };
  }
  if (type === ITEM_TYPES.PROGRESSION) {
    const progression = /** @type {ProgressionCalc} */ (calc);
    const qtd = progression.progressoes.map((_, index) => toAmount(Array.isArray(source.qtd) ? source.qtd[index] : 0));
    return {
      valor: progressionCost(progression, qtd), hc: null, unitario: null, qtd,
    };
  }
  return {
    valor: toAmount(source.valor), hc: null, unitario: null, qtd: null,
  };
};

/**
 * 12 meses zerados para o tipo.
 * @param {ItemType} type Tipo.
 * @param {ItemCalc} calc Parâmetros.
 * @returns {MonthEntry[]} Meses.
 */
const emptyMonths = (type, calc) => Array.from({ length: MONTHS }, () => normalizeMonth({}, type, calc));

/**
 * Recalcula `valor` de todos os meses (após mudar base/valores das progressões, por ex.).
 * @param {Pick<BudgetItem, 'tipo'|'calculo'|'meses'>} item Item (mutado).
 * @returns {void}
 */
const recomputeMonths = (item) => {
  item.meses.forEach((month) => { month.valor = monthCost(month, item); });
};

/**
 * Converte o item para outro tipo de cálculo.
 * Preserva o custo de cada mês quando possível (fixo ⇄ por unidade); headcount ⇄ hora mantém
 * quantidades e valores; para progressão, a base parte do custo de Janeiro (sem progressões).
 * @param {Pick<BudgetItem, 'tipo'|'calculo'|'meses'>} item Item atual.
 * @param {ItemType} to Novo tipo.
 * @returns {{tipo: ItemType, calculo: ItemCalc, meses: MonthEntry[]}} Dados convertidos.
 */
const convertItem = (item, to) => {
  const costs = item.meses.map((month) => monthCost(month, item));
  const calculo = normalizeCalc(to, item.tipo === to ? item.calculo : null);
  let meses;
  if (isUnitPriced(to)) {
    meses = item.meses.map((month, index) => (isUnitPriced(item.tipo)
      ? normalizeMonth(month, to, calculo)
      : normalizeMonth({ hc: 1, unitario: costs[index] }, to, calculo)));
  } else if (to === ITEM_TYPES.PROGRESSION) {
    if (item.tipo !== to) /** @type {ProgressionCalc} */ (calculo).base = costs[0];
    meses = item.meses.map((month) => normalizeMonth(item.tipo === to ? month : {}, to, calculo));
  } else {
    meses = costs.map((valor) => normalizeMonth({ valor }, to, calculo));
  }
  return { tipo: to, calculo, meses };
};

// ─── Textos explicativos ───────────────────────────────────────

/**
 * "3 a 36" ou "80" (quando constante).
 * @param {number[]} values Valores.
 * @param {function(number): string} format Formatação.
 * @returns {string} Texto.
 */
const rangeText = (values, format) => {
  const min = Math.min(...values);
  const max = Math.max(...values);
  return min === max ? format(min) : `${format(min)} a ${format(max)}`;
};

/**
 * Sub-linha curta da célula do mês (null para valor fixo).
 * @param {BudgetItem} item Item.
 * @param {number} index Mês 0–11.
 * @returns {?string} Texto.
 */
const monthBreakdown = (item, index) => {
  const month = item.meses[index];
  if (isUnitPriced(item.tipo)) {
    return `${formatQuantity(month.hc)}${TYPE_META[item.tipo].qtySuffix} × ${formatDecimal(month.unitario)}`;
  }
  if (item.tipo !== ITEM_TYPES.PROGRESSION) return null;
  const { progressoes } = /** @type {ProgressionCalc} */ (item.calculo);
  if (progressoes.length === 0) return 'base';
  if (progressoes.length === 1) return `base + ${formatQuantity(month.qtd[0])} × ${formatDecimal(progressoes[0].unitario)}`;
  return `base + ${formatDecimal(rawExtra(progressoes, month.qtd))}`;
};

/**
 * Explicação completa do custo de um mês (tooltip).
 * @param {BudgetItem} item Item.
 * @param {number} index Mês 0–11.
 * @returns {?string} Texto.
 */
const monthFormula = (item, index) => {
  const month = item.meses[index];
  const total = formatMoney(monthCost(month, item));
  if (isUnitPriced(item.tipo)) {
    const meta = TYPE_META[item.tipo];
    return `${meta.qtyLabel}: ${formatQuantity(month.hc)}${meta.qtySuffix} × ${formatMoney(month.unitario)} = ${total}`;
  }
  if (item.tipo !== ITEM_TYPES.PROGRESSION) return null;
  const calc = /** @type {ProgressionCalc} */ (item.calculo);
  const parts = calc.progressoes.map((driver, driverIndex) => `${driver.nome || 'Progressão'}: ${formatQuantity(month.qtd[driverIndex])} × ${formatMoney(driver.unitario)}`);
  return [`Base ${formatMoney(calc.base)}`, ...parts].join(' + ').concat(` = ${total}`);
};

/**
 * Totais de um item por hora.
 * @param {BudgetItem} item Item do tipo hora.
 * @returns {{hours: number, budget: number, averageRate: number, uniformRate: ?number}} Totais.
 */
const hourlyTotals = (item) => {
  const hours = roundMoney(item.meses.reduce((sum, month) => sum + (month.hc || 0), 0));
  const budget = roundMoney(item.meses.reduce((sum, month) => sum + monthCost(month, item), 0));
  const rates = item.meses.filter((month) => (month.hc || 0) > 0).map((month) => month.unitario || 0);
  const uniformRate = rates.length > 0 && rates.every((rate) => rate === rates[0]) ? rates[0] : null;
  return {
    hours, budget, averageRate: hours > 0 ? roundMoney(budget / hours) : 0, uniformRate,
  };
};

/**
 * Custo anual simulado com outro valor de hora (mesmas horas de cada mês).
 * @param {BudgetItem} item Item do tipo hora.
 * @param {number} rate Valor da hora simulado.
 * @returns {number} Total do ano.
 */
const simulateHourly = (item, rate) => roundMoney(item.meses.reduce((sum, month) => sum + unitCost(month.hc, rate), 0));

/**
 * Linhas que explicam o cálculo do item (bloco "Cálculo" da linha de detalhe e memória do Excel).
 * @param {BudgetItem} item Item.
 * @returns {string[]} Linhas (vazio para valor fixo).
 */
const calcSummary = (item) => {
  const meta = TYPE_META[item.tipo];
  if (item.tipo === ITEM_TYPES.HEADCOUNT) {
    return [
      meta.formula,
      `Quantidade: ${rangeText(item.meses.map((month) => month.hc || 0), formatQuantity)} por mês`,
      `Valor unitário: ${rangeText(item.meses.map((month) => month.unitario || 0), formatMoney)}`,
    ];
  }
  if (item.tipo === ITEM_TYPES.HOURLY) {
    const totals = hourlyTotals(item);
    const current = /** @type {HourlyCalc} */ (item.calculo).valorAtual;
    const rate = rangeText(item.meses.map((month) => month.unitario || 0), formatMoney);
    return [
      meta.formula,
      `Valor da hora orçado: ${rate}${current !== null ? ` (atual: ${formatMoney(current)})` : ''}`,
      `Horas simuladas: ${formatQuantity(totals.hours)} h no ano · média ${formatQuantity(roundMoney(totals.hours / MONTHS))} h/mês`,
    ];
  }
  if (item.tipo === ITEM_TYPES.PROGRESSION) {
    const calc = /** @type {ProgressionCalc} */ (item.calculo);
    return [
      meta.formula,
      `Base: ${formatMoney(calc.base)}/mês`,
      ...calc.progressoes.map((driver, index) => `${driver.nome || 'Progressão'}: ${formatMoney(driver.unitario)} × ${rangeText(item.meses.map((month) => month.qtd[index] || 0), formatQuantity)} por mês`),
    ];
  }
  return [];
};

export {
  MONTHS,
  ITEM_TYPES,
  CALC_LIMITS,
  TYPE_META,
  TYPE_ORDER,
  isItemType,
  isUnitPriced,
  unitCost,
  progressionCost,
  monthCost,
  normalizeCalc,
  normalizeMonth,
  emptyMonths,
  recomputeMonths,
  convertItem,
  monthBreakdown,
  monthFormula,
  hourlyTotals,
  simulateHourly,
  calcSummary,
};
