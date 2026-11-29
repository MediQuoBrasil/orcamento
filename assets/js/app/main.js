/**
 * @fileoverview Página principal: orquestra estado, sincronização (stale-while-revalidate),
 * atualizações otimistas, renderização e ações de aprovação/edição.
 */

import APP_SETTINGS from '../config.js';
import { $, h, icon, clear } from '../core/dom.js';
import {
  initTheme, showToast, setSyncState, safeGet, safeSet, hasOpenLayer, confirmDialog,
} from '../core/ui.js';
import { callApi, isDemoMode } from '../core/api.js';
import { resetDemoDb } from '../core/mock-backend.js';
import {
  summarize, sortedCategories, itemsOfCategory, snapshotSignature, sumItems, STATUS,
} from '../core/model.js';
import { MONTHS_SHORT, MONTHS_LONG, formatMoney } from '../core/format.js';
import { renderStackedMonthly, renderLegend, renderRankedBars } from '../core/charts.js';
import { renderKpis, renderInsights } from './kpis.js';
import { renderTable } from './table.js';
import { openCellEditor, closeCellEditor } from './cell-editor.js';
import { askRejectReason, askIdentity } from './decision.js';
import exportCsv from './export.js';
import createHorizontalScroller from './hscroll.js';

/** @typedef {import('../core/types.js').BudgetSnapshot} BudgetSnapshot */
/** @typedef {import('../core/types.js').BudgetItem} BudgetItem */
/** @typedef {import('../core/types.js').DecisionStatus} DecisionStatus */

const STORAGE = Object.freeze({
  SNAPSHOT: 'orcamento-snapshot-cache-v1',
  AUTHOR: 'orcamento-autor',
  AUTHOR_ASKED: 'orcamento-autor-perguntado',
  VIEW: 'orcamento-view',
});

const CHART_SCOPES = Object.freeze([
  { id: 'solicitado', label: 'Solicitado' },
  { id: 'previsto', label: 'Sem recusados' },
  { id: 'aprovado', label: 'Aprovado' },
]);

const STATUS_FILTERS = Object.freeze([
  { id: 'todos', label: 'Todos' },
  { id: STATUS.PENDING, label: 'Em análise' },
  { id: STATUS.APPROVED, label: 'Aprovados' },
  { id: STATUS.REJECTED, label: 'Recusados' },
]);

/**
 * @typedef {Object} PageState
 * @property {?BudgetSnapshot} snapshot
 * @property {string} signature
 * @property {{query: string, status: string}} filters
 * @property {'meses'|'compacto'} view
 * @property {string} chartScope
 * @property {Set<string>} collapsed
 * @property {Set<string>} expanded
 * @property {string} autor
 * @property {number} pendingWrites
 * @property {Map<string, number>} busy
 * @property {boolean} hasError
 */

/** @type {PageState} */
const state = {
  snapshot: null,
  signature: '',
  filters: { query: '', status: 'todos' },
  view: safeGet(STORAGE.VIEW) === 'compacto' ? 'compacto' : 'meses',
  chartScope: 'solicitado',
  collapsed: new Set(),
  expanded: new Set(),
  autor: safeGet(STORAGE.AUTHOR) || '',
  pendingWrites: 0,
  busy: new Map(),
  hasError: false,
};

const dom = {
  main: $('#main'),
  title: $('#budgetTitle'),
  subtitle: $('#budgetSubtitle'),
  brandMark: $('#brandMark'),
  sync: $('#syncStatus'),
  btnIdentity: $('#btnIdentity'),
  btnExport: $('#btnExport'),
  btnPrint: $('#btnPrint'),
  themeToggle: /** @type {HTMLButtonElement} */ ($('#themeToggle')),
  demoBanner: $('#demoBanner'),
  kpis: $('#kpis'),
  insights: $('#insights'),
  chartScope: $('#chartScope'),
  chartMonthly: $('#chartMonthly'),
  chartMonthlyTitle: $('#chartMonthlyTitle'),
  chartLegend: $('#chartLegend'),
  chartCategories: $('#chartCategories'),
  toolbar: $('#tableToolbar'),
  tableScroll: $('#tableScroll'),
  table: /** @type {HTMLTableElement} */ ($('#budgetTable')),
  hScrollRail: $('#hScrollRail'),
  headWrap: $('#headWrap'),
  headTable: /** @type {HTMLTableElement} */ ($('#headTable')),
  footWrap: $('#footWrap'),
  footTable: /** @type {HTMLTableElement} */ ($('#footTable')),
  topbar: $('.topbar'),
};

