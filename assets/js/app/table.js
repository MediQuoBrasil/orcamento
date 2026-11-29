/**
 * @fileoverview Tabela do orçamento: categorias → itens → meses, com decisão por item e totais.
 */

import { h, clear, icon } from '../core/dom.js';
import {
  MONTHS_SHORT, MONTHS_LONG, formatDecimal, formatQuantity, formatPercent, formatDateTime,
} from '../core/format.js';
import {
  itemMonthValues, itemYearTotal, sumItems, summarize, sortedCategories, itemsOfCategory, STATUS,
} from '../core/model.js';
import { sparkBars } from '../core/charts.js';

/** @typedef {import('../core/types.js').BudgetSnapshot} BudgetSnapshot */
/** @typedef {import('../core/types.js').BudgetItem} BudgetItem */
/** @typedef {import('../core/types.js').Category} Category */

/**
 * @typedef {Object} TableState
 * @property {BudgetSnapshot} snapshot
 * @property {{query: string, status: string}} filters
 * @property {'meses'|'compacto'} view
 * @property {Set<string>} collapsed Categorias recolhidas.
 * @property {Set<string>} expanded Itens com detalhe aberto.
 * @property {boolean} canEdit Edição de valores habilitada.
 * @property {Set<string>} busyIds Itens com escrita em andamento.
 */

/**
 * @typedef {Object} TableHandlers
 * @property {function(string): void} onToggleCategory
 * @property {function(string): void} onToggleDetail
 * @property {function(HTMLElement, BudgetItem, number): void} onEditCell
 * @property {function(BudgetItem, import('../core/types.js').DecisionStatus): void} onDecide
 * @property {function(Category, BudgetItem[]): void} onApproveCategory
 */

const STATUS_META = Object.freeze({
  [STATUS.APPROVED]: { label: 'Aprovado', cls: 'pill-good', iconName: 'check' },
  [STATUS.PENDING]: { label: 'Em análise', cls: 'pill-warn', iconName: 'clock' },
  [STATUS.REJECTED]: { label: 'Recusado', cls: 'pill-bad', iconName: 'x' },
});

/**
 * Normaliza texto para busca (sem acentos, minúsculo).
 * @param {string} text Texto.
 * @returns {string} Normalizado.
 */
const normalize = (text) => text.normalize('NFD').replace(/[̀-ͯ]/g, '').toLowerCase();

/**
 * Filtra itens pelos filtros ativos.
 * @param {BudgetItem[]} items Itens.
 * @param {Category} category Categoria.
 * @param {{query: string, status: string}} filters Filtros.
 * @returns {BudgetItem[]} Itens visíveis.
 */
const filterItems = (items, category, filters) => {
  const query = normalize(filters.query.trim());
  return items.filter((item) => {
    if (filters.status !== 'todos' && item.status !== filters.status) return false;
    if (!query) return true;
    return normalize(`${item.nome} ${item.detalhe} ${item.justificativa} ${category.nome}`).includes(query);
  });
};

/**
 * Célula monetária simples.
 * @param {number} value Valor.
 * @param {string} [extraClass] Classe extra.
 * @returns {HTMLTableCellElement} Célula.
 */
const moneyCell = (value, extraClass = '') => h('td', { class: ['col-month', extraClass, value === 0 && 'cell-zero'] }, value === 0 ? '—' : formatDecimal(value));

/**
 * Pill de status (ícone + rótulo, nunca só cor).
 * @param {import('../core/types.js').DecisionStatus} status Status.
 * @returns {HTMLElement} Pill.
 */
const statusPill = (status) => {
  const meta = STATUS_META[status];
  return h('span', { class: ['pill', meta.cls] }, icon(meta.iconName), meta.label);
};

/**
 * Cabeçalho da tabela.
 * @param {TableState} state Estado.
 * @returns {HTMLTableSectionElement} thead.
 */
const renderHead = (state) => {
  const year = state.snapshot.config.ano;
  const cells = state.view === 'meses'
    ? MONTHS_SHORT.map((month, index) => h('th', { class: 'col-month', scope: 'col', title: MONTHS_LONG[index], text: month }))
    : [
      h('th', { class: 'col-month', scope: 'col', text: 'Média/mês' }),
      h('th', { class: 'col-spark', scope: 'col', text: 'Distribuição' }),
      h('th', { class: 'col-month', scope: 'col', text: '% do total' }),
    ];
  return h(
    'thead',
    {},
    h(
      'tr',
      {},
      h('th', { class: 'col-item', scope: 'col', text: 'Categoria / item' }),
      h('th', { class: 'col-year', scope: 'col', text: `Ano ${year}` }),
      cells,
      h('th', { class: 'col-decision', scope: 'col', text: 'Decisão' }),
    ),
  );
};

