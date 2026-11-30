/**
 * @fileoverview Cards de resumo (KPIs) e destaques automáticos da página principal.
 */

import { h, clear, icon } from '../core/dom.js';
import {
  formatMoney, formatPercent, MONTHS_LONG,
} from '../core/format.js';
import { itemYearTotal, sortedCategories, itemsOfCategory } from '../core/model.js';

/** @typedef {import('../core/types.js').BudgetSnapshot} BudgetSnapshot */
/** @typedef {import('../core/model.js').BudgetSummary} BudgetSummary */

/**
 * Card KPI pequeno, com barra da participação no total.
 * @param {{label: string, value: string, meta: string, iconName: string, tone: string, ratio: number}} props Props.
 * @returns {HTMLElement} Card.
 */
const smallKpi = ({
  label, value, meta, iconName, tone, ratio,
}) => {
  const fill = h('span', { class: `kpi-share-fill ${tone}` });
  fill.style.setProperty('width', `${Math.min(Math.max(ratio, 0), 1) * 100}%`);
  return h(
    'article',
    { class: 'card kpi' },
    h('div', { class: 'kpi-head' }, h('span', { class: 'eyebrow', text: label }), h('span', { class: ['kpi-icon', tone] }, icon(iconName))),
    h('div', { class: 'kpi-value', text: value }),
    h('div', { class: 'kpi-meta', text: meta }),
    h('div', { class: 'kpi-share', 'aria-hidden': 'true' }, fill),
  );
};

/**
 * Segmento da barra de status (proporção por valor).
 * @param {string} cls Classe.
 * @param {number} value Valor.
 * @param {number} total Total.
 * @param {string} label Rótulo acessível.
 * @returns {HTMLElement} Segmento.
 */
const statusSegment = (cls, value, total, label) => {
  const seg = h('span', { class: cls, title: label });
  seg.style.setProperty('width', `${total > 0 ? (value / total) * 100 : 0}%`);
  return seg;
};

/**
 * Renderiza os KPIs.
 * @param {HTMLElement} el Contêiner.
 * @param {BudgetSnapshot} snapshot Snapshot.
 * @param {BudgetSummary} summary Resumo.
 * @returns {void}
 */
const renderKpis = (el, snapshot, summary) => {
  clear(el);
  const { requested, approved, pending, rejected, counts } = summary;
  const total = requested.year;
  const share = (value) => formatPercent(total ? value / total : 0);
  const categoriesCount = snapshot.categorias.length;

  el.append(
    h(
      'article',
      { class: 'card kpi kpi-hero' },
      h('div', { class: 'kpi-head' }, h('span', { class: 'eyebrow', text: `Total solicitado · ${snapshot.config.ano}` }), h('span', { class: 'kpi-icon' }, icon('wallet'))),
      h('div', { class: 'kpi-value', text: formatMoney(total) }),
      h('div', { class: 'kpi-meta', text: `Média de ${formatMoney(total / 12)}/mês · ${counts.total} itens em ${categoriesCount} ${categoriesCount === 1 ? 'categoria' : 'categorias'}` }),
      h(
        'div',
        { class: 'status-bar', role: 'img', 'aria-label': `Aprovado ${share(approved.year)}, em análise ${share(pending.year)}, recusado ${share(rejected.year)}` },
        statusSegment('seg-good', approved.year, total, 'Aprovado'),
        statusSegment('seg-warn', pending.year, total, 'Em análise'),
        statusSegment('seg-bad', rejected.year, total, 'Recusado'),
      ),
      h(
        'div',
        { class: 'status-legend' },
        h('span', { class: 'good' }, icon('check'), `Aprovado ${share(approved.year)}`),
        h('span', { class: 'warn' }, icon('clock'), `Em análise ${share(pending.year)}`),
        h('span', { class: 'bad' }, icon('x'), `Recusado ${share(rejected.year)}`),
      ),
    ),
    smallKpi({
      label: 'Aprovado', value: formatMoney(approved.year), meta: `${counts.aprovado} ${counts.aprovado === 1 ? 'item' : 'itens'} · ${share(approved.year)} do total`, iconName: 'check', tone: 'good', ratio: total ? approved.year / total : 0,
    }),
    smallKpi({
      label: 'Em análise', value: formatMoney(pending.year), meta: `${counts.pendente} ${counts.pendente === 1 ? 'item aguardando' : 'itens aguardando'} decisão`, iconName: 'clock', tone: 'warn', ratio: total ? pending.year / total : 0,
    }),
    smallKpi({
      label: 'Recusado', value: formatMoney(rejected.year), meta: `${counts.recusado} ${counts.recusado === 1 ? 'item' : 'itens'} · economia de ${share(rejected.year)}`, iconName: 'x', tone: 'bad', ratio: total ? rejected.year / total : 0,
    }),
  );
};

