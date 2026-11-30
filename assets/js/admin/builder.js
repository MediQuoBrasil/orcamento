/**
 * @fileoverview Construtor visual (estilo "Wix"): cards de categoria com edição inline,
 * paleta de cor, itens arrastáveis (inclusive entre categorias) e categorias reordenáveis.
 */

import { h, clear, icon } from '../core/dom.js';
import { formatMoney, formatPercent } from '../core/format.js';
import {
  sortedCategories, itemsOfCategory, itemYearTotal, itemMonthValues, sumItems, summarize,
} from '../core/model.js';
import { sparkBars } from '../core/charts.js';
import { pushLayer, positionFloating } from '../core/ui.js';
import { statusPill } from '../app/table.js';
import { TYPE_META } from '../core/calc.js';

/** @typedef {import('../core/types.js').BudgetSnapshot} BudgetSnapshot */
/** @typedef {import('../core/types.js').BudgetItem} BudgetItem */
/** @typedef {import('../core/types.js').Category} Category */

/**
 * @typedef {Object} BuilderHandlers
 * @property {function(Category, {nome: string, descricao: string}): void} onRenameCategory
 * @property {function(Category, number): void} onRecolorCategory
 * @property {function(Category): void} onDeleteCategory
 * @property {function(string[]): void} onReorderCategories
 * @property {function(string): void} onCreateCategory
 * @property {function(string): void} onAddItem
 * @property {function(BudgetItem): void} onEditItem
 * @property {function(BudgetItem): void} onDuplicateItem
 * @property {function(BudgetItem): void} onDeleteItem
 * @property {function(string, string[]): void} onReorderItems
 */

const CATEGORY_SUGGESTIONS = Object.freeze([
  'Prestação de serviço PJ', 'Mensalidades e assinaturas', 'Gestão', 'Ferramentas', 'Conselhos de classe',
  'Viagens', 'Cursos e treinamentos', 'Eventos', 'Brindes',
]);

/** @type {?{type: 'item'|'category', id: string}} */
let dragging = null;

/**
 * Remove indicadores de drop.
 * @returns {void}
 */
const clearIndicators = () => {
  document.querySelectorAll('.drop-indicator, .cat-drop-indicator').forEach((el) => el.remove());
};

/**
 * Encontra o elemento antes do qual inserir, pela posição vertical do ponteiro.
 * @param {HTMLElement[]} elements Candidatos (em ordem).
 * @param {number} clientY Y do ponteiro.
 * @returns {?HTMLElement} Elemento de referência (null = fim).
 */
const findInsertBefore = (elements, clientY) => elements.find((el) => {
  const rect = el.getBoundingClientRect();
  return clientY < rect.top + rect.height / 2;
}) || null;

/**
 * Popover de cores para a categoria.
 * @param {HTMLElement} anchor Botão de cor.
 * @param {number} current Cor atual.
 * @param {function(number): void} onPick Callback.
 * @returns {void}
 */
const openSwatchPopover = (anchor, current, onPick) => {
  let unregister = () => {};
  const pop = h('div', { class: 'popover swatch-pop', role: 'dialog', 'aria-label': 'Cor da categoria' });
  const close = () => {
    unregister();
    pop.remove();
    document.removeEventListener('mousedown', outside, true); // eslint-disable-line no-use-before-define
  };
  function outside(event) { if (!pop.contains(event.target)) close(); }
  for (let slot = 1; slot <= 8; slot += 1) {
    const button = h('button', {
      type: 'button',
      'aria-pressed': String(slot === current),
      'aria-label': `Cor ${slot}`,
      onClick: () => { close(); if (slot !== current) onPick(slot); },
    });
    button.style.setProperty('--swatch', `var(--cat-${slot})`);
    pop.appendChild(button);
  }
  document.body.appendChild(pop);
  positionFloating(pop, anchor);
  unregister = pushLayer(close);
  window.setTimeout(() => document.addEventListener('mousedown', outside, true), 0);
  pop.querySelector('button[aria-pressed="true"]').focus();
};