/** Rolagem horizontal: barra fixa + cabeçalho e total fixos, alinhados à tabela. */
const hScroller = createHorizontalScroller({
  rail: dom.hScrollRail,
  scroller: dom.tableScroll,
  table: dom.table,
  root: dom.tableScroll.closest('.table-card'),
  mirrors: [
    { wrap: dom.headWrap, table: dom.headTable },
    { wrap: dom.footWrap, table: dom.footTable },
  ],
});

/** Referências da toolbar criadas uma única vez. */
const toolbarRefs = {
  /** @type {Map<string, HTMLElement>} */
  statusCounts: new Map(),
  /** @type {Map<string, HTMLButtonElement>} */
  statusButtons: new Map(),
  /** @type {Map<string, HTMLButtonElement>} */
  viewButtons: new Map(),
  /** @type {?HTMLElement} */
  note: null,
};

// ─── Estado de sincronização ──────────────────────────────────

/**
 * Atualiza o indicador de sync conforme o estado.
 * @returns {void}
 */
const updateSync = () => {
  if (state.pendingWrites > 0) setSyncState(dom.sync, 'saving', 'Salvando…');
  else if (state.hasError) setSyncState(dom.sync, 'error', 'Falha ao sincronizar');
  else if (isDemoMode()) setSyncState(dom.sync, 'demo', 'Modo demonstração');
  else setSyncState(dom.sync, 'saved', 'Sincronizado');
};

/**
 * Ids com escrita em andamento.
 * @returns {Set<string>} Ids.
 */
const busyIds = () => new Set(Array.from(state.busy.entries()).filter(([, count]) => count > 0).map(([id]) => id));

// ─── Renderização ─────────────────────────────────────────────

/**
 * Cabeçalho (título/subtítulo) a partir da config.
 * @returns {void}
 */
const renderHeader = () => {
  const { config } = state.snapshot;
  dom.title.textContent = config.titulo;
  dom.subtitle.textContent = config.subtitulo || `Exercício ${config.ano}`;
  document.title = `${config.titulo} · Visualização`;
};

/**
 * Itens considerados pelo escopo do gráfico.
 * @param {BudgetItem[]} items Itens.
 * @returns {BudgetItem[]} Itens no escopo.
 */
const itemsInScope = (items) => {
  if (state.chartScope === 'aprovado') return items.filter((item) => item.status === STATUS.APPROVED);
  if (state.chartScope === 'previsto') return items.filter((item) => item.status !== STATUS.REJECTED);
  return items;
};

/**
 * Gráficos (mensal empilhado + participação por categoria).
 * @returns {void}
 */
const renderCharts = () => {
  const { snapshot } = state;
  const categories = sortedCategories(snapshot);
  const series = categories.map((category) => ({
    id: category.id,
    name: category.nome,
    cor: category.cor,
    values: sumItems(itemsInScope(itemsOfCategory(snapshot, category.id))).months,
  }));
  const scopeLabel = CHART_SCOPES.find((scope) => scope.id === state.chartScope).label.toLowerCase();
  dom.chartMonthlyTitle.textContent = `Custo por mês e categoria · ${scopeLabel}`;
  renderStackedMonthly(dom.chartMonthly, { labels: [...MONTHS_SHORT], series, tooltipLabels: [...MONTHS_LONG] });
  renderLegend(dom.chartLegend, categories.length > 1 ? series : []);
  renderRankedBars(dom.chartCategories, categories.map((category) => {
    const items = itemsInScope(itemsOfCategory(snapshot, category.id));
    return {
      name: category.nome, cor: category.cor, value: sumItems(items).year, count: items.length,
    };
  }));
};

