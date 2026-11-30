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
/** @typedef {import('./types.js').PercentCalc} PercentCalc */
/** @typedef {import('./types.js').HourlyProfessional} HourlyProfessional */

const MONTHS = 12;

const ITEM_TYPES = Object.freeze({
  FIXED: 'fixo',
  HEADCOUNT: 'headcount',
  HOURLY: 'hora',
  PROGRESSION: 'progressao',
  PERCENT: 'percentual',
});

const CALC_LIMITS = Object.freeze({
  MAX_DRIVERS: 6, DRIVER_NAME: 60, MAX_PROFESSIONALS: 15, MAX_WEEKLY_HOURS: 168, MIN_WEEKS: 1, MAX_WEEKS: 5, MAX_PERCENT: 1000,
});

/** Semanas por mês usadas para converter horas semanais em horas do mês (padrão). */
const DEFAULT_WEEKS_PER_MONTH = 4;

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
    label: 'Reajuste do valor/hora',
    chip: 'HORA',
    formula: 'Horas do mês × (valor novo − valor atual da hora)',
    hint: 'Reajuste do valor/hora: orça só a diferença do aumento. Informe o valor atual e o novo da hora, os profissionais e as horas semanais de cada um mês a mês (horas do mês = horas semanais × semanas). Ex.: 103,5 h/sem × 4 = 414 h × (R$ 35 − R$ 30) = R$ 2.070/mês.',
  },
  progressao: {
    id: 'progressao',
    label: 'Base + progressão',
    chip: 'BASE+',
    formula: 'Valor base + quantidade × valor de cada progressão',
    hint: 'Base + progressão: valor base mensal mais um valor por unidade adicional, com a quantidade de cada mês (ex.: AgendaZap R$ 314 + R$ 4,70 por profissional adicional + R$ 0,30 por serviço).',
  },
  percentual: {
    id: 'percentual',
    label: 'Base + % progressivo',
    chip: 'BASE%',
    formula: 'Valor base × (1 + % de aumento do mês)',
    hint: 'Base + % progressivo: valor base mensal com um percentual de aumento sobre a base em cada mês, que pode crescer mês a mês (progressão aritmética). Ex.: base R$ 10.000 com +5% por mês a partir de Janeiro → Jan R$ 10.500 (+5%), Fev R$ 11.000 (+10%) … Dez R$ 16.000 (+60%).',
  },
});

/** Ordem de exibição no seletor. */
const TYPE_ORDER = Object.freeze([
  ITEM_TYPES.FIXED, ITEM_TYPES.HEADCOUNT, ITEM_TYPES.HOURLY, ITEM_TYPES.PROGRESSION, ITEM_TYPES.PERCENT,
]);

/**
 * Indica se o valor é um tipo de cálculo conhecido.
 * @param {*} value Valor.
 * @returns {boolean} true se for um ItemType.
 */
const isItemType = (value) => TYPE_ORDER.includes(value);

/**
 * Tipos em que o usuário informa quantidade × valor unitário (`hc` e `unitario`).
 * @param {ItemType} type Tipo.
 * @returns {boolean} true para headcount.
 */
const isUnitPriced = (type) => type === ITEM_TYPES.HEADCOUNT;

/**
 * Tipos com quantidades por mês em `qtd` (uma por progressão ou por profissional; no % progressivo,
 * um único valor: o percentual de aumento sobre a base).
 * @param {ItemType} type Tipo.
 * @returns {boolean} true para progressão, hora e % progressivo.
 */
const usesQuantities = (type) => type === ITEM_TYPES.PROGRESSION
  || type === ITEM_TYPES.HOURLY
  || type === ITEM_TYPES.PERCENT;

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
 * Percentual de aumento do mês no % progressivo (`qtd[0]`).
 * @param {?number[]} qtd Quantidades do mês.
 * @returns {number} Percentual (ex.: 5 = +5%).
 */