/**
 * Input inline que confirma no blur/Enter e reverte no Esc.
 * @param {{value: string, className: string, placeholder?: string, label: string, max: number,
 *   required?: boolean, onCommit: function(string): void}} props Props.
 * @returns {HTMLInputElement} Input.
 */
const inlineInput = ({
  value, className, placeholder = '', label, max, required = false, onCommit,
}) => {
  const input = /** @type {HTMLInputElement} */ (h('input', {
    class: ['inline-input', className], value, placeholder, maxlength: max, 'aria-label': label,
  }));
  let committed = value;
  const commit = () => {
    const next = input.value.trim();
    if (required && !next) {
      input.value = committed;
      return;
    }
    if (next !== committed) {
      committed = next;
      onCommit(next);
    }
  };
  input.addEventListener('blur', commit);
  input.addEventListener('keydown', (event) => {
    if (event.key === 'Enter') {
      event.preventDefault();
      input.blur();
    } else if (event.key === 'Escape') {
      event.stopPropagation();
      input.value = committed;
      input.blur();
    }
  });
  return input;
};

/**
 * Linha de item.
 * @param {BudgetItem} item Item.
 * @param {Category} category Categoria.
 * @param {BuilderHandlers} handlers Handlers.
 * @param {function(string, number): void} moveByKeyboard Move item com teclado.
 * @returns {HTMLLIElement} Linha.
 */
const renderItemRow = (item, category, handlers, moveByKeyboard) => {
  const total = itemYearTotal(item);
  const hasJustification = item.justificativa.trim() !== '';
  const handle = h('button', {
    type: 'button',
    class: 'handle',
    draggable: 'true',
    title: 'Arraste para reordenar (ou Alt + ↑/↓)',
    'aria-label': `Mover ${item.nome}`,
  }, icon('grip'));

  const row = /** @type {HTMLLIElement} */ (h(
    'li',
    { class: 'item-row', dataset: { id: item.id } },
    handle,
    h(
      'div',
      { class: 'item-main' },
      h(
        'div',
        { class: 'item-title' },
        h('span', { class: 'name', text: item.nome }),
        TYPE_META[item.tipo].chip
          ? h('span', { class: ['chip-hc', `chip-${item.tipo}`], title: TYPE_META[item.tipo].formula, text: TYPE_META[item.tipo].chip })
          : h('span', { class: 'chip-fixed', text: 'FIXO' }),
      ),
      h(
        'div',
        { class: 'item-sub' },
        item.detalhe && h('span', { text: item.detalhe }),
        hasJustification
          ? h('span', { class: 'just-flag ok', title: item.justificativa }, icon('message'), 'Justificado')
          : h('span', { class: 'just-flag missing' }, icon('alert'), 'Sem justificativa'),
      ),
    ),
    h('div', { class: 'spark-cell' }, sparkBars(itemMonthValues(item), category.cor, { width: 96, height: 24 })),
    h('div', { class: 'item-total' }, formatMoney(total), h('small', { text: `${formatMoney(total / 12)}/mês` })),
    h('div', { class: 'status-cell' }, statusPill(item.status)),
    h(
      'div',
      { class: 'item-actions' },
      h('button', {
        type: 'button', class: 'icon-btn', title: 'Editar', 'aria-label': `Editar ${item.nome}`, onClick: () => handlers.onEditItem(item),
      }, icon('edit')),
      h('button', {
        type: 'button', class: 'icon-btn', title: 'Duplicar', 'aria-label': `Duplicar ${item.nome}`, onClick: () => handlers.onDuplicateItem(item),
      }, icon('copy')),
      h('button', {
        type: 'button', class: 'icon-btn', title: 'Excluir', 'aria-label': `Excluir ${item.nome}`, onClick: () => handlers.onDeleteItem(item),
      }, icon('trash')),
    ),
  ));

  row.addEventListener('click', (event) => {
    if (event.target.closest('button')) return;
    handlers.onEditItem(item);
  });
  handle.addEventListener('dragstart', (event) => {
    dragging = { type: 'item', id: item.id };
    event.dataTransfer.effectAllowed = 'move';
    event.dataTransfer.setData('text/plain', item.id);
    event.dataTransfer.setDragImage(row, 20, 20);
    window.requestAnimationFrame(() => row.classList.add('is-dragging'));
  });
  handle.addEventListener('dragend', () => {
    dragging = null;
    row.classList.remove('is-dragging');
    clearIndicators();
  });
  handle.addEventListener('keydown', (event) => {
    if (!event.altKey || (event.key !== 'ArrowUp' && event.key !== 'ArrowDown')) return;
    event.preventDefault();
    moveByKeyboard(item.id, event.key === 'ArrowUp' ? -1 : 1);
  });
  return row;
};