/**
 * Atualiza contadores e estados da toolbar.
 * @param {{visible: number, total: number}} counts Itens visíveis.
 * @returns {void}
 */
const updateToolbar = (counts) => {
  const summary = summarize(state.snapshot.itens);
  const countFor = {
    todos: summary.counts.total,
    [STATUS.PENDING]: summary.counts.pendente,
    [STATUS.APPROVED]: summary.counts.aprovado,
    [STATUS.REJECTED]: summary.counts.recusado,
  };
  toolbarRefs.statusCounts.forEach((el, id) => { el.textContent = String(countFor[id]); });
  toolbarRefs.statusButtons.forEach((button, id) => button.setAttribute('aria-pressed', String(state.filters.status === id)));
  toolbarRefs.viewButtons.forEach((button, id) => button.setAttribute('aria-pressed', String(state.view === id)));
  const filtering = state.filters.query.trim() !== '' || state.filters.status !== 'todos';
  toolbarRefs.note.textContent = filtering ? `Mostrando ${counts.visible} de ${counts.total} itens` : '';
};

/**
 * Renderiza só a tabela (operação frequente).
 * @returns {void}
 */
const renderTableOnly = () => {
  closeCellEditor();
  const counts = renderTable(dom.table, {
    snapshot: state.snapshot,
    filters: state.filters,
    view: state.view,
    collapsed: state.collapsed,
    expanded: state.expanded,
    canEdit: state.snapshot.config.permitirEdicaoPublica,
    busyIds: busyIds(),
  }, tableHandlers, { headTable: dom.headTable, footTable: dom.footTable }); // eslint-disable-line no-use-before-define
  updateToolbar(counts);
  hScroller.refresh();
};

/**
 * Renderiza a página inteira.
 * @returns {void}
 */
const renderAll = () => {
  if (!state.snapshot) return;
  const summary = summarize(state.snapshot.itens);
  renderHeader();
  renderKpis(dom.kpis, state.snapshot, summary);
  renderInsights(dom.insights, state.snapshot, summary);
  renderCharts();
  renderTableOnly();
  dom.main.setAttribute('aria-busy', 'false');
};

/**
 * Destaca células recém-editadas.
 * @param {string} itemId Item.
 * @param {number[]} indexes Meses.
 * @returns {void}
 */
const flashCells = (itemId, indexes) => {
  indexes.forEach((index) => {
    const cell = dom.table.querySelector(`td[data-item="${CSS.escape(itemId)}"][data-month="${index}"]`);
    if (cell) cell.classList.add('flash');
  });
};

// ─── Snapshot / sincronização ─────────────────────────────────

/**
 * Aceita um snapshot (do servidor ou do cache local) e re-renderiza.
 * @param {BudgetSnapshot} snapshot Snapshot.
 * @returns {boolean} true se o conteúdo mudou.
 */
const acceptSnapshot = (snapshot) => {
  const signature = snapshotSignature(snapshot);
  const changed = signature !== state.signature;
  state.snapshot = snapshot;
  state.signature = signature;
  // Snapshot é pequeno (~20–40 KB): localStorage basta para o stale-while-revalidate.
  safeSet(STORAGE.SNAPSHOT, JSON.stringify(snapshot));
  if (changed) renderAll();
  return changed;
};

/**
 * Busca o snapshot no servidor.
 * @returns {Promise<BudgetSnapshot>} Snapshot.
 */
const fetchSnapshot = () => callApi('getBudget');

/**
 * Recarrega do servidor (fonte da verdade), usado após erros.
 * @returns {Promise<void>} Promessa.
 */
const reloadFromServer = async () => {
  try {
    acceptSnapshot(await fetchSnapshot());
    state.hasError = false;
  } catch (error) {
    state.hasError = true;
  }
  updateSync();
};

/**
 * Atualização em segundo plano (polling), sem interromper o usuário.
 * @returns {Promise<void>} Promessa.
 */