const monthPercent = (qtd) => (qtd && qtd[0]) || 0;

/**
 * Custo de um mês do % progressivo: base × (1 + percentual / 100), arredondado uma única vez.
 * Mesma fórmula do servidor (02_Validation.gs) e da memória de cálculo do Excel.
 * @param {PercentCalc} calc Parâmetros.
 * @param {?number[]} qtd Quantidades do mês ([percentual]).
 * @returns {number} Custo.
 */
const percentCost = (calc, qtd) => roundMoney((calc.base || 0) * (1 + monthPercent(qtd) / 100));

/**
 * Acréscimo por hora do reajuste (valor novo − valor atual, nunca negativo).
 * @param {HourlyCalc} calc Parâmetros.
 * @returns {number} Diferença por hora.
 */
const hourlyRateDiff = (calc) => roundMoney(Math.max(0, (calc.valorNovo || 0) - (calc.valorAtual || 0)));

/**
 * Soma das horas semanais dos profissionais no mês.
 * @param {?number[]} qtd Horas semanais de cada profissional.
 * @returns {number} Horas por semana.
 */
const weeklyHours = (qtd) => roundMoney((qtd || []).reduce((sum, value) => sum + (value || 0), 0));

/**
 * Horas do mês: horas semanais × semanas por mês.
 * @param {HourlyCalc} calc Parâmetros.
 * @param {?number[]} qtd Horas semanais de cada profissional.
 * @returns {number} Horas no mês.
 */
const hourlyMonthHours = (calc, qtd) => roundMoney(weeklyHours(qtd) * (calc.semanasMes || 0));

/**
 * Custo do reajuste no mês: horas do mês × (valor novo − valor atual).
 * Mesma fórmula do servidor (02_Validation.gs) e da memória de cálculo do Excel.
 * @param {HourlyCalc} calc Parâmetros.
 * @param {?number[]} qtd Horas semanais de cada profissional.
 * @returns {number} Custo.
 */
const hourlyMonthCost = (calc, qtd) => unitCost(hourlyMonthHours(calc, qtd), hourlyRateDiff(calc));

/**
 * Custo de um mês conforme o tipo do item.
 * @param {MonthEntry} month Mês.
 * @param {Pick<BudgetItem, 'tipo'|'calculo'>} item Item (tipo e parâmetros).
 * @returns {number} Custo.
 */
