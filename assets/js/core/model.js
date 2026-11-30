/**
 * @fileoverview Regras de cálculo puras (sem DOM, sem rede). Fonte única para totais no frontend.
 */

import { roundMoney } from './format.js';
import {
  ITEM_TYPES, isItemType, monthCost, normalizeCalc, normalizeMonth,
} from './calc.js';

/** @typedef {import('./types.js').BudgetItem} BudgetItem */
/** @typedef {import('./types.js').BudgetSnapshot} BudgetSnapshot */
/** @typedef {import('./types.js').Category} Category */
/** @typedef {import('./types.js').MonthEntry} MonthEntry */
/** @typedef {import('./types.js').DecisionStatus} DecisionStatus */

const MONTH_COUNT = 12;
const STATUS = Object.freeze({ PENDING: 'pendente', APPROVED: 'aprovado', REJECTED: 'recusado' });
const STATUS_VALUES = Object.freeze([STATUS.PENDING, STATUS.APPROVED, STATUS.REJECTED]);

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
 * Valores mensais de um item.
 * @param {BudgetItem} item Item.
 * @returns {number[]} 12 valores.
 */
const itemMonthValues = (item) => item.meses.map((month) => monthCost(month, item));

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
 * Texto seguro a partir de qualquer valor ('' para nulo/indefinido).
 * @param {*} value Valor.
 * @returns {string} Texto.
 */
const asText = (value) => (value === null || value === undefined ? '' : String(value));

/**
 * Item bem formado a partir do servidor, do cache local ou do modo demonstração.
 * Aceita o formato anterior (`motivoRecusa`, sem `calculo`/`qtd`) para não quebrar caches antigos.
 * @param {*} raw Item recebido.
 * @returns {BudgetItem} Item normalizado.
 */
const normalizeItem = (raw) => {
  const tipo = isItemType(raw.tipo) ? raw.tipo : ITEM_TYPES.FIXED;
  const calculo = normalizeCalc(tipo, raw.calculo);
  const months = Array.isArray(raw.meses) ? raw.meses : [];
  return {
    id: asText(raw.id),
    categoriaId: asText(raw.categoriaId),
    nome: asText(raw.nome),
    detalhe: asText(raw.detalhe),
    tipo,
    calculo,
    ordem: Number(raw.ordem) || 0,
    justificativa: asText(raw.justificativa),
    status: STATUS_VALUES.includes(raw.status) ? raw.status : STATUS.PENDING,
    motivoDecisao: asText(raw.motivoDecisao !== undefined ? raw.motivoDecisao : raw.motivoRecusa),
    decididoPor: asText(raw.decididoPor),
    decididoEm: asText(raw.decididoEm),
    criadoEm: asText(raw.criadoEm),
    atualizadoEm: asText(raw.atualizadoEm),
    meses: Array.from({ length: MONTH_COUNT }, (_, index) => normalizeMonth(months[index], tipo, calculo, index)),
  };
};

/**
 * Snapshot bem formado (itens normalizados).
 * @param {*} raw Snapshot recebido.
 * @returns {BudgetSnapshot} Snapshot.
 */
const normalizeSnapshot = (raw) => ({
  ...raw,
  categorias: Array.isArray(raw.categorias) ? raw.categorias : [],
  itens: Array.isArray(raw.itens) ? raw.itens.map(normalizeItem) : [],
});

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
  itemMonthValues,
  itemYearTotal,
  sumItems,
  summarize,
  itemsOfCategory,
  sortedCategories,
  normalizeItem,
  normalizeSnapshot,
  snapshotSignature,
  newId,
};
