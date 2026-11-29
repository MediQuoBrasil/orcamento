/**
 * @fileoverview Diálogos de decisão: recusa com justificativa opcional e identificação do avaliador.
 */

import { h } from '../core/dom.js';
import { openModal } from '../core/ui.js';
import { formatMoney } from '../core/format.js';
import { itemYearTotal } from '../core/model.js';

/** @typedef {import('../core/types.js').BudgetItem} BudgetItem */

const REASON_MAX = 1000;
const AUTHOR_MAX = 80;

/**
 * Pergunta o motivo (opcional) da recusa.
 * @param {BudgetItem} item Item.
 * @returns {Promise<?string>} Motivo ('' se vazio) ou null se cancelado.
 */
const askRejectReason = (item) => new Promise((resolve) => {
  const textarea = /** @type {HTMLTextAreaElement} */ (h('textarea', {
    class: 'textarea', id: 'rejectReason', maxlength: REASON_MAX, placeholder: 'Ex.: Reavaliar no 2º semestre conforme crescimento da receita.',
  }));
  openModal({
    title: `Recusar "${item.nome}"?`,
    text: `${formatMoney(itemYearTotal(item))} no ano deixarão de compor o total aprovado.`,
    body: h(
      'label',
      { class: 'field', for: 'rejectReason' },
      h('span', { class: 'field-label', text: 'Justificativa da recusa (opcional)' }),
      textarea,
      h('span', { class: 'field-hint', text: 'Fica visível para todos e registrada no histórico.' }),
    ),
    onDismiss: () => resolve(null),
    actions: [
      { label: 'Cancelar', variant: 'btn-ghost', onClick: () => resolve(null) },
      {
        label: 'Recusar item', variant: 'btn-danger', onClick: () => resolve(textarea.value.trim().slice(0, REASON_MAX)),
      },
    ],
  });
});

/**
 * Pergunta o nome de quem está avaliando (opcional, apenas para auditoria).
 * @param {string} current Nome atual.
 * @returns {Promise<?string>} Novo nome ou null se cancelado.
 */
const askIdentity = (current) => new Promise((resolve) => {
  const input = /** @type {HTMLInputElement} */ (h('input', {
    class: 'input', id: 'identityName', maxlength: AUTHOR_MAX, autocomplete: 'name', value: current, placeholder: 'Seu nome',
  }));
  openModal({
    title: 'Quem está avaliando?',
    text: 'Seu nome acompanha aprovações, recusas e edições no histórico. Fica salvo apenas neste navegador.',
    body: h('label', { class: 'field', for: 'identityName' }, h('span', { class: 'field-label', text: 'Nome' }), input),
    onDismiss: () => resolve(null),
    actions: [
      { label: 'Cancelar', variant: 'btn-ghost', onClick: () => resolve(null) },
      {
        label: 'Salvar', variant: 'btn-primary', submit: true, onClick: () => resolve(input.value.trim().slice(0, AUTHOR_MAX)),
      },
    ],
  });
});

export { askRejectReason, askIdentity };
