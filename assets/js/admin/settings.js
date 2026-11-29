/**
 * @fileoverview Modal de configurações do orçamento e drawer de histórico (auditoria).
 */

import { h, clear, icon } from '../core/dom.js';
import { openModal, pushLayer } from '../core/ui.js';
import { formatDateTime } from '../core/format.js';

/** @typedef {import('../core/types.js').BudgetConfig} BudgetConfig */
/** @typedef {import('../core/types.js').HistoryEntry} HistoryEntry */

/**
 * @typedef {Object} ConfigInput
 * @property {string} titulo
 * @property {string} subtitulo
 * @property {number} ano
 * @property {boolean} permitirEdicaoPublica
 */

/**
 * Abre o modal de configurações.
 * @param {BudgetConfig} config Config atual.
 * @param {function(ConfigInput): Promise<boolean>} onSave Retorna true se salvou.
 * @returns {void}
 */
const openSettings = (config, onSave) => {
  const title = /** @type {HTMLInputElement} */ (h('input', {
    class: 'input', id: 'cfgTitle', maxlength: 120, value: config.titulo, required: true,
  }));
  const subtitle = /** @type {HTMLInputElement} */ (h('input', {
    class: 'input', id: 'cfgSubtitle', maxlength: 120, value: config.subtitulo,
  }));
  const year = /** @type {HTMLInputElement} */ (h('input', {
    class: 'input', id: 'cfgYear', type: 'number', min: 2000, max: 2100, value: String(config.ano),
  }));
  const allowEdit = /** @type {HTMLInputElement} */ (h('input', { type: 'checkbox', checked: config.permitirEdicaoPublica }));
  const error = h('div', { class: 'field-hint', role: 'alert' });

  openModal({
    title: 'Configurações do orçamento',
    width: 480,
    body: h(
      'div',
      {},
      h('label', { class: 'field', for: 'cfgTitle' }, h('span', { class: 'field-label', text: 'Título' }), title),
      h('label', { class: 'field', for: 'cfgSubtitle' }, h('span', { class: 'field-label', text: 'Subtítulo' }), subtitle),
      h('label', { class: 'field', for: 'cfgYear' }, h('span', { class: 'field-label', text: 'Ano do exercício' }), year),
      h(
        'div',
        { class: 'field' },
        h('label', { class: 'switch' }, allowEdit, h('span', { class: 'switch-track' }), h('span', { class: 'field-label', text: 'Permitir editar valores na página principal' })),
        h('span', { class: 'field-hint', text: 'Desligado: a página principal fica só para visualizar e aprovar/recusar. A validação também é feita no servidor.' }),
      ),
      error,
    ),
    actions: [
      { label: 'Cancelar', variant: 'btn-ghost' },
      {
        label: 'Salvar',
        variant: 'btn-primary',
        submit: true,
        onClick: async () => {
          const ano = Number(year.value);
          if (!title.value.trim()) {
            error.textContent = 'Informe um título.';
            return false;
          }
          if (!Number.isInteger(ano) || ano < 2000 || ano > 2100) {
            error.textContent = 'Ano inválido.';
            return false;
          }
          return onSave({
            titulo: title.value.trim(), subtitulo: subtitle.value.trim(), ano, permitirEdicaoPublica: allowEdit.checked,
          });
        },
      },
    ],
  });
};

/**
 * Classe visual do ponto conforme a ação.
 * @param {string} action Ação.
 * @returns {string} Classe.
 */
const dotTone = (action) => {
  if (action.endsWith('aprovado')) return 'good';
  if (action.endsWith('recusado') || action.endsWith('excluido') || action.endsWith('excluida')) return 'bad';
  return '';
};

/**
 * Abre o drawer de histórico e carrega as entradas.
 * @param {function(): Promise<HistoryEntry[]>} load Carregador.
 * @returns {void}
 */
const openHistory = (load) => {
  const list = h('ul', { class: 'history-list' }, h('li', { class: 'muted', text: 'Carregando…' }));
  const overlay = h('div', { class: 'drawer-overlay' });
  let unregister = () => {};
  const close = () => {
    unregister();
    overlay.remove();
    drawer.remove(); // eslint-disable-line no-use-before-define
  };
  const drawer = h(
    'aside',
    {
      class: 'drawer', role: 'dialog', 'aria-modal': 'true', 'aria-labelledby': 'historyTitle',
    },
    h(
      'div',
      { class: 'drawer-head' },
      h('h2', { class: 'drawer-title', id: 'historyTitle', text: 'Histórico de alterações' }),
      h('button', {
        type: 'button', class: 'icon-btn', 'aria-label': 'Fechar', onClick: close,
      }, icon('x')),
    ),
    h('div', { class: 'drawer-body' }, list),
  );
  overlay.addEventListener('mousedown', close);
  document.body.append(overlay, drawer);
  unregister = pushLayer(close);

  load().then((entries) => {
    clear(list);
    if (entries.length === 0) {
      list.appendChild(h('li', { class: 'muted', text: 'Nenhuma alteração registrada ainda.' }));
      return;
    }
    entries.forEach((entry) => {
      list.appendChild(h(
        'li',
        { class: 'history-entry' },
        h('span', { class: ['history-dot', dotTone(entry.acao)] }),
        h(
          'div',
          {},
          h('div', { class: 'history-text', text: entry.descricao }),
          h('div', { class: 'history-meta', text: `${entry.autor || 'Anônimo'} · ${formatDateTime(entry.data)}` }),
        ),
      ));
    });
  }).catch((error) => {
    clear(list).appendChild(h('li', { class: 'muted', text: error.message || 'Não foi possível carregar o histórico.' }));
  });
};

export { openSettings, openHistory };