/**
 * Liga o drop de itens numa lista de categoria.
 * @param {HTMLUListElement} list Lista.
 * @param {string} categoryId Categoria.
 * @param {BuilderHandlers} handlers Handlers.
 * @returns {void}
 */
const bindItemDrop = (list, categoryId, handlers) => {
  const rows = () => /** @type {HTMLElement[]} */ (Array.from(list.querySelectorAll('.item-row:not(.is-dragging)')));
  list.addEventListener('dragover', (event) => {
    if (!dragging || dragging.type !== 'item') return;
    event.preventDefault();
    event.dataTransfer.dropEffect = 'move';
    clearIndicators();
    const before = findInsertBefore(rows(), event.clientY);
    const indicator = h('li', { class: 'drop-indicator', 'aria-hidden': 'true' });
    list.insertBefore(indicator, before || list.querySelector('.add-item-li'));
  });
  list.addEventListener('dragleave', (event) => {
    if (!list.contains(event.relatedTarget)) clearIndicators();
  });
  list.addEventListener('drop', (event) => {
    if (!dragging || dragging.type !== 'item') return;
    event.preventDefault();
    const indicator = list.querySelector('.drop-indicator');
    const ids = [];
    Array.from(list.children).forEach((child) => {
      if (child === indicator) ids.push(dragging.id);
      else if (child.classList.contains('item-row') && child.dataset.id !== dragging.id) ids.push(child.dataset.id);
    });
    if (!ids.includes(dragging.id)) ids.push(dragging.id);
    clearIndicators();
    dragging = null;
    handlers.onReorderItems(categoryId, ids);
  });
};

/**
 * Card de categoria.
 * @param {Category} category Categoria.
 * @param {BudgetSnapshot} snapshot Snapshot.
 * @param {number} grandTotal Total geral.
 * @param {BuilderHandlers} handlers Handlers.
 * @param {function(string, number): void} moveCategory Move categoria por teclado.
 * @returns {HTMLElement} Card.
 */
