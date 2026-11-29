/**
 * @fileoverview Regras de cálculo puras (sem DOM, sem rede). Fonte única para totais no frontend.
 */

import { roundMoney } from './format.js';

/** @typedef {import('./types.js').BudgetItem} BudgetItem */
/** @typedef {import('./types.js').BudgetSnapshot} BudgetSnapshot */
/** @typedef {import('./types.js').Category} Category */
/** @typedef {import('./types.js').MonthEntry} MonthEntry */
/** @typedef {import('./types.js').DecisionStatus} DecisionStatus */

const MONTH_COUNT = 12;
const STATUS = Object.freeze({ PENDING: 'pendente', APPROVED: 'aprovado', REJECTED: 'recusado' });

/**
 * @typedef {Object} Totals
 * @property {number[]} months Totais por mês.
 * @property {number} year Total do ano.
 */

/**
 * @typedef {Object} BudgetSummary
 * @property {Totals} requested Tudo o que foi solicitado.
 * @property {Totals} approved Somente aprovados.
 * @property {Totals} pending Somente pendentes.
 * @property {Totals} rejected Somente recusados.
 * @property {Totals} projected Solicitado sem os recusados (aprovado + pendente).
 * @property {{total: number, aprovado: number, pendente: number, recusado: number}} counts Contagens.
 */

/**
 * Array de 12 zeros.
 * @returns {number[]} Zeros.
 */
const zeros = () => new Array(MONTH_COUNT).fill(0);

/**
 * Custo de um mês normalizado (headcount = hc × unitário).
 * @param {MonthEntry} month Mês.
 * @param {'fixo'|'headcount'} type Tipo do item.
 * @returns {number} Custo.
 */
const monthCost = (month, type) => (type === 'headcount'
  ? roundMoney((month.hc || 0) * (month.unitario || 0))
  : roundMoney(month.valor || 0));

/**
 * Valores mensais de um item.
 * @param {BudgetItem} item Item.
 * @returns {number[]} 12 valores.
 */
const itemMonthValues = (item) => item.meses.map((month) => monthCost(month, item.tipo));

/**
 * Total anual de um item.
 * @param {BudgetItem} item Item.
 * @returns {number} Total.
 */
const itemYearTotal = (item) => roundMoney(itemMonthValues(item).reduce((sum, value) => sum + value, 0));

/**
 * Soma valores mensais de vários itens.
 * @param {BudgetItem[]} items Itens.
 * @returns {Totals} Totais.
 */
const sumItems = (items) => {
  const months = zeros();
  items.forEach((item) => {
    itemMonthValues(item).forEach((value, index) => { months[index] += value; });
  });
  const rounded = months.map(roundMoney);
  return { months: rounded, year: roundMoney(rounded.reduce((sum, value) => sum + value, 0)) };
};

/**
 * Resumo do orçamento por status.
 * @param {BudgetItem[]} items Itens.
 * @returns {BudgetSummary} Resumo.
 */
const summarize = (items) => {
  const byStatus = (status) => items.filter((item) => item.status === status);
  const approvedItems = byStatus(STATUS.APPROVED);
  const pendingItems = byStatus(STATUS.PENDING);
  const rejectedItems = byStatus(STATUS.REJECTED);
  return {
    requested: sumItems(items),
    approved: sumItems(approvedItems),
    pending: sumItems(pendingItems),
    rejected: sumItems(rejectedItems),
    projected: sumItems([...approvedItems, ...pendingItems]),
    counts: {
      total: items.length,
      aprovado: approvedItems.length,
      pendente: pendingItems.length,
      recusado: rejectedItems.length,
    },
  };
};

/**
 * Itens de uma categoria, ordenados.
 * @param {BudgetSnapshot} snapshot Snapshot.
 * @param {string} categoryId Id da categoria.
 * @returns {BudgetItem[]} Itens.
 */
const itemsOfCategory = (snapshot, categoryId) => snapshot.itens
  .filter((item) => item.categoriaId === categoryId)
  .sort((a, b) => a.ordem - b.ordem);

/**
 * Categorias ordenadas.
 * @param {BudgetSnapshot} snapshot Snapshot.
 * @returns {Category[]} Categorias.
 */
const sortedCategories = (snapshot) => [...snapshot.categorias].sort((a, b) => a.ordem - b.ordem);

/**
 * Normaliza meses ao trocar o tipo de um item, preservando o custo.
 * @param {MonthEntry[]} months Meses atuais.
 * @param {'fixo'|'headcount'} from Tipo atual.
 * @param {'fixo'|'headcount'} to Novo tipo.
 * @returns {MonthEntry[]} Meses convertidos.
 */
const convertMonths = (months, from, to) => {
  if (from === to) return months.map((month) => ({ ...month }));
  if (to === 'headcount') {
    return months.map((month) => ({ valor: roundMoney(month.valor || 0), hc: 1, unitario: roundMoney(month.valor || 0) }));
  }
  return months.map((month) => ({ valor: monthCost(month, from), hc: null, unitario: null }));
};

/**
 * Meses vazios para um tipo.
 * @param {'fixo'|'headcount'} type Tipo.
 * @returns {MonthEntry[]} 12 meses zerados.
 */
const emptyMonths = (type) => Array.from({ length: MONTH_COUNT }, () => (type === 'headcount'
  ? { valor: 0, hc: 0, unitario: 0 }
  : { valor: 0, hc: null, unitario: null }));

/**
 * Assinatura de conteúdo para detectar mudanças remotas (inclui edições manuais na planilha).
 * @param {BudgetSnapshot} snapshot Snapshot.
 * @returns {string} Assinatura.
 */
const snapshotSignature = (snapshot) => JSON.stringify([snapshot.config, snapshot.categorias, snapshot.itens]);

/**
 * Gera UUID v4 no cliente (ids idempotentes para retry seguro).
 * @returns {string} UUID.
 */
const newId = () => (window.crypto && typeof window.crypto.randomUUID === 'function'
  ? window.crypto.randomUUID()
  : 'xxxxxxxx-xxxx-4xxx-yxxx-xxxxxxxxxxxx'.replace(/[xy]/g, (char) => {
    const random = window.crypto.getRandomValues(new Uint8Array(1))[0] % 16;
    // eslint-disable-next-line no-bitwise
    return (char === 'x' ? random : ((random & 0x3) | 0x8)).toString(16);
  }));

export {
  MONTH_COUNT,
  STATUS,
  zeros,
  monthCost,
  itemMonthValues,
  itemYearTotal,
  sumItems,
  summarize,
  itemsOfCategory,
  sortedCategories,
  convertMonths,
  emptyMonths,
  snapshotSignature,
  newId,
};