/**
 * Linha de categoria.
 * @param {Category} category Categoria.
 * @param {BudgetItem[]} allItems Todos os itens da categoria.
 * @param {number} grandTotal Total geral.
 * @param {TableState} state Estado.
 * @param {TableHandlers} handlers Handlers.
 * @returns {HTMLTableRowElement} Linha.
 */
const renderCategoryRow = (category, allItems, grandTotal, state, handlers) => {
  const totals = sumItems(allItems);
  const summary = summarize(allItems);
  const expanded = !state.collapsed.has(category.id);
  const pendingItems = allItems.filter((item) => item.status === STATUS.PENDING);

  const monthCells = state.view === 'meses'
    ? totals.months.map((value) => moneyCell(value))
    : [
      moneyCell(totals.year / 12),
      h('td', { class: 'col-spark' }, sparkBars(totals.months, category.cor)),
      h('td', { class: 'col-month', text: formatPercent(grandTotal ? totals.year / grandTotal : 0) }),
    ];

  const row = h(
    'tr',
    { class: 'row-cat' },
    h(
      'td',
      { class: 'col-item' },
      h(
        'div',
        { class: 'cat-cell' },
        h('button', {
          type: 'button',
          class: 'cat-toggle',
          'aria-expanded': String(expanded),
          'aria-label': `${expanded ? 'Recolher' : 'Expandir'} ${category.nome}`,
          onClick: () => handlers.onToggleCategory(category.id),
        }, icon('chevron')),
        h('span', { class: 'cat-name', text: category.nome }),
        h('span', { class: 'cat-count', text: String(allItems.length) }),
      ),
      category.descricao && h('div', { class: 'cat-desc', text: category.descricao }),
    ),
    h('td', { class: 'col-year' }, h('span', { class: 'year-value', text: formatDecimal(totals.year) })),
    monthCells,
    h(
      'td',
      { class: 'col-decision' },
      h(
        'div',
        { class: 'cat-decision' },
        h('span', { class: 'tally good', title: 'Aprovados' }, icon('check'), String(summary.counts.aprovado)),
        h('span', { class: 'tally warn', title: 'Em análise' }, icon('clock'), String(summary.counts.pendente)),
        h('span', { class: 'tally bad', title: 'Recusados' }, icon('x'), String(summary.counts.recusado)),
        pendingItems.length > 0 && h('button', {
          type: 'button',
          class: 'btn btn-ghost btn-sm',
          title: 'Aprovar todos os itens em análise desta categoria',
          onClick: () => handlers.onApproveCategory(category, pendingItems),
        }, icon('check'), 'Todos'),
      ),
    ),
  );
  row.style.setProperty('--cat', `var(--cat-${category.cor})`);
  return row;
};

/**
 * Célula mensal de item (fixo ou headcount).
 * @param {BudgetItem} item Item.
 * @param {number} index Mês.
 * @param {number} value Valor do mês.
 * @param {TableState} state Estado.
 * @param {TableHandlers} handlers Handlers.
 * @returns {HTMLTableCellElement} Célula.
 */
const renderMonthCell = (item, index, value, state, handlers) => {
  const month = item.meses[index];
  const isHeadcount = item.tipo === 'headcount';
  const editable = state.canEdit && !state.busyIds.has(item.id);
  const cell = h(
    'td',
    {
      class: ['col-month', value === 0 && !isHeadcount && 'cell-zero', editable && 'is-editable'],
      dataset: { item: item.id, month: index },
    },
    value === 0 && !isHeadcount ? '—' : formatDecimal(value),
    isHeadcount && h('span', { class: 'cell-hc' }, h('b', { text: formatQuantity(month.hc) }), ` × ${formatDecimal(month.unitario)}`),
  );
  if (editable) {
    cell.tabIndex = 0;
    cell.setAttribute('role', 'button');
    cell.setAttribute('aria-label', `Editar ${MONTHS_LONG[index]} de ${item.nome}`);
    const open = () => handlers.onEditCell(cell, item, index);
    cell.addEventListener('click', open);
    cell.addEventListener('keydown', (event) => {
      if (event.key === 'Enter' || event.key === ' ') {
        event.preventDefault();
        open();
      }
    });
  }
  return cell;
};