const refreshInBackground = async () => {
  if (!state.snapshot || state.pendingWrites > 0 || hasOpenLayer() || document.hidden) return;
  try {
    const snapshot = await fetchSnapshot();
    if (state.pendingWrites > 0 || hasOpenLayer()) return;
    const changed = acceptSnapshot(snapshot);
    if (state.hasError) {
      state.hasError = false;
      updateSync();
    }
    if (changed) showToast('Orçamento atualizado com alterações recentes.');
  } catch (error) {
    state.hasError = true;
    updateSync();
  }
};

/**
 * Clona o snapshot atual para mutação otimista.
 * @returns {BudgetSnapshot} Cópia.
 */
const cloneSnapshot = () => /** @type {BudgetSnapshot} */ (structuredClone(state.snapshot));

/**
 * Executa uma escrita: otimista na UI, confirmada pelo servidor; em erro, recarrega.
 * @param {string} action Ação.
 * @param {Object} payload Payload.
 * @param {{itemIds?: string[], successMessage?: string, undo?: {label: string, onClick: function(): void}}} [options] Opções.
 * @returns {Promise<boolean>} true se salvou.
 */
const write = async (action, payload, { itemIds = [], successMessage, undo } = {}) => {
  state.pendingWrites += 1;
  itemIds.forEach((id) => state.busy.set(id, (state.busy.get(id) || 0) + 1));
  updateSync();
  let ok = false;
  try {
    const snapshot = await callApi(action, payload, { autor: state.autor });
    ok = true;
    state.hasError = false;
    state.pendingWrites -= 1;
    itemIds.forEach((id) => state.busy.set(id, state.busy.get(id) - 1));
    if (state.pendingWrites === 0) {
      if (!acceptSnapshot(snapshot)) renderTableOnly();
    }
    if (successMessage) showToast(successMessage, 'success', undo);
  } catch (error) {
    state.pendingWrites -= 1;
    itemIds.forEach((id) => state.busy.set(id, state.busy.get(id) - 1));
    state.hasError = true;
    showToast(error.message || 'Não foi possível salvar. Recarregando dados…', 'error');
    await reloadFromServer();
  }
  updateSync();
  return ok;
};

// ─── Ações ────────────────────────────────────────────────────

/**
 * Aplica mutação otimista nos itens indicados e re-renderiza.
 * @param {string[]} ids Itens.
 * @param {function(BudgetItem): BudgetItem} mutate Mutação.
 * @returns {void}
 */
const optimisticItems = (ids, mutate) => {
  const next = cloneSnapshot();
  const targets = new Set(ids);
  next.itens = next.itens.map((item) => (targets.has(item.id) ? mutate(item) : item));
  state.snapshot = next;
  state.signature = snapshotSignature(next);
  renderAll();
};

/**
 * Pede o nome do avaliador na primeira decisão (uma única vez).
 * @returns {Promise<void>} Promessa.
 */
const ensureIdentity = async () => {
  if (state.autor || safeGet(STORAGE.AUTHOR_ASKED)) return;
  safeSet(STORAGE.AUTHOR_ASKED, '1');
  const name = await askIdentity('');
  if (name) {
    state.autor = name;
    safeSet(STORAGE.AUTHOR, name);
    renderIdentityButton(); // eslint-disable-line no-use-before-define
  }
};

/**
 * Aplica uma decisão (com motivo opcional) a vários itens.
 * @param {BudgetItem[]} items Itens.
 * @param {DecisionStatus} status Novo status.
 * @param {string} motivo Motivo (recusa).
 * @param {{silent?: boolean}} [options] Sem toast de sucesso (ex.: desfazer).
 * @returns {Promise<void>} Promessa.
 */