/**
 * Card de destaque.
 * @param {string} iconName Ícone.
 * @param {string} title Título.
 * @param {string} text Texto.
 * @param {string} [tone] Tom.
 * @returns {HTMLElement} Card.
 */
const insightCard = (iconName, title, text, tone = '') => h(
  'div',
  { class: ['insight', tone] },
  icon(iconName),
  h('div', {}, h('strong', { text: title }), h('span', { text })),
);

/**
 * Destaque da evolução do custo mensal ao longo do ano (primeiro mês com custo → Dezembro).
 * Sem evolução mensurável, mostra o mês de pico.
 * @param {number[]} months Totais mensais.
 * @returns {?HTMLElement} Card.
 */
const trendInsight = (months) => {
  const start = months.findIndex((value) => value > 0);
  if (start < 0) return null;
  const last = months.length - 1;
  const first = months[start];
  const end = months[last];
  const change = (end - first) / first;
  if (start === last || Math.abs(change) < 0.01) {
    const peak = months.indexOf(Math.max(...months));
    return insightCard('sparkle', start === last ? `Custo concentrado em ${MONTHS_LONG[last]}` : 'Custo estável ao longo do ano', `Pico de ${formatMoney(months[peak])} em ${MONTHS_LONG[peak]}.`);
  }
  const growing = change > 0;
  return insightCard(
    growing ? 'trendUp' : 'trendDown',
    `${growing ? 'Crescimento' : 'Queda'} de ${formatPercent(Math.abs(change))} no ano`,
    `De ${formatMoney(first)} em ${MONTHS_LONG[start]} para ${formatMoney(end)} em ${MONTHS_LONG[last]}.`,
  );
};

/**
 * Renderiza destaques calculados a partir dos dados (pensados para quem aprova:
 * evolução, concentração por categoria e por item, andamento das decisões).
 * @param {HTMLElement} el Contêiner.
 * @param {BudgetSnapshot} snapshot Snapshot.
 * @param {BudgetSummary} summary Resumo.
 * @returns {void}
 */
const renderInsights = (el, snapshot, summary) => {
  clear(el);
  const { requested, counts } = summary;
  if (counts.total === 0) {
    el.hidden = true;
    return;
  }
  el.hidden = false;
  const share = (value) => formatPercent(requested.year ? value / requested.year : 0);

  const categoryTotals = sortedCategories(snapshot).map((category) => ({
    category,
    total: itemsOfCategory(snapshot, category.id).reduce((sum, item) => sum + itemYearTotal(item), 0),
  })).sort((a, b) => b.total - a.total);
  const top = categoryTotals[0];
  const topItem = snapshot.itens
    .map((item) => ({ item, total: itemYearTotal(item) }))
    .sort((a, b) => b.total - a.total)[0];
  const decided = counts.aprovado + counts.recusado;

  el.append(
    trendInsight(requested.months),
    top && insightCard('layers', `${top.category.nome} lidera`, `Concentra ${share(top.total)} do orçamento (${formatMoney(top.total)}).`),
    topItem && topItem.total > 0 && insightCard('target', `Maior item: ${topItem.item.nome}`, `${formatMoney(topItem.total)} no ano — ${share(topItem.total)} do total solicitado.`),
    insightCard('check', `${decided} de ${counts.total} itens decididos`, decided === counts.total ? 'Orçamento totalmente revisado.' : `${counts.pendente} ainda aguardam aprovação ou recusa.`),
  );
};

export { renderKpis, renderInsights };