const renderCategoryCard = (category, snapshot, grandTotal, handlers, moveCategory) => {
  const items = itemsOfCategory(snapshot, category.id);
  const totals = sumItems(items);

  const moveItem = (itemId, delta) => {
    const ids = items.map((item) => item.id);
    const index = ids.indexOf(itemId);
    const target = index + delta;
    if (target < 0 || target >= ids.length) return;
    [ids[index], ids[target]] = [ids[target], ids[index]];
    handlers.onReorderItems(category.id, ids);
  };

  const list = /** @type {HTMLUListElement} */ (h(
    'ul',
    { class: 'item-list', dataset: { category: category.id } },
    items.map((item) => renderItemRow(item, category, handlers, moveItem)),
    h('li', { class: 'add-item-li' }, h('button', {
      type: 'button', class: 'add-item', onClick: () => handlers.onAddItem(category.id),
    }, icon('plus'), 'Adicionar item')),
  ));
  bindItemDrop(list, category.id, handlers);

  const colorButton = h('button', {
    type: 'button', class: 'color-dot', title: 'Mudar cor', 'aria-label': `Cor de ${category.nome}`,
  });
  colorButton.addEventListener('click', () => openSwatchPopover(colorButton, category.cor, (slot) => handlers.onRecolorCategory(category, slot)));

  const handle = h('button', {
    type: 'button', class: 'handle', draggable: 'true', title: 'Arraste para reordenar (ou Alt + ↑/↓)', 'aria-label': `Mover categoria ${category.nome}`,
  }, icon('grip'));

  const titleInput = inlineInput({
    value: category.nome,
    className: 'title',
    label: 'Nome da categoria',
    max: 120,
    required: true,
    onCommit: (nome) => handlers.onRenameCategory(category, { nome, descricao: category.descricao }),
  });
  const descInput = inlineInput({
    value: category.descricao,
    className: 'desc',
    placeholder: 'Adicionar descrição…',
    label: 'Descrição da categoria',
    max: 300,
    onCommit: (descricao) => handlers.onRenameCategory(category, { nome: category.nome, descricao }),
  });

  const card = h(
    'section',
    { class: 'card cat-card', dataset: { id: category.id }, 'aria-label': category.nome },
    h(
      'header',
      { class: 'cat-card-head' },
      handle,
      colorButton,
      h('div', { class: 'cat-card-titles' }, titleInput, descInput),
      h('div', { class: 'cat-card-meta' }, h('strong', { text: formatMoney(totals.year) }), h('span', { text: `${items.length} ${items.length === 1 ? 'item' : 'itens'} · ${formatPercent(grandTotal ? totals.year / grandTotal : 0)}` })),
      h('button', {
        type: 'button', class: 'icon-btn', title: 'Excluir categoria', 'aria-label': `Excluir categoria ${category.nome}`, onClick: () => handlers.onDeleteCategory(category),
      }, icon('trash')),
    ),
    list,
  );
  card.style.setProperty('--cat', `var(--cat-${category.cor})`);

  handle.addEventListener('dragstart', (event) => {
    dragging = { type: 'category', id: category.id };
    event.dataTransfer.effectAllowed = 'move';
    event.dataTransfer.setData('text/plain', category.id);
    event.dataTransfer.setDragImage(card, 24, 24);
    window.requestAnimationFrame(() => card.classList.add('is-dragging'));
  });
  handle.addEventListener('dragend', () => {
    dragging = null;
    card.classList.remove('is-dragging');
    clearIndicators();
  });
  handle.addEventListener('keydown', (event) => {
    if (!event.altKey || (event.key !== 'ArrowUp' && event.key !== 'ArrowDown')) return;
    event.preventDefault();
    moveCategory(category.id, event.key === 'ArrowUp' ? -1 : 1);
  });
  return card;
};

/**
 * Liga o drop de categorias no contêiner.
 * @param {HTMLElement} container Contêiner.
 * @param {BuilderHandlers} handlers Handlers.
 * @returns {void}
 */
const bindCategoryDrop = (container, handlers) => {
  if (container.dataset.dropBound) return;
  container.dataset.dropBound = '1';
  const cards = () => /** @type {HTMLElement[]} */ (Array.from(container.querySelectorAll('.cat-card:not(.is-dragging)')));
  container.addEventListener('dragover', (event) => {
    if (!dragging || dragging.type !== 'category') return;
    event.preventDefault();
    clearIndicators();
    const before = findInsertBefore(cards(), event.clientY);
    container.insertBefore(h('div', { class: 'cat-drop-indicator', 'aria-hidden': 'true' }), before);
  });
  container.addEventListener('drop', (event) => {
    if (!dragging || dragging.type !== 'category') return;
    event.preventDefault();
    const indicator = container.querySelector('.cat-drop-indicator');
    const ids = [];
    Array.from(container.children).forEach((child) => {
      if (child === indicator) ids.push(dragging.id);
      else if (child.classList.contains('cat-card') && child.dataset.id !== dragging.id) ids.push(child.dataset.id);
    });
    if (!ids.includes(dragging.id)) ids.push(dragging.id);
    clearIndicators();
    dragging = null;
    handlers.onReorderCategories(ids);
  });
};