const applyDecision = async (items, status, motivo = '', { silent = false } = {}) => {
  const ids = items.map((item) => item.id);
  const previous = items.map((item) => ({ id: item.id, status: item.status, motivo: item.motivoRecusa }));
  const stamp = new Date().toISOString();
  optimisticItems(ids, (item) => (status === STATUS.PENDING
    ? {
      ...item, status, motivoRecusa: '', decididoPor: '', decididoEm: '',
    }
    : {
      ...item, status, motivoRecusa: status === STATUS.REJECTED ? motivo : '', decididoPor: state.autor, decididoEm: stamp,
    }));

  const label = items.length === 1 ? `"${items[0].nome}"` : `${items.length} itens`;
  const message = {
    [STATUS.APPROVED]: `${label} aprovado${items.length > 1 ? 's' : ''}.`,
    [STATUS.REJECTED]: `${label} recusado${items.length > 1 ? 's' : ''}.`,
    [STATUS.PENDING]: `${label} voltou para análise.`,
  }[status];

  await write('setDecision', { itemIds: ids, status, motivo }, {
    itemIds: ids,
    successMessage: silent ? undefined : message,
    undo: silent ? undefined : {
      label: 'Desfazer',
      onClick: () => {
        // Agrupa por status anterior para restaurar exatamente o que havia.
        const groups = previous.reduce((acc, entry) => {
          const key = `${entry.status}|${entry.motivo}`;
          (acc[key] = acc[key] || []).push(entry);
          return acc;
        }, {});
        Object.values(groups).forEach((group) => {
          const restoreItems = state.snapshot.itens.filter((item) => group.some((entry) => entry.id === item.id));
          applyDecision(restoreItems, group[0].status, group[0].motivo, { silent: true });
        });
      },
    },
  });
};

/** @type {import('./table.js').TableHandlers} */
const tableHandlers = {
  onToggleCategory: (id) => {
    if (state.collapsed.has(id)) state.collapsed.delete(id);
    else state.collapsed.add(id);
    renderTableOnly();
  },
  onToggleDetail: (id) => {
    if (state.expanded.has(id)) state.expanded.delete(id);
    else state.expanded.add(id);
    renderTableOnly();
  },
  onEditCell: (cell, item, monthIndex) => {
    openCellEditor(cell, item, monthIndex, {
      onSave: (patches) => {
        optimisticItems([item.id], (current) => {
          const meses = current.meses.map((month) => ({ ...month }));
          patches.forEach((patch) => {
            meses[patch.index] = current.tipo === 'headcount'
              ? { hc: patch.hc, unitario: patch.unitario, valor: Math.round(patch.hc * patch.unitario * 100) / 100 }
              : { valor: patch.valor, hc: null, unitario: null };
          });
          const reopened = current.status !== STATUS.PENDING;
          return reopened
            ? {
              ...current, meses, status: STATUS.PENDING, motivoRecusa: '', decididoPor: '', decididoEm: '',
            }
            : { ...current, meses };
        });
        flashCells(item.id, patches.map((patch) => patch.index));
        const reopenedNote = item.status !== STATUS.PENDING ? ' Decisão reaberta.' : '';
        write('updateItemMonths', { itemId: item.id, meses: patches }, {
          itemIds: [item.id],
          successMessage: `${item.nome}: ${patches.length > 1 ? `${patches.length} meses atualizados` : `${MONTHS_LONG[patches[0].index]} atualizado`}.${reopenedNote}`,
        });
      },
    });
  },
  onDecide: async (item, status) => {
    await ensureIdentity();
    if (status === STATUS.REJECTED) {
      const motivo = await askRejectReason(item);
      if (motivo === null) return;
      applyDecision([item], status, motivo);
      return;
    }
    applyDecision([item], status);
  },
  onApproveCategory: async (category, pendingItems) => {
    const total = pendingItems.reduce((sum, item) => sum + item.meses.reduce((acc, month) => acc + month.valor, 0), 0);
    const confirmed = await confirmDialog({
      title: `Aprovar ${pendingItems.length} ${pendingItems.length === 1 ? 'item' : 'itens'} de "${category.nome}"?`,
      text: `Todos os itens em análise desta categoria serão aprovados (${formatMoney(total)} no ano).`,
      confirmLabel: 'Aprovar todos',
    });
    if (!confirmed) return;
    await ensureIdentity();
    applyDecision(pendingItems, STATUS.APPROVED);
  },
};

// ─── Toolbar, cabeçalho e eventos ─────────────────────────────

/**
 * Botão de identificação no topo.
 * @returns {void}
 */
const renderIdentityButton = () => {
  clear(dom.btnIdentity).append(icon('user'), h('span', { class: 'btn-label', text: state.autor ? state.autor : 'Identificar-se' }));
  dom.btnIdentity.title = state.autor ? 'Alterar nome do avaliador' : 'Informe seu nome para o histórico';
};