/**
 * Coluna de decisão do item.
 * @param {BudgetItem} item Item.
 * @param {TableState} state Estado.
 * @param {TableHandlers} handlers Handlers.
 * @returns {HTMLTableCellElement} Célula.
 */
const renderDecisionCell = (item, state, handlers) => {
  const busy = state.busyIds.has(item.id);
  const approved = item.status === STATUS.APPROVED;
  const rejected = item.status === STATUS.REJECTED;
  return h(
    'td',
    { class: 'col-decision' },
    h(
      'div',
      { class: 'decision' },
      statusPill(item.status),
      h(
        'div',
        { class: 'decision-btns' },
        h('button', {
          type: 'button',
          class: 'decide-btn approve',
          'aria-pressed': String(approved),
          disabled: busy,
          title: approved ? 'Desfazer aprovação' : 'Aprovar',
          'aria-label': `${approved ? 'Desfazer aprovação de' : 'Aprovar'} ${item.nome}`,
          onClick: () => handlers.onDecide(item, approved ? STATUS.PENDING : STATUS.APPROVED),
        }, icon('check')),
        h('button', {
          type: 'button',
          class: 'decide-btn reject',
          'aria-pressed': String(rejected),
          disabled: busy,
          title: rejected ? 'Desfazer recusa' : 'Recusar',
          'aria-label': `${rejected ? 'Desfazer recusa de' : 'Recusar'} ${item.nome}`,
          onClick: () => handlers.onDecide(item, rejected ? STATUS.PENDING : STATUS.REJECTED),
        }, icon('x')),
      ),
    ),
  );
};

/**
 * Linha de item.
 * @param {BudgetItem} item Item.
 * @param {Category} category Categoria.
 * @param {number} grandTotal Total geral.
 * @param {TableState} state Estado.
 * @param {TableHandlers} handlers Handlers.
 * @returns {HTMLTableRowElement} Linha.
 */
const renderItemRow = (item, category, grandTotal, state, handlers) => {
  const values = itemMonthValues(item);
  const total = itemYearTotal(item);
  const hasDetail = Boolean(item.justificativa.trim() || item.motivoRecusa.trim());
  const isOpen = state.expanded.has(item.id);
  const detailId = `detail-${item.id}`;

  const monthCells = state.view === 'meses'
    ? values.map((value, index) => renderMonthCell(item, index, value, state, handlers))
    : [
      moneyCell(total / 12),
      h('td', { class: 'col-spark' }, sparkBars(values, category.cor)),
      h('td', { class: 'col-month', text: formatPercent(grandTotal ? total / grandTotal : 0) }),
    ];

  return h(
    'tr',
    { class: ['row-item', `status-${item.status}`] },
    h(
      'td',
      { class: 'col-item' },
      h(
        'div',
        { class: 'item-cell' },
        h(
          'div',
          { class: 'item-text' },
          h('div', { class: 'item-name' }, item.nome, item.tipo === 'headcount' && h('span', { class: 'chip-hc', title: 'Headcount × valor unitário', text: 'HC' })),
          item.detalhe && h('div', { class: 'item-detail', text: item.detalhe }),
        ),
        h('button', {
          type: 'button',
          class: ['icon-btn', 'just-btn', hasDetail && 'has-content'],
          'aria-expanded': String(isOpen),
          'aria-controls': detailId,
          title: hasDetail ? 'Ver justificativa' : 'Sem justificativa',
          'aria-label': `Justificativa de ${item.nome}`,
          onClick: () => handlers.onToggleDetail(item.id),
        }, icon('message')),
      ),
    ),
    h('td', { class: 'col-year' }, h('span', { class: 'year-value', text: formatDecimal(total) })),
    monthCells,
    renderDecisionCell(item, state, handlers),
  );
};

/**
 * Linha expandida com justificativa e dados da decisão.
 * @param {BudgetItem} item Item.
 * @param {number} colspan Colunas.
 * @returns {HTMLTableRowElement} Linha.
 */
const renderDetailRow = (item, colspan) => {
  const decided = item.status !== STATUS.PENDING;
  const decisionText = decided
    ? `${STATUS_META[item.status].label}${item.decididoPor ? ` por ${item.decididoPor}` : ''}${item.decididoEm ? ` em ${formatDateTime(item.decididoEm)}` : ''}.`
    : 'Aguardando decisão.';
  return h(
    'tr',
    { class: 'row-detail', id: `detail-${item.id}` },
    h(
      'td',
      { colspan },
      h(
        'div',
        { class: 'detail-wrap' },
        h(
          'div',
          { class: 'detail-block' },
          h('h4', { text: 'Justificativa' }),
          item.justificativa.trim()
            ? h('p', { text: item.justificativa })
            : h('p', { class: 'empty', text: 'Nenhuma justificativa cadastrada para este item.' }),
        ),
        h(
          'div',
          { class: 'detail-block' },
          h('h4', { text: 'Decisão' }),
          h('p', { text: decisionText }),
          item.status === STATUS.REJECTED && h(
            'div',
            { class: 'detail-reason' },
            h('p', { text: item.motivoRecusa.trim() || 'Recusado sem justificativa.' }),
          ),
        ),
      ),
    ),
  );
};

