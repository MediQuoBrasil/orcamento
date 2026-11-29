/**
 * @fileoverview Drawer de criação/edição de item: dados, tipo (fixo × headcount), 12 meses,
 * ferramentas de preenchimento rápido, prévia anual e justificativa.
 */

import { h, clear, icon } from '../core/dom.js';
import {
  MONTHS_SHORT, MONTHS_LONG, formatMoney, formatQuantity, parseDecimal, toInputValue, roundMoney,
} from '../core/format.js';
import {
  convertMonths, emptyMonths, itemMonthValues, itemYearTotal, sortedCategories, newId, STATUS,
} from '../core/model.js';
import { sparkBars } from '../core/charts.js';
import { pushLayer, confirmDialog, showToast } from '../core/ui.js';

/** @typedef {import('../core/types.js').BudgetItem} BudgetItem */
/** @typedef {import('../core/types.js').BudgetSnapshot} BudgetSnapshot */

const LIMITS = Object.freeze({ NAME: 120, DETAIL: 160, JUSTIFICATION: 2000 });

/**
 * @typedef {Object} DrawerOptions
 * @property {BudgetSnapshot} snapshot
 * @property {?BudgetItem} item Item existente (null = novo).
 * @property {string} categoryId Categoria padrão para item novo.
 * @property {function(BudgetItem): Promise<boolean>} onSave Retorna true se salvou.
 * @property {function(BudgetItem): Promise<boolean>} [onDelete]
 * @property {function(BudgetItem): void} [onDuplicate]
 * @property {BudgetItem} [prefill] Rascunho inicial para item novo (ex.: duplicação).
 */

/**
 * Cria um rascunho de item novo.
 * @param {string} categoryId Categoria.
 * @returns {BudgetItem} Rascunho.
 */
const blankItem = (categoryId) => ({
  id: newId(),
  categoriaId: categoryId,
  nome: '',
  detalhe: '',
  tipo: 'fixo',
  ordem: 0,
  justificativa: '',
  status: STATUS.PENDING,
  motivoRecusa: '',
  decididoPor: '',
  decididoEm: '',
  criadoEm: '',
  atualizadoEm: '',
  meses: emptyMonths('fixo'),
});

/**
 * Select de meses.
 * @param {number} selected Índice selecionado.
 * @param {string} label Rótulo acessível.
 * @returns {HTMLSelectElement} Select.
 */
const monthSelect = (selected, label) => /** @type {HTMLSelectElement} */ (h(
  'select',
  { class: 'select', 'aria-label': label },
  MONTHS_LONG.map((name, index) => h('option', { value: String(index), text: name, selected: index === selected })),
));

/**
 * Abre o drawer do item.
 * @param {DrawerOptions} options Opções.
 * @returns {void}
 */
