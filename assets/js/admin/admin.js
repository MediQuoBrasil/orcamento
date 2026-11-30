/**
 * @fileoverview /admin/: autenticação por chave, construtor de categorias/itens, configurações e histórico.
 * Toda escrita é validada e autorizada no servidor; o frontend só melhora a experiência.
 */

import { $, h, icon } from '../core/dom.js';
import {
  initTheme, showToast, setSyncState, confirmDialog,
} from '../core/ui.js';
import { callApi, isDemoMode } from '../core/api.js';
import { resetDemoDb } from '../core/mock-backend.js';
import {
  itemsOfCategory, itemYearTotal, newId, normalizeSnapshot,
} from '../core/model.js';
import { ITEM_TYPES, isUnitPriced } from '../core/calc.js';
import { formatMoney } from '../core/format.js';
import { getStoredKey, storeKey, showGate } from './auth-gate.js';
import renderBuilder from './builder.js';
import { openItemDrawer, openDuplicateDrawer } from './item-drawer.js';
import { openSettings, openHistory } from './settings.js';

/** @typedef {import('../core/types.js').BudgetSnapshot} BudgetSnapshot */
/** @typedef {import('../core/types.js').BudgetItem} BudgetItem */
/** @typedef {import('../core/types.js').Category} Category */

/**
 * @typedef {Object} AdminState
 * @property {?BudgetSnapshot} snapshot
 * @property {string} adminKey
 * @property {number} pendingWrites
 * @property {boolean} hasError
 */

/** @type {AdminState} */
const state = {
  snapshot: null,
  adminKey: '',
  pendingWrites: 0,
  hasError: false,
};

const dom = {
  brandMark: $('#brandMark'),
  subtitle: $('#budgetSubtitle'),
  sync: $('#syncStatus'),
  linkView: $('#linkView'),
  btnHistory: $('#btnHistory'),
  btnSettings: $('#btnSettings'),
  btnLogout: $('#btnLogout'),
  themeToggle: /** @type {HTMLButtonElement} */ ($('#themeToggle')),
  demoBanner: $('#demoBanner'),
  summary: $('#summary'),
  builder: $('#builder'),
  btnNewCategory: $('#btnNewCategory'),
};

// ─── Infra ────────────────────────────────────────────────────

/**
 * Indicador de sincronização.
 * @returns {void}
 */
const updateSync = () => {
  if (state.pendingWrites > 0) setSyncState(dom.sync, 'saving', 'Salvando…');
  else if (state.hasError) setSyncState(dom.sync, 'error', 'Falha ao sincronizar');
  else if (isDemoMode()) setSyncState(dom.sync, 'demo', 'Modo demonstração');
  else setSyncState(dom.sync, 'saved', 'Tudo salvo');
};

/**
 * Re-renderiza a tela.
 * @returns {void}
 */
const render = () => {
  if (!state.snapshot) return;
  dom.subtitle.textContent = `${state.snapshot.config.titulo} · área administrativa`;
  document.title = `Admin · ${state.snapshot.config.titulo}`;
  renderBuilder(dom.builder, dom.summary, state.snapshot, builderHandlers); // eslint-disable-line no-use-before-define
};

/**
 * Volta para a tela de acesso quando a chave deixa de ser válida.
 * @returns {Promise<void>} Promessa.
 */
const handleUnauthorized = async () => {
  storeKey('');
  state.adminKey = await showGate((key) => callApi('verifyAdmin', {}, { adminKey: key }));
};

/**
 * Recarrega o snapshot do servidor.
 * @returns {Promise<void>} Promessa.
 */
const reload = async () => {
  try {
    state.snapshot = normalizeSnapshot(await callApi('getBudget'));
    state.hasError = false;
    render();
  } catch (error) {
    state.hasError = true;
    showToast(error.message || 'Não foi possível carregar o orçamento.', 'error');
  }
  updateSync();
};

/**
 * Escrita administrativa com atualização otimista opcional.
 * @param {string} action Ação.
 * @param {Object} payload Payload.
 * @param {{optimistic?: function(BudgetSnapshot): void, success?: string}} [options] Opções.
 * @returns {Promise<boolean>} true se salvou.
 */
const write = async (action, payload, { optimistic, success } = {}) => {
  if (optimistic) {
    const next = structuredClone(state.snapshot);
    optimistic(next);
    state.snapshot = next;
    render();
  }
  state.pendingWrites += 1;
  updateSync();
  try {
    const snapshot = await callApi(action, payload, { adminKey: state.adminKey, autor: 'Admin' });
    state.pendingWrites -= 1;
    state.hasError = false;
    if (state.pendingWrites === 0) {
      state.snapshot = normalizeSnapshot(snapshot);
      render();
    }
    if (success) showToast(success, 'success');
    updateSync();
    return true;
  } catch (error) {
    state.pendingWrites -= 1;
    state.hasError = true;
    updateSync();
    if (error.code === 'UNAUTHORIZED' || error.code === 'LOCKED') {
      showToast('Sessão administrativa expirada. Entre novamente.', 'error');
      await handleUnauthorized();
    } else {
      showToast(error.message || 'Não foi possível salvar.', 'error');
    }
    await reload();
    return false;
  }
};