/**
 * Monta a toolbar da tabela (uma vez).
 * @returns {void}
 */
const buildToolbar = () => {
  let searchTimer = 0;
  const search = /** @type {HTMLInputElement} */ (h('input', {
    class: 'input', type: 'search', placeholder: 'Buscar item, categoria ou justificativa…', 'aria-label': 'Buscar no orçamento',
  }));
  search.addEventListener('input', () => {
    window.clearTimeout(searchTimer);
    searchTimer = window.setTimeout(() => {
      state.filters.query = search.value;
      renderTableOnly();
    }, 150);
  });

  const statusGroup = h('div', { class: 'segmented', role: 'group', 'aria-label': 'Filtrar por status' });
  STATUS_FILTERS.forEach((filter) => {
    const count = h('span', { class: 'count', text: '0' });
    const button = /** @type {HTMLButtonElement} */ (h('button', {
      type: 'button',
      onClick: () => {
        state.filters.status = filter.id;
        renderTableOnly();
      },
    }, filter.label, count));
    toolbarRefs.statusCounts.set(filter.id, count);
    toolbarRefs.statusButtons.set(filter.id, button);
    statusGroup.appendChild(button);
  });

  const viewGroup = h('div', { class: 'segmented', role: 'group', 'aria-label': 'Modo de visualização' });
  [{ id: 'meses', label: 'Mensal', iconName: 'columns' }, { id: 'compacto', label: 'Compacto', iconName: 'minimize' }].forEach((view) => {
    const button = /** @type {HTMLButtonElement} */ (h('button', {
      type: 'button',
      onClick: () => {
        state.view = /** @type {'meses'|'compacto'} */ (view.id);
        safeSet(STORAGE.VIEW, view.id);
        renderTableOnly();
      },
    }, icon(view.iconName, 14), view.label));
    toolbarRefs.viewButtons.set(view.id, button);
    viewGroup.appendChild(button);
  });

  toolbarRefs.note = h('span', { class: 'filter-note', 'aria-live': 'polite' });

  dom.toolbar.append(
    h('div', { class: 'search' }, icon('search'), search),
    statusGroup,
    toolbarRefs.note,
    h('div', { class: 'grow' }),
    h('button', {
      type: 'button',
      class: 'btn btn-ghost btn-sm',
      title: 'Expandir todas as categorias',
      onClick: () => { state.collapsed.clear(); renderTableOnly(); },
    }, icon('maximize', 14), 'Expandir'),
    h('button', {
      type: 'button',
      class: 'btn btn-ghost btn-sm',
      title: 'Recolher todas as categorias',
      onClick: () => {
        state.snapshot.categorias.forEach((category) => state.collapsed.add(category.id));
        renderTableOnly();
      },
    }, icon('minimize', 14), 'Recolher'),
    viewGroup,
  );
};

/**
 * Segmentos do escopo do gráfico.
 * @returns {void}
 */
const buildChartScope = () => {
  CHART_SCOPES.forEach((scope) => {
    const button = h('button', {
      type: 'button',
      'aria-pressed': String(state.chartScope === scope.id),
      text: scope.label,
      onClick: () => {
        state.chartScope = scope.id;
        dom.chartScope.querySelectorAll('button').forEach((el) => el.setAttribute('aria-pressed', String(el === button)));
        renderCharts();
      },
    });
    dom.chartScope.appendChild(button);
  });
};

/**
 * Esqueleto de carregamento.
 * @returns {void}
 */
const renderSkeleton = () => {
  clear(dom.kpis);
  [0, 1, 2, 3].forEach(() => {
    const block = h('div', { class: 'card kpi' }, h('div', { class: 'skeleton' }));
    block.firstChild.style.setProperty('height', '72px');
    dom.kpis.appendChild(block);
  });
};

/**
 * Estado de erro sem dados.
 * @param {string} message Mensagem.
 * @returns {void}
 */
