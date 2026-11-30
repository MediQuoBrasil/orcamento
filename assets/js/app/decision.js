/**
 * @fileoverview Confirmação de decisões: aprovar, recusar ou voltar para análise.
 * Aprovar e recusar aceitam uma justificativa opcional, gravada na planilha (motivoDecisao) e no histórico.
 */

import { h } from '../core/dom.js';
import { openModal } from '../core/ui.js';
import { formatMoney, formatDateTime } from '../core/format.js';
import { itemYearTotal, STATUS } from '../core/model.js';

/** @typedef {import('../core/types.js').BudgetItem} BudgetItem */
/** @typedef {import('../core/types.js').DecisionStatus} DecisionStatus */

const REASON_MAX = 1000;

/**
 * @typedef {Object} DecisionRequest
 * @property {BudgetItem[]} items Itens afetados (um ou vários).
 * @property {DecisionStatus} status Novo status.
 * @property {string} reviewer Nome de quem decide (exibido na dica).
 * @property {string} [scope] Nome do grupo (ex.: categoria) quando há vários itens.
 */

/**
 * @typedef {Object} DecisionCopy
 * @property {string} title
 * @property {string} text
 * @property {string} confirmLabel
 * @property {string} variant Classe do botão de confirmação.
 * @property {?string} noteLabel Rótulo da justificativa (null = sem campo).
 * @property {string} placeholder
 */

/**
 * Textos do modal conforme a decisão.
 * @param {DecisionRequest} request Pedido.
 * @returns {DecisionCopy} Textos.
 */
const decisionCopy = ({ items, status, scope }) => {
  const many = items.length > 1;
  const total = formatMoney(items.reduce((sum, item) => sum + itemYearTotal(item), 0));
  const subject = many ? `${items.length} itens${scope ? ` de "${scope}"` : ''}` : `"${items[0].nome}"`;
  if (status === STATUS.APPROVED) {
    return {
      title: `Aprovar ${subject}?`,
      text: `${total} no ano passarão a compor o total aprovado.`,
      confirmLabel: many ? 'Aprovar todos' : 'Aprovar',
      variant: 'btn-success',
      noteLabel: 'Justificativa da aprovação (opcional)',
      placeholder: 'Ex.: Alinhado ao crescimento previsto de atendimentos.',
    };
  }
  if (status === STATUS.REJECTED) {
    return {
      title: `Recusar ${subject}?`,
      text: `${total} no ano deixarão de compor o total aprovado.`,
      confirmLabel: many ? 'Recusar todos' : 'Recusar',
      variant: 'btn-danger',
      noteLabel: 'Justificativa da recusa (opcional)',
      placeholder: 'Ex.: Reavaliar no 2º semestre conforme crescimento da receita.',
    };
  }
  const [first] = items;
  const current = first.status === STATUS.APPROVED ? 'Aprovado' : 'Recusado';
  const who = first.decididoPor ? ` por ${first.decididoPor}` : '';
  const when = first.decididoEm ? ` em ${formatDateTime(first.decididoEm)}` : '';
  return {
    title: `Voltar ${subject} para análise?`,
    text: many
      ? 'As decisões atuais serão desfeitas e as justificativas registradas, removidas do item.'
      : `A decisão atual (${current}${who}${when}) será desfeita e a justificativa registrada, removida do item.`,
    confirmLabel: 'Voltar para análise',
    variant: 'btn-primary',
    noteLabel: null,
    placeholder: '',
  };
};

/**
 * Pede confirmação da decisão (e a justificativa opcional).
 * @param {DecisionRequest} request Pedido.
 * @returns {Promise<?string>} Justificativa ('' quando vazia ou sem campo) ou null se cancelado.
 */
const confirmDecision = (request) => new Promise((resolve) => {
  const copy = decisionCopy(request);
  const fieldId = `decisionNote-${Math.random().toString(36).slice(2, 8)}`;
  const textarea = copy.noteLabel && /** @type {HTMLTextAreaElement} */ (h('textarea', {
    class: 'textarea', id: fieldId, maxlength: REASON_MAX, placeholder: copy.placeholder, rows: 3,
  }));
  const reviewerText = request.reviewer ? ` em nome de ${request.reviewer}` : '';
  openModal({
    title: copy.title,
    text: copy.text,
    width: 480,
    body: textarea ? h(
      'label',
      { class: 'field', for: fieldId },
      h('span', { class: 'field-label', text: copy.noteLabel }),
      textarea,
      h('span', { class: 'field-hint', text: `Fica registrada no histórico${reviewerText} e visível para todos no detalhe do item.` }),
    ) : undefined,
    onDismiss: () => resolve(null),
    actions: [
      { label: 'Cancelar', variant: 'btn-ghost', onClick: () => resolve(null) },
      {
        label: copy.confirmLabel,
        variant: copy.variant,
        submit: !textarea,
        onClick: () => resolve(textarea ? textarea.value.trim().slice(0, REASON_MAX) : ''),
      },
    ],
  });
});

export default confirmDecision;