const monthCost = (month, item) => {
  if (isUnitPriced(item.tipo)) return unitCost(month.hc, month.unitario);
  if (item.tipo === ITEM_TYPES.HOURLY && item.calculo) {
    return hourlyMonthCost(/** @type {HourlyCalc} */ (item.calculo), month.qtd);
  }
  if (item.tipo === ITEM_TYPES.PROGRESSION && item.calculo) {
    return progressionCost(/** @type {ProgressionCalc} */ (item.calculo), month.qtd);
  }
  if (item.tipo === ITEM_TYPES.PERCENT && item.calculo) {
    return percentCost(/** @type {PercentCalc} */ (item.calculo), month.qtd);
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
    const people = Array.isArray(source.profissionais) ? source.profissionais : [];
    const weeks = Number(source.semanasMes);
    return {
      valorAtual: toAmount(source.valorAtual),
      valorNovo: toAmount(source.valorNovo),
      semanasMes: Number.isFinite(weeks) && weeks >= CALC_LIMITS.MIN_WEEKS && weeks <= CALC_LIMITS.MAX_WEEKS
        ? roundMoney(weeks)
        : DEFAULT_WEEKS_PER_MONTH,
      profissionais: people.slice(0, CALC_LIMITS.MAX_PROFESSIONALS).map((person) => ({
        nome: String((person && person.nome) || '').slice(0, CALC_LIMITS.DRIVER_NAME),
      })),
    };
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
  if (type === ITEM_TYPES.PERCENT) return { base: toAmount(source.base) };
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
  if (type === ITEM_TYPES.HOURLY) {
    const hourly = /** @type {HourlyCalc} */ (calc);
    const qtd = hourly.profissionais.map((_, index) => toAmount(Array.isArray(source.qtd) ? source.qtd[index] : 0));
    return {
      valor: hourlyMonthCost(hourly, qtd), hc: hourlyMonthHours(hourly, qtd), unitario: hourlyRateDiff(hourly), qtd,
    };
  }
  if (type === ITEM_TYPES.PROGRESSION) {
    const progression = /** @type {ProgressionCalc} */ (calc);
    const qtd = progression.progressoes.map((_, index) => toAmount(Array.isArray(source.qtd) ? source.qtd[index] : 0));
    return {
      valor: progressionCost(progression, qtd), hc: null, unitario: null, qtd,
    };
  }
  if (type === ITEM_TYPES.PERCENT) {
    const qtd = [Math.min(toAmount(Array.isArray(source.qtd) ? source.qtd[0] : 0), CALC_LIMITS.MAX_PERCENT)];
    return {
      valor: percentCost(/** @type {PercentCalc} */ (calc), qtd), hc: null, unitario: null, qtd,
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
 * Recalcula os meses (após mudar base/valores das progressões, a base do % progressivo ou
 * valores/semanas da hora).
 * @param {Pick<BudgetItem, 'tipo'|'calculo'|'meses'>} item Item (mutado).
 * @returns {void}
 */
const recomputeMonths = (item) => {
  if (item.tipo === ITEM_TYPES.HOURLY) {
    item.meses = item.meses.map((month) => normalizeMonth(month, item.tipo, item.calculo));
    return;
  }
  item.meses.forEach((month) => { month.valor = monthCost(month, item); });
};

/**
 * Converte o item para outro tipo de cálculo.
 * Preserva o custo de cada mês quando possível (fixo ⇄ headcount; hora → fixo/headcount);
 * para progressão e % progressivo, a base parte do custo de Janeiro (sem progressões / 0%);
 * hora começa vazio.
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
  } else if (to === ITEM_TYPES.PROGRESSION || to === ITEM_TYPES.PERCENT) {
    if (item.tipo !== to) /** @type {ProgressionCalc|PercentCalc} */ (calculo).base = costs[0];
    meses = item.meses.map((month) => normalizeMonth(item.tipo === to ? month : {}, to, calculo));
  } else if (to === ITEM_TYPES.HOURLY) {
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
  if (item.tipo === ITEM_TYPES.HOURLY) return `${formatQuantity(month.hc)} h × ${formatDecimal(month.unitario)}`;
  if (item.tipo === ITEM_TYPES.PERCENT) return `base + ${formatQuantity(monthPercent(month.qtd))}%`;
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
  if (item.tipo === ITEM_TYPES.HOURLY) {
    const calc = /** @type {HourlyCalc} */ (item.calculo);
    return `${formatQuantity(weeklyHours(month.qtd))} h/sem × ${formatQuantity(calc.semanasMes)} sem = ${formatQuantity(month.hc)} h × (${formatMoney(calc.valorNovo)} − ${formatMoney(calc.valorAtual)}) = ${total}`;
  }
  if (item.tipo === ITEM_TYPES.PERCENT) {
    const calc = /** @type {PercentCalc} */ (item.calculo);
    return `Base ${formatMoney(calc.base)} + ${formatQuantity(monthPercent(month.qtd))}% = ${total}`;
  }
  if (item.tipo !== ITEM_TYPES.PROGRESSION) return null;
  const calc = /** @type {ProgressionCalc} */ (item.calculo);
  const parts = calc.progressoes.map((driver, driverIndex) => `${driver.nome || 'Progressão'}: ${formatQuantity(month.qtd[driverIndex])} × ${formatMoney(driver.unitario)}`);
  return [`Base ${formatMoney(calc.base)}`, ...parts].join(' + ').concat(` = ${total}`);
};

/**
 * Totais de um item de reajuste do valor/hora.
 * @param {BudgetItem} item Item do tipo hora.
 * @returns {{hours: number, budget: number, atCurrent: number, atNew: number}} Horas no ano, custo do
 *   reajuste orçado e gasto total das horas com o valor atual e com o valor novo.
 */
const hourlyTotals = (item) => {
  const calc = /** @type {HourlyCalc} */ (item.calculo);
  const hours = roundMoney(item.meses.reduce((sum, month) => sum + (month.hc || 0), 0));
  const totalAt = (rate) => roundMoney(item.meses.reduce((sum, month) => sum + unitCost(month.hc, rate), 0));
  return {
    hours,
    budget: roundMoney(item.meses.reduce((sum, month) => sum + monthCost(month, item), 0)),
    atCurrent: totalAt(calc.valorAtual),
    atNew: totalAt(calc.valorNovo),
  };
};

/**
 * Custo anual do reajuste simulando outro valor novo da hora (mesmas horas de cada mês).
 * @param {BudgetItem} item Item do tipo hora.
 * @param {number} rate Valor novo da hora simulado.
 * @returns {number} Total do ano.
 */
const simulateHourly = (item, rate) => {
  const diff = roundMoney(Math.max(0, rate - /** @type {HourlyCalc} */ (item.calculo).valorAtual));
  return roundMoney(item.meses.reduce((sum, month) => sum + unitCost(month.hc, diff), 0));
};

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
    const calc = /** @type {HourlyCalc} */ (item.calculo);
    const totals = hourlyTotals(item);
    const people = calc.profissionais.map((person, index) => `${person.nome || `Profissional ${index + 1}`} ${rangeText(item.meses.map((month) => month.qtd[index] || 0), formatQuantity)}`);
    return [
      meta.formula,
      `Valor da hora: ${formatMoney(calc.valorAtual)} → ${formatMoney(calc.valorNovo)} (+${formatMoney(hourlyRateDiff(calc))}/h)`,
      ...(people.length > 0 ? [`Horas semanais: ${people.join(' · ')} (× ${formatQuantity(calc.semanasMes)} semanas/mês)`] : []),
      `Horas: ${formatQuantity(totals.hours)} h no ano · média ${formatQuantity(roundMoney(totals.hours / MONTHS))} h/mês`,
      `Gasto total dessas horas no ano: ${formatMoney(totals.atCurrent)} → ${formatMoney(totals.atNew)}`,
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
  if (item.tipo === ITEM_TYPES.PERCENT) {
    const calc = /** @type {PercentCalc} */ (item.calculo);
    const percents = item.meses.map((month) => monthPercent(month.qtd));
    const baseYear = roundMoney(calc.base * MONTHS);
    const total = roundMoney(item.meses.reduce((sum, month) => sum + monthCost(month, item), 0));
    return [
      meta.formula,
      `Base: ${formatMoney(calc.base)}/mês`,
      `Aumento sobre a base: ${rangeText(percents, (value) => `${formatQuantity(value)}%`)} (Jan ${formatQuantity(percents[0])}% → Dez ${formatQuantity(percents[MONTHS - 1])}%)`,
      `Ano: base ${formatMoney(baseYear)} + aumentos ${formatMoney(roundMoney(total - baseYear))} = ${formatMoney(total)}`,
    ];
  }
  return [];
};

export {
  MONTHS,
  ITEM_TYPES,
  CALC_LIMITS,
  DEFAULT_WEEKS_PER_MONTH,
  TYPE_META,
  TYPE_ORDER,
  isItemType,
  isUnitPriced,
  usesQuantities,
  unitCost,
  hourlyRateDiff,
  weeklyHours,
  hourlyMonthHours,
  progressionCost,
  monthPercent,
  percentCost,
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
