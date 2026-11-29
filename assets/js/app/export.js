/**
 * @fileoverview Exportação CSV (pt-BR: separador ";", BOM UTF-8 para abrir corretamente no Excel).
 */

import { MONTHS_SHORT, formatDecimal } from '../core/format.js';
import {
  itemMonthValues, itemYearTotal, sortedCategories, itemsOfCategory,
} from '../core/model.js';

/** @typedef {import('../core/types.js').BudgetSnapshot} BudgetSnapshot */

const STATUS_LABEL = Object.freeze({ aprovado: 'Aprovado', pendente: 'Em análise', recusado: 'Recusado' });

/**
 * Escapa um campo CSV e neutraliza injeção de fórmula (=, +, -, @).
 * @param {(string|number)} value Valor.
 * @returns {string} Campo seguro.
 */
const csvField = (value) => {
  let text = String(value ?? '');
  if (/^[=+\-@\t\r]/.test(text)) text = `'${text}`;
  return /[";\n\r]/.test(text) ? `"${text.replace(/"/g, '""')}"` : text;
};

/**
 * Gera e baixa o CSV do orçamento.
 * @param {BudgetSnapshot} snapshot Snapshot.
 * @returns {void}
 */
const exportCsv = (snapshot) => {
  const header = ['Categoria', 'Item', 'Detalhe', 'Tipo', `Ano ${snapshot.config.ano}`, ...MONTHS_SHORT, 'Status', 'Decidido por', 'Motivo da recusa', 'Justificativa'];
  const rows = [header];
  sortedCategories(snapshot).forEach((category) => {
    itemsOfCategory(snapshot, category.id).forEach((item) => {
      rows.push([
        category.nome,
        item.nome,
        item.detalhe,
        item.tipo === 'headcount' ? 'Headcount × valor' : 'Valor fixo',
        formatDecimal(itemYearTotal(item)),
        ...itemMonthValues(item).map(formatDecimal),
        STATUS_LABEL[item.status],
        item.decididoPor,
        item.motivoRecusa,
        item.justificativa,
      ]);
    });
  });
  const csv = `﻿${rows.map((row) => row.map(csvField).join(';')).join('\r\n')}`;
  const url = URL.createObjectURL(new Blob([csv], { type: 'text/csv;charset=utf-8' }));
  const link = document.createElement('a');
  link.href = url;
  link.download = `${snapshot.config.titulo.normalize('NFD').replace(/[̀-ͯ]/g, '').replace(/[^\w\- ]+/g, '').trim().replace(/\s+/g, '-') || 'orcamento'}.csv`;
  document.body.appendChild(link);
  link.click();
  link.remove();
  window.setTimeout(() => URL.revokeObjectURL(url), 1000);
};

export default exportCsv;