const openItemDrawer = ({
  snapshot, item, categoryId, onSave, onDelete, onDuplicate, prefill,
}) => {
  const isNew = !item;
  /** @type {BudgetItem} */
  const draft = item ? structuredClone(item) : (prefill || blankItem(categoryId));
  const initialJson = JSON.stringify(draft);
  const invalid = new Set();
  const categories = sortedCategories(snapshot);
  const colorOf = () => (categories.find((category) => category.id === draft.categoriaId) || { cor: 1 }).cor;

  // ─── Campos básicos ─────────────────────────────────────
  const nameInput = /** @type {HTMLInputElement} */ (h('input', {
    class: 'input', id: 'itemName', maxlength: LIMITS.NAME, value: draft.nome, placeholder: 'Ex.: Psicologia, Google Workspace…', required: true,
  }));
  const detailInput = /** @type {HTMLInputElement} */ (h('input', {
    class: 'input', id: 'itemDetail', maxlength: LIMITS.DETAIL, value: draft.detalhe, placeholder: 'Ex.: Licença por usuário',
  }));
  const categorySelect = /** @type {HTMLSelectElement} */ (h(
    'select',
    { class: 'select', id: 'itemCategory' },
    categories.map((category) => h('option', { value: category.id, text: category.nome, selected: category.id === draft.categoriaId })),
  ));
  const justificationInput = /** @type {HTMLTextAreaElement} */ (h('textarea', {
    class: 'textarea', id: 'itemJustification', maxlength: LIMITS.JUSTIFICATION, value: draft.justificativa, placeholder: 'Por que este custo é necessário? Quem aprova verá este texto.', rows: 4,
  }));
  const justificationCount = h('span', { class: 'field-hint' });
  const updateCount = () => { justificationCount.textContent = `${justificationInput.value.length}/${LIMITS.JUSTIFICATION} · opcional`; };
  updateCount();

  nameInput.addEventListener('input', () => { draft.nome = nameInput.value; nameInput.classList.remove('is-invalid'); });
  detailInput.addEventListener('input', () => { draft.detalhe = detailInput.value; });
  categorySelect.addEventListener('change', () => { draft.categoriaId = categorySelect.value; renderPreview(); }); // eslint-disable-line no-use-before-define
  justificationInput.addEventListener('input', () => { draft.justificativa = justificationInput.value; updateCount(); });

  // ─── Regiões dinâmicas ──────────────────────────────────
  const preview = h('div', { class: 'preview-card' });
  const typeGroup = h('div', { class: 'segmented', role: 'group', 'aria-label': 'Tipo de custo' });
  const tools = h('div', { class: 'tools' });
  const grid = h('div', { class: 'month-grid' });

  /**
   * Prévia do total anual.
   * @returns {void}
   */
  function renderPreview() {
    const total = itemYearTotal(draft);
    const values = itemMonthValues(draft);
    const activeMonths = values.filter((value) => value > 0).length;
    clear(preview).append(
      h(
        'div',
        {},
        h('div', { class: 'eyebrow', text: `Total no ano ${snapshot.config.ano}` }),
        h('div', { class: 'preview-total', text: formatMoney(total) }),
        h('div', { class: 'preview-sub', text: `${activeMonths} ${activeMonths === 1 ? 'mês' : 'meses'} com custo · média ${formatMoney(total / 12)}/mês` }),
      ),
      sparkBars(values, colorOf(), { width: 150, height: 44 }),
    );
  }

  /**
   * Linha de resultado de um mês headcount.
   * @param {number} index Mês.
   * @returns {string} Texto.
   */
  const monthResultText = (index) => `= ${formatMoney(itemMonthValues(draft)[index])}`;

  /**
   * Input numérico vinculado a um campo do mês.
   * @param {number} index Mês.
   * @param {'valor'|'hc'|'unitario'} field Campo.
   * @param {HTMLElement} [resultEl] Elemento de resultado a atualizar.
   * @returns {HTMLInputElement} Input.
   */
  const boundInput = (index, field, resultEl) => {
    const key = `${index}:${field}`;
    const input = /** @type {HTMLInputElement} */ (h('input', {
      class: ['input', field !== 'hc' && 'input-money'],
      inputmode: 'decimal',
      autocomplete: 'off',
      value: field === 'hc' ? formatQuantity(draft.meses[index].hc) : toInputValue(draft.meses[index][field]),
      'aria-label': `${field === 'hc' ? 'Headcount' : field === 'unitario' ? 'Valor unitário' : 'Valor'} de ${MONTHS_LONG[index]}`,
    }));
    input.addEventListener('input', () => {
      const parsed = input.value.trim() === '' ? 0 : parseDecimal(input.value);
      if (parsed === null) {
        invalid.add(key);
        input.classList.add('is-invalid');
        return;
      }
      invalid.delete(key);
      input.classList.remove('is-invalid');
      draft.meses[index][field] = roundMoney(parsed);
      if (draft.tipo === 'headcount') draft.meses[index].valor = roundMoney((draft.meses[index].hc || 0) * (draft.meses[index].unitario || 0));
      if (resultEl) resultEl.textContent = monthResultText(index);
      renderPreview();
    });
    input.addEventListener('blur', () => {
      if (!invalid.has(key)) input.value = field === 'hc' ? formatQuantity(draft.meses[index].hc) : toInputValue(draft.meses[index][field]);
    });
    return input;
  };

  /**
   * Grade dos 12 meses.
   * @returns {void}
   */
  function renderGrid() {
    invalid.clear();
    clear(grid);
    MONTHS_SHORT.forEach((label, index) => {
      if (draft.tipo === 'headcount') {
        const result = h('div', { class: 'month-result', text: monthResultText(index) });
        grid.appendChild(h(
          'div',
          { class: 'month-card' },
          h('div', { class: 'month-label' }, h('span', { text: label })),
          h('div', { class: 'month-hc' }, boundInput(index, 'hc', result), h('span', { text: '×' }), boundInput(index, 'unitario', result)),
          result,
        ));
      } else {
        grid.appendChild(h(
          'div',
          { class: 'month-card' },
          h('div', { class: 'month-label' }, h('span', { text: label })),
          boundInput(index, 'valor'),
        ));
      }
    });
  }

  /**
   * Aplica uma transformação a todos/alguns meses e re-renderiza.
   * @param {function(import('../core/types.js').MonthEntry, number): import('../core/types.js').MonthEntry} fn Transformação.
   * @returns {void}
   */
  const applyToMonths = (fn) => {
    draft.meses = draft.meses.map((month, index) => {
      const next = fn({ ...month }, index);
      if (draft.tipo === 'headcount') next.valor = roundMoney((next.hc || 0) * (next.unitario || 0));
      return next;
    });
    renderGrid();
    renderPreview();
  };

  /**
   * Ferramentas de preenchimento rápido.
   * @returns {void}
   */
  function renderTools() {
    clear(tools);
    const isHc = draft.tipo === 'headcount';
    const first = draft.meses[0];
    const valueInput = /** @type {HTMLInputElement} */ (h('input', {
      class: 'input input-money', inputmode: 'decimal', 'aria-label': isHc ? 'Valor unitário base' : 'Valor base', placeholder: '0,00', value: toInputValue(isHc ? first.unitario : first.valor),
    }));
    const hcInput = /** @type {HTMLInputElement} */ (h('input', {
      class: 'input narrow', inputmode: 'decimal', 'aria-label': 'Headcount base', value: formatQuantity(first.hc || 0),
    }));
    const onlyMonth = monthSelect(0, 'Mês do lançamento único');
    const pctInput = /** @type {HTMLInputElement} */ (h('input', {
      class: 'input narrow', inputmode: 'decimal', 'aria-label': 'Percentual de reajuste', placeholder: '5',
    }));
    const fromMonth = monthSelect(6, 'Reajuste a partir do mês');

    const readBase = () => {
      const value = parseDecimal(valueInput.value);
      const hc = isHc ? parseDecimal(hcInput.value) : 0;
      if (value === null || hc === null) {
        showToast('Informe valores numéricos válidos.', 'error');
        return null;
      }
      return { value: roundMoney(value), hc: roundMoney(hc) };
    };
    const setMonth = (month, base) => (isHc
      ? { ...month, hc: base.hc, unitario: base.value }
      : { ...month, valor: base.value });
    const zeroMonth = (month) => (isHc ? { ...month, hc: 0, unitario: month.unitario } : { ...month, valor: 0 });

    tools.append(
      h('div', { class: 'tools-title' }, icon('sparkle'), 'Preenchimento rápido'),
      h(
        'div',
        { class: 'tools-row' },
        isHc && hcInput,
        isHc && h('span', { text: '×' }),
        valueInput,
        h('button', {
          type: 'button',
          class: 'btn btn-secondary btn-sm',
          text: 'Aplicar a todos os meses',
          onClick: () => { const base = readBase(); if (base) applyToMonths((month) => setMonth(month, base)); },
        }),
        h('span', { text: 'ou só em' }),
        onlyMonth,
        h('button', {
          type: 'button',
          class: 'btn btn-secondary btn-sm',
          text: 'Lançamento único',
          title: 'Coloca o valor apenas no mês escolhido e zera os demais (ex.: anuidades)',
          onClick: () => {
            const base = readBase();
            const target = Number(onlyMonth.value);
            if (base) applyToMonths((month, index) => (index === target ? setMonth(month, base) : zeroMonth(month)));
          },
        }),
      ),
      h(
        'div',
        { class: 'tools-row' },
        h('span', { text: isHc ? 'Reajustar valor unitário em' : 'Reajustar em' }),
        pctInput,
        h('span', { text: '% a partir de' }),
        fromMonth,
        h('button', {
          type: 'button',
          class: 'btn btn-secondary btn-sm',
          text: 'Aplicar reajuste',
          onClick: () => {
            const pct = parseDecimal(pctInput.value.replace('%', ''));
            if (pct === null) {
              showToast('Informe o percentual (ex.: 5 ou 4,5).', 'error');
              return;
            }
            const factor = 1 + pct / 100;
            const start = Number(fromMonth.value);
            applyToMonths((month, index) => {
              if (index < start) return month;
              return isHc
                ? { ...month, unitario: roundMoney((month.unitario || 0) * factor) }
                : { ...month, valor: roundMoney((month.valor || 0) * factor) };
            });
            showToast(`Reajuste de ${pctInput.value}% aplicado a partir de ${MONTHS_LONG[start]}.`, 'success');
          },
        }),
        h('div', { class: 'grow' }),
        h('button', {
          type: 'button',
          class: 'btn btn-ghost btn-sm',
          text: `Copiar ${MONTHS_LONG[0]} → todos`,
          onClick: () => { const base = { ...draft.meses[0] }; applyToMonths(() => ({ ...base })); },
        }),
        h('button', {
          type: 'button',
          class: 'btn btn-ghost btn-sm',
          text: 'Zerar',
          onClick: () => applyToMonths(zeroMonth),
        }),
      ),
    );
  }

  /**
   * Segmentado de tipo.
   * @returns {void}
   */
  function renderTypeGroup() {
    clear(typeGroup);
    [{ id: 'fixo', label: 'Valor fixo' }, { id: 'headcount', label: 'Headcount × valor' }].forEach((type) => {
      typeGroup.appendChild(h('button', {
        type: 'button',
        'aria-pressed': String(draft.tipo === type.id),
        text: type.label,
        onClick: () => {
          if (draft.tipo === type.id) return;
          draft.meses = convertMonths(draft.meses, draft.tipo, /** @type {'fixo'|'headcount'} */ (type.id));
          draft.tipo = /** @type {'fixo'|'headcount'} */ (type.id);
          renderTypeGroup();
          renderTools();
          renderGrid();
          renderPreview();
        },
      }));
    });
  }

  // ─── Estrutura do drawer ────────────────────────────────
  let unregister = () => {};
  const overlay = h('div', { class: 'drawer-overlay' });
  const saveButton = /** @type {HTMLButtonElement} */ (h('button', { type: 'submit', class: 'btn btn-primary', text: isNew ? 'Criar item' : 'Salvar alterações' }));

  const destroy = () => {
    unregister();
    overlay.remove();
    drawer.remove(); // eslint-disable-line no-use-before-define
  };

  const requestClose = async () => {
    if (JSON.stringify(draft) !== initialJson) {
      const discard = await confirmDialog({
        title: 'Descartar alterações?', text: 'As mudanças neste item ainda não foram salvas.', confirmLabel: 'Descartar', danger: true,
      });
      if (!discard) return;
    }
    destroy();
  };

  const handleSave = async () => {
    draft.nome = nameInput.value.trim();
    draft.detalhe = detailInput.value.trim();
    draft.justificativa = justificationInput.value.trim();
    if (!draft.nome) {
      nameInput.classList.add('is-invalid');
      nameInput.focus();
      showToast('Dê um nome ao item.', 'error');
      return;
    }
    if (invalid.size > 0) {
      showToast('Corrija os valores destacados em vermelho.', 'error');
      return;
    }
    saveButton.disabled = true;
    saveButton.textContent = 'Salvando…';
    const ok = await onSave(draft);
    saveButton.disabled = false;
    saveButton.textContent = isNew ? 'Criar item' : 'Salvar alterações';
    if (ok) destroy();
  };

  const decided = !isNew && draft.status !== STATUS.PENDING;

  const drawer = h(
    'form',
    {
      class: 'drawer',
      role: 'dialog',
      'aria-modal': 'true',
      'aria-labelledby': 'drawerTitle',
      novalidate: true,
      onSubmit: (event) => { event.preventDefault(); handleSave(); },
    },
    h(
      'div',
      { class: 'drawer-head' },
      h('h2', { class: 'drawer-title', id: 'drawerTitle', text: isNew ? 'Novo item' : `Editar · ${draft.nome}` }),
      h('button', {
        type: 'button', class: 'icon-btn', 'aria-label': 'Fechar', onClick: requestClose,
      }, icon('x')),
    ),
    h(
      'div',
      { class: 'drawer-body' },
      decided && h('div', { class: 'status-note' }, icon('alert'), h('span', { text: `Este item está ${draft.status === STATUS.APPROVED ? 'aprovado' : 'recusado'}. Alterar valores ou o tipo reabre a decisão (volta para "Em análise").` })),
      preview,
      h(
        'div',
        { class: 'form-row' },
        h('label', { class: 'field', for: 'itemName' }, h('span', { class: 'field-label', text: 'Nome do item *' }), nameInput),
        h('label', { class: 'field', for: 'itemCategory' }, h('span', { class: 'field-label', text: 'Categoria' }), categorySelect),
      ),
      h('label', { class: 'field', for: 'itemDetail' }, h('span', { class: 'field-label', text: 'Detalhe' }), detailInput, h('span', { class: 'field-hint', text: 'Subtítulo exibido abaixo do nome (cargo, tipo de contrato, observação).' })),
      h(
        'div',
        { class: 'field' },
        h('span', { class: 'field-label', text: 'Como o custo é calculado' }),
        typeGroup,
        h('span', { class: 'field-hint', text: 'Headcount × valor: informe quantas pessoas/licenças e o valor unitário em cada mês (ex.: Workspace 50,39 × usuários).' }),
      ),
      tools,
      grid,
      h('label', { class: 'field', for: 'itemJustification' }, h('span', { class: 'field-label', text: 'Justificativa' }), justificationInput, justificationCount),
    ),
    h(
      'div',
      { class: 'drawer-foot' },
      !isNew && onDelete && h('button', {
        type: 'button',
        class: 'btn btn-danger-soft btn-sm',
        onClick: async () => {
          const deleted = await onDelete(draft);
          if (deleted) destroy();
        },
      }, icon('trash'), 'Excluir'),
      !isNew && onDuplicate && h('button', {
        type: 'button',
        class: 'btn btn-ghost btn-sm',
        onClick: () => { destroy(); onDuplicate(draft); },
      }, icon('copy'), 'Duplicar'),
      h('div', { class: 'grow' }),
      h('button', {
        type: 'button', class: 'btn btn-ghost', text: 'Cancelar', onClick: requestClose,
      }),
      saveButton,
    ),
  );

  overlay.addEventListener('mousedown', requestClose);
  document.body.append(overlay, drawer);
  unregister = pushLayer(requestClose);

  renderTypeGroup();
  renderTools();
  renderGrid();
  renderPreview();
  nameInput.focus();
};

/**
 * Abre o drawer como cópia (novo item pré-preenchido) de um item existente.
 * @param {Omit<DrawerOptions, 'item'|'prefill'> & {source: BudgetItem}} options Opções.
 * @returns {void}
 */
const openDuplicateDrawer = ({ source, ...options }) => openItemDrawer({
  ...options,
  item: null,
  categoryId: source.categoriaId,
  prefill: {
    ...structuredClone(source),
    id: newId(),
    nome: `${source.nome} (cópia)`,
    status: STATUS.PENDING,
    motivoRecusa: '',
    decididoPor: '',
    decididoEm: '',
  },
});

export { openItemDrawer, openDuplicateDrawer };