/**
 * Linha de total no rodapé.
 * @param {{label: string, iconName?: string, tone?: string, totals: {months: number[], year: number},
 *   main?: boolean, grandTotal: number}} props Props.
 * @param {TableState} state Estado.
 * @returns {HTMLTableRowElement} Linha.
 */
const renderTotalRow = ({
  label, iconName, tone, totals, main = false, grandTotal,
}, state) => {
  const cells = state.view === 'meses'
    ? totals.months.map((value) => moneyCell(value))
    : [
      moneyCell(totals.year / 12),
      h('td', { class: 'col-spark' }),
      h('td', { class: 'col-month', text: formatPercent(grandTotal ? totals.year / grandTotal : 0) }),
    ];
  return h(
    'tr',
    { class: main ? 'total-main' : 'total-sub' },
    h('td', { class: 'col-item' }, h('span', { class: ['foot-label', tone] }, iconName && icon(iconName), label)),
    h('td', { class: 'col-year', text: formatDecimal(totals.year) }),
    cells,
    h('td', { class: 'col-decision' }),
  );
};

/**
 * Renderiza a tabela inteira. O cabeçalho e a linha "Total do orçamento" também são
 * renderizados nas tabelas fixas (topo/rodapé), alinhadas pelo controlador de rolagem.
 * @param {HTMLTableElement} table Tabela principal.
 * @param {TableState} state Estado.
 * @param {TableHandlers} handlers Handlers.
 * @param {{headTable: HTMLTableElement, footTable: HTMLTableElement}} pinned Tabelas fixas.
 * @returns {{visible: number, total: number}} Contagem de itens visíveis.
 */
const renderTable = (table, state, handlers, { headTable, footTable }) => {
  clear(table);
  clear(headTable);
  clear(footTable);
  const { snapshot } = state;
  const colspan = 3 + (state.view === 'meses' ? 12 : 3);
  const summary = summarize(snapshot.itens);
  const grandTotal = summary.requested.year;
  const tbody = h('tbody');
  let visible = 0;
  const filtering = state.filters.query.trim() !== '' || state.filters.status !== 'todos';

  sortedCategories(snapshot).forEach((category) => {
    const allItems = itemsOfCategory(snapshot, category.id);
    const items = filterItems(allItems, category, state.filters);
    if (filtering && items.length === 0) return;
    visible += items.length;
    tbody.appendChild(renderCategoryRow(category, allItems, grandTotal, state, handlers));
    if (state.collapsed.has(category.id)) return;
    items.forEach((item) => {
      tbody.appendChild(renderItemRow(item, category, grandTotal, state, handlers));
      if (state.expanded.has(item.id)) tbody.appendChild(renderDetailRow(item, colspan));
    });
  });

  // A thead da tabela principal fica colapsada (só define larguras); a visível é a fixa.
  table.append(renderHead(state));
  headTable.append(renderHead(state));
  if (!tbody.firstChild) {
    tbody.appendChild(h('tr', {}, h('td', { colspan, class: 'empty-state' }, icon('search', 36), h('div', { text: filtering ? 'Nenhum item corresponde aos filtros.' : 'O orçamento ainda não tem categorias. Adicione pelo /admin/.' }))));
  }
  table.append(
    tbody,
    h(
      'tfoot',
      {},
      renderTotalRow({
        label: 'Aprovado', iconName: 'check', tone: 'good', totals: summary.approved, grandTotal,
      }, state),
      renderTotalRow({
        label: 'Em análise', iconName: 'clock', tone: 'warn', totals: summary.pending, grandTotal,
      }, state),
      renderTotalRow({
        label: 'Recusado', iconName: 'x', tone: 'bad', totals: summary.rejected, grandTotal,
      }, state),
    ),
  );
  footTable.append(h('tfoot', {}, renderTotalRow({
    label: 'Total do orçamento', totals: summary.requested, main: true, grandTotal,
  }, state)));
  return { visible, total: snapshot.itens.length };
};

export { renderTable, statusPill };
