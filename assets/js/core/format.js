/**
 * @fileoverview Formatação e parsing pt-BR (moeda, números, datas).
 */

const MONTHS_SHORT = Object.freeze(['Jan', 'Fev', 'Mar', 'Abr', 'Mai', 'Jun', 'Jul', 'Ago', 'Set', 'Out', 'Nov', 'Dez']);
const MONTHS_LONG = Object.freeze([
  'Janeiro', 'Fevereiro', 'Março', 'Abril', 'Maio', 'Junho',
  'Julho', 'Agosto', 'Setembro', 'Outubro', 'Novembro', 'Dezembro',
]);

const moneyFormatter = new Intl.NumberFormat('pt-BR', { style: 'currency', currency: 'BRL' });
const decimalFormatter = new Intl.NumberFormat('pt-BR', { minimumFractionDigits: 2, maximumFractionDigits: 2 });
const integerFormatter = new Intl.NumberFormat('pt-BR', { maximumFractionDigits: 2 });
const compactFormatter = new Intl.NumberFormat('pt-BR', { notation: 'compact', maximumFractionDigits: 1 });
const dateTimeFormatter = new Intl.DateTimeFormat('pt-BR', {
  day: '2-digit', month: '2-digit', year: 'numeric', hour: '2-digit', minute: '2-digit',
});

/**
 * Arredonda para centavos.
 * @param {number} value Valor.
 * @returns {number} Valor arredondado.
 */
const roundMoney = (value) => Math.round((Number(value) + Number.EPSILON) * 100) / 100;

/**
 * "R$ 1.234,56".
 * @param {number} value Valor.
 * @returns {string} Texto.
 */
const formatMoney = (value) => moneyFormatter.format(roundMoney(value || 0));

/**
 * "1.234,56" (sem símbolo, para células de tabela).
 * @param {number} value Valor.
 * @returns {string} Texto.
 */
const formatDecimal = (value) => decimalFormatter.format(roundMoney(value || 0));

/**
 * "3" ou "2,5" (headcount).
 * @param {number} value Valor.
 * @returns {string} Texto.
 */
const formatQuantity = (value) => integerFormatter.format(value || 0);

/**
 * "R$ 1,2 mi" (eixos de gráfico).
 * @param {number} value Valor.
 * @returns {string} Texto.
 */
const formatCompactMoney = (value) => `R$ ${compactFormatter.format(value || 0)}`;

/**
 * "12,3%".
 * @param {number} ratio Razão 0–1.
 * @returns {string} Texto.
 */
const formatPercent = (ratio) => {
  if (!Number.isFinite(ratio) || ratio === 0) return '0%';
  if (ratio > 0 && ratio < 0.001) return '<0,1%';
  return `${(ratio * 100).toLocaleString('pt-BR', { maximumFractionDigits: 1 })}%`;
};

/**
 * Data/hora local a partir de ISO.
 * @param {string} iso Timestamp ISO.
 * @returns {string} Texto ("" se inválido).
 */
const formatDateTime = (iso) => {
  if (!iso) return '';
  const date = new Date(iso);
  return Number.isNaN(date.getTime()) ? '' : dateTimeFormatter.format(date);
};

/**
 * Converte texto digitado (pt-BR ou en) em número. Aceita "1.234,56", "1234,56", "1234.56", "R$ 10".
 * @param {string} raw Texto.
 * @returns {?number} Número ou null quando inválido.
 */
const parseDecimal = (raw) => {
  if (typeof raw !== 'string') return null;
  let text = raw.replace(/[R$\s]/g, '');
  if (text === '') return null;
  if (text.includes(',')) {
    text = text.replace(/\./g, '').replace(',', '.');
  } else if ((text.match(/\./g) || []).length > 1 || /\.\d{3}$/.test(text)) {
    text = text.replace(/\./g, '');
  }
  if (!/^\d+(\.\d+)?$/.test(text)) return null;
  const value = Number(text);
  return Number.isFinite(value) ? value : null;
};

/**
 * Valor numérico → texto editável pt-BR ("1234,5" → "1.234,50").
 * @param {?number} value Valor.
 * @returns {string} Texto.
 */
const toInputValue = (value) => (value === null || value === undefined ? '' : formatDecimal(value));

export {
  MONTHS_SHORT,
  MONTHS_LONG,
  roundMoney,
  formatMoney,
  formatDecimal,
  formatQuantity,
  formatCompactMoney,
  formatPercent,
  formatDateTime,
  parseDecimal,
  toInputValue,
};