/**
 * Próximo slot de cor livre (1–8), em ordem fixa.
 * @returns {number} Slot.
 */
const nextColor = () => {
  const used = new Set(state.snapshot.categorias.map((category) => category.cor));
  for (let slot = 1; slot <= 8; slot += 1) if (!used.has(slot)) return slot;
  return (state.snapshot.categorias.length % 8) + 1;
};

/**
 * Cria uma categoria e foca o título para edição.
 * @param {string} nome Nome inicial.
 * @returns {Promise<void>} Promessa.
 */
const createCategory = async (nome) => {
  const category = {
    id: newId(), nome, descricao: '', cor: nextColor(),
  };
  const ok = await write('saveCategory', { categoria: category }, {
    optimistic: (next) => {
      next.categorias.push({
        ...category, ordem: next.categorias.length, criadoEm: '', atualizadoEm: '',
      });
    },
    success: `Categoria "${nome}" criada.`,
  });
  if (!ok) return;
  const input = /** @type {?HTMLInputElement} */ (dom.builder.querySelector(`.cat-card[data-id="${CSS.escape(category.id)}"] .inline-input.title`));
  if (input) {
    input.scrollIntoView({ behavior: 'smooth', block: 'center' });
    input.focus();
    input.select();
  }
};

/**
 * Campos de um mês enviados ao servidor (o custo é sempre recalculado lá).
 * @param {import('../core/types.js').MonthEntry} month Mês.
 * @param {import('../core/types.js').ItemType} type Tipo do item.
 * @returns {Object} Payload do mês.
 */
const monthPayload = (month, type) => {
  if (isUnitPriced(type)) return { hc: month.hc || 0, unitario: month.unitario || 0 };
  if (type === ITEM_TYPES.PROGRESSION) return { qtd: (month.qtd || []).map((value) => value || 0) };
  return { valor: month.valor || 0 };
};

/**
 * Salva um item vindo do drawer.
 * @param {BudgetItem} item Item.
 * @param {boolean} isNew Se é criação.
 * @returns {Promise<boolean>} true se salvou.
 */
const saveItem = (item, isNew) => write('saveItem', {
  item: {
    id: item.id,
    categoriaId: item.categoriaId,
    nome: item.nome,
    detalhe: item.detalhe,
    tipo: item.tipo,
    calculo: item.calculo,
    justificativa: item.justificativa,
    meses: item.meses.map((month) => monthPayload(month, item.tipo)),
  },
}, { success: isNew ? `Item "${item.nome}" criado.` : `Item "${item.nome}" salvo.` });

/**
 * Exclui um item após confirmação.
 * @param {BudgetItem} item Item.
 * @returns {Promise<boolean>} true se excluiu.
 */
const deleteItem = async (item) => {
  const confirmed = await confirmDialog({
    title: `Excluir "${item.nome}"?`,
    text: `${formatMoney(itemYearTotal(item))} no ano serão removidos do orçamento. Esta ação não pode ser desfeita.`,
    confirmLabel: 'Excluir item',
    danger: true,
  });
  if (!confirmed) return false;
  return write('deleteItem', { id: item.id }, {
    optimistic: (next) => { next.itens = next.itens.filter((entry) => entry.id !== item.id); },
    success: `Item "${item.nome}" excluído.`,
  });
};

/**
 * Opções comuns do drawer.
 * @returns {Object} Opções.
 */
const drawerOptions = () => ({
  snapshot: state.snapshot,
  onDelete: deleteItem,
  onDuplicate: (source) => openDuplicateDrawer({ // eslint-disable-line no-use-before-define
    ...drawerOptions(), source, onSave: (draft) => saveItem(draft, true),
  }),
});