/**
 * Faixa de resumo com sugestões de categorias.
 * @param {HTMLElement} el Contêiner.
 * @param {BudgetSnapshot} snapshot Snapshot.
 * @param {BuilderHandlers} handlers Handlers.
 * @returns {void}
 */
const renderSummary = (el, snapshot, handlers) => {
  const summary = summarize(snapshot.itens);
  const existing = new Set(snapshot.categorias.map((category) => category.nome.toLowerCase()));
  const suggestions = CATEGORY_SUGGESTIONS.filter((name) => !existing.has(name.toLowerCase())).slice(0, 5);
  const missing = snapshot.itens.filter((item) => !item.justificativa.trim()).length;
  clear(el).append(
    h('div', { class: 'summary-stat' }, h('span', { class: 'eyebrow', text: `Total ${snapshot.config.ano}` }), h('strong', { text: formatMoney(summary.requested.year) })),
    h('div', { class: 'summary-divider' }),
    h('div', { class: 'summary-stat' }, h('span', { class: 'eyebrow', text: 'Categorias' }), h('strong', { text: String(snapshot.categorias.length) })),
    h('div', { class: 'summary-stat' }, h('span', { class: 'eyebrow', text: 'Itens' }), h('strong', { text: String(summary.counts.total) })),
    h(
      'div',
      { class: ['summary-stat', missing > 0 && 'is-warn'], title: missing > 0 && 'Justificativas ajudam na aprovação. Este aviso aparece só aqui no admin.' },
      h('span', { class: 'eyebrow', text: 'Sem justificativa' }),
      h('strong', { text: String(missing) }),
      missing > 0 && h('small', { text: 'ajudam na aprovação' }),
    ),
    suggestions.length > 0 && h(
      'div',
      { class: 'summary-chips' },
      h('span', { class: 'eyebrow', text: 'Adicionar rápido' }),
      suggestions.map((name) => h('button', {
        type: 'button', class: 'suggest-chip', onClick: () => handlers.onCreateCategory(name),
      }, icon('plus'), name)),
    ),
  );
};

/**
 * Renderiza o construtor inteiro.
 * @param {HTMLElement} container Contêiner das categorias.
 * @param {HTMLElement} summaryEl Contêiner do resumo.
 * @param {BudgetSnapshot} snapshot Snapshot.
 * @param {BuilderHandlers} handlers Handlers.
 * @returns {void}
 */
const renderBuilder = (container, summaryEl, snapshot, handlers) => {
  renderSummary(summaryEl, snapshot, handlers);
  clear(container);
  const categories = sortedCategories(snapshot);
  const grandTotal = summarize(snapshot.itens).requested.year;

  if (categories.length === 0) {
    container.appendChild(h(
      'div',
      { class: 'card builder-empty' },
      h('h2', { text: 'Comece criando uma categoria' }),
      h('p', { text: 'Ex.: Prestação de serviço PJ, Mensalidades, Gestão. Depois adicione os itens de cada uma.' }),
    ));
    return;
  }

  const moveCategory = (id, delta) => {
    const ids = categories.map((category) => category.id);
    const index = ids.indexOf(id);
    const target = index + delta;
    if (target < 0 || target >= ids.length) return;
    [ids[index], ids[target]] = [ids[target], ids[index]];
    handlers.onReorderCategories(ids);
  };

  categories.forEach((category) => {
    container.appendChild(renderCategoryCard(category, snapshot, grandTotal, handlers, moveCategory));
  });
  bindCategoryDrop(container, handlers);
};

export default renderBuilder;