const renderFatal = (message) => {
  clear(dom.headTable);
  clear(dom.footTable);
  clear(dom.table).appendChild(h('tbody', {}, h('tr', {}, h('td', { class: 'empty-state' }, icon('alert', 36), h('div', { text: message }), h('button', {
    type: 'button', class: 'btn btn-primary btn-sm', text: 'Tentar novamente', onClick: () => window.location.reload(),
  })))));
  clear(dom.kpis);
};

/**
 * Faixa do modo demonstração.
 * @returns {void}
 */
const renderDemoBanner = () => {
  if (!isDemoMode()) return;
  dom.demoBanner.hidden = false;
  dom.demoBanner.append(
    icon('info'),
    h('span', { text: 'Modo demonstração: os dados ficam apenas neste navegador. Configure API_URL em assets/js/config.js para usar a planilha.' }),
    h('button', {
      type: 'button',
      class: 'btn btn-ghost btn-sm',
      text: 'Restaurar dados',
      onClick: async () => {
        if (await confirmDialog({ title: 'Restaurar dados de demonstração?', text: 'Todas as alterações locais serão descartadas.', confirmLabel: 'Restaurar' })) {
          resetDemoDb();
          await reloadFromServer();
        }
      },
    }),
  );
};

/**
 * Liga botões globais.
 * @returns {void}
 */
const bindGlobalEvents = () => {
  dom.brandMark.appendChild(icon('wallet', 18));
  dom.btnExport.append(icon('download'), h('span', { class: 'btn-label', text: 'CSV' }));
  dom.btnExport.title = 'Exportar orçamento em CSV';
  dom.btnPrint.append(icon('printer'), h('span', { class: 'btn-label', text: 'Imprimir' }));
  dom.btnPrint.title = 'Imprimir / salvar em PDF';
  renderIdentityButton();

  dom.btnExport.addEventListener('click', () => {
    if (!state.snapshot) return;
    exportCsv(state.snapshot);
    showToast('CSV gerado.', 'success');
  });
  dom.btnPrint.addEventListener('click', () => {
    state.view = 'meses';
    state.collapsed.clear();
    renderTableOnly();
    window.print();
  });
  dom.btnIdentity.addEventListener('click', async () => {
    const name = await askIdentity(state.autor);
    if (name === null) return;
    state.autor = name;
    safeSet(STORAGE.AUTHOR, name);
    safeSet(STORAGE.AUTHOR_ASKED, '1');
    renderIdentityButton();
  });

  document.addEventListener('visibilitychange', () => { if (!document.hidden) refreshInBackground(); });
  document.addEventListener('themechange', () => { if (state.snapshot) renderCharts(); });

  // Altura real do topo (varia no mobile) para posicionar os elementos fixos logo abaixo dele.
  new ResizeObserver(() => {
    document.documentElement.style.setProperty('--topbar-h', `${dom.topbar.offsetHeight}px`);
  }).observe(dom.topbar);

  let resizeTimer = 0;
  new ResizeObserver(() => {
    window.clearTimeout(resizeTimer);
    resizeTimer = window.setTimeout(() => { if (state.snapshot) renderCharts(); }, 120);
  }).observe(dom.chartMonthly);
};

/**
 * Inicialização: cache local → render imediato → revalida no servidor.
 * @returns {Promise<void>} Promessa.
 */
const init = async () => {
  initTheme(dom.themeToggle);
  bindGlobalEvents();
  buildToolbar();
  buildChartScope();
  renderDemoBanner();
  updateSync();

  const cached = safeGet(STORAGE.SNAPSHOT);
  if (cached) {
    try {
      acceptSnapshot(JSON.parse(cached));
    } catch (error) {
      console.warn('[app] cache local inválido; ignorando');
    }
  }
  if (!state.snapshot) renderSkeleton();

  try {
    acceptSnapshot(await fetchSnapshot());
    state.hasError = false;
  } catch (error) {
    state.hasError = true;
    if (!state.snapshot) renderFatal(error.message || 'Não foi possível carregar o orçamento.');
    else showToast('Sem conexão com o servidor — exibindo a última versão salva.', 'error');
  }
  updateSync();
  window.setInterval(refreshInBackground, APP_SETTINGS.POLL_INTERVAL_MS);
};

init();