/** @type {import('./builder.js').BuilderHandlers} */
const builderHandlers = {
  onCreateCategory: (nome) => createCategory(nome),
  onRenameCategory: (category, { nome, descricao }) => write('saveCategory', {
    categoria: {
      id: category.id, nome, descricao, cor: category.cor,
    },
  }, {
    optimistic: (next) => {
      const target = next.categorias.find((entry) => entry.id === category.id);
      if (target) Object.assign(target, { nome, descricao });
    },
  }),
  onRecolorCategory: (category, cor) => write('saveCategory', {
    categoria: {
      id: category.id, nome: category.nome, descricao: category.descricao, cor,
    },
  }, {
    optimistic: (next) => {
      const target = next.categorias.find((entry) => entry.id === category.id);
      if (target) target.cor = cor;
    },
  }),
  onDeleteCategory: async (category) => {
    const items = itemsOfCategory(state.snapshot, category.id);
    const confirmed = await confirmDialog({
      title: `Excluir a categoria "${category.nome}"?`,
      text: items.length > 0
        ? `Os ${items.length} itens dela (${formatMoney(items.reduce((sum, item) => sum + itemYearTotal(item), 0))} no ano) também serão excluídos.`
        : 'A categoria está vazia.',
      confirmLabel: 'Excluir categoria',
      danger: true,
    });
    if (!confirmed) return;
    write('deleteCategory', { id: category.id }, {
      optimistic: (next) => {
        next.categorias = next.categorias.filter((entry) => entry.id !== category.id);
        next.itens = next.itens.filter((item) => item.categoriaId !== category.id);
      },
      success: `Categoria "${category.nome}" excluída.`,
    });
  },
  onReorderCategories: (ids) => write('reorderCategories', { ids }, {
    optimistic: (next) => {
      next.categorias.forEach((category) => { category.ordem = ids.indexOf(category.id); });
    },
  }),
  onAddItem: (categoryId) => openItemDrawer({
    ...drawerOptions(), item: null, categoryId, onSave: (draft) => saveItem(draft, true),
  }),
  onEditItem: (item) => openItemDrawer({
    ...drawerOptions(), item, categoryId: item.categoriaId, onSave: (draft) => saveItem(draft, false),
  }),
  onDuplicateItem: (item) => openDuplicateDrawer({
    ...drawerOptions(), source: item, onSave: (draft) => saveItem(draft, true),
  }),
  onDeleteItem: (item) => { deleteItem(item); },
  onReorderItems: (categoryId, ids) => write('reorderItems', { categoriaId: categoryId, ids }, {
    optimistic: (next) => {
      next.itens.forEach((item) => {
        const position = ids.indexOf(item.id);
        if (position >= 0) Object.assign(item, { categoriaId: categoryId, ordem: position });
      });
    },
  }),
};

// ─── Inicialização ────────────────────────────────────────────

/**
 * Liga os botões do topo.
 * @returns {void}
 */
const bindTopbar = () => {
  dom.brandMark.appendChild(icon('layers', 18));
  dom.linkView.append(icon('external'), h('span', { class: 'btn-label', text: 'Ver orçamento' }));
  dom.btnHistory.append(icon('history'), h('span', { class: 'btn-label', text: 'Histórico' }));
  dom.btnSettings.append(icon('settings'), h('span', { class: 'btn-label', text: 'Configurações' }));
  dom.btnLogout.appendChild(icon('logout'));
  dom.btnNewCategory.append(icon('plus'), 'Nova categoria');

  dom.btnNewCategory.addEventListener('click', () => createCategory('Nova categoria'));
  dom.btnHistory.addEventListener('click', () => openHistory(() => callApi('getHistory', { limit: 150 }, { adminKey: state.adminKey })));
  dom.btnSettings.addEventListener('click', () => {
    if (!state.snapshot) return;
    openSettings(state.snapshot.config, (config) => write('updateConfig', { config }, { success: 'Configurações salvas.' }));
  });
  dom.btnLogout.addEventListener('click', () => {
    storeKey('');
    window.location.reload();
  });

  if (isDemoMode()) {
    dom.demoBanner.hidden = false;
    dom.demoBanner.append(
      icon('info'),
      h('span', { text: 'Modo demonstração: alterações ficam apenas neste navegador e aparecem na página principal aberta aqui.' }),
      h('button', {
        type: 'button',
        class: 'btn btn-ghost btn-sm',
        text: 'Restaurar dados',
        onClick: async () => {
          if (await confirmDialog({ title: 'Restaurar dados de demonstração?', text: 'Todas as alterações locais serão descartadas.', confirmLabel: 'Restaurar' })) {
            resetDemoDb();
            await reload();
          }
        },
      }),
    );
  }
};

/**
 * Inicialização: valida a chave (sessão ou tela de acesso) e carrega o construtor.
 * @returns {Promise<void>} Promessa.
 */
const init = async () => {
  initTheme(dom.themeToggle);
  bindTopbar();
  updateSync();

  const stored = getStoredKey();
  let authenticated = false;
  if (stored) {
    try {
      await callApi('verifyAdmin', {}, { adminKey: stored });
      state.adminKey = stored;
      authenticated = true;
    } catch (error) {
      storeKey('');
    }
  }
  if (!authenticated) {
    state.adminKey = await showGate((key) => callApi('verifyAdmin', {}, { adminKey: key }));
  }
  await reload();
};

init();
