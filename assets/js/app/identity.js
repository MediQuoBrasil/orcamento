/**
 * @fileoverview "Quem está acessando?": nome que acompanha aprovações, recusas e edições no histórico.
 * Perguntado no primeiro acesso e guardado neste navegador (localStorage), sem expirar.
 * Serve para auditoria; não é autenticação.
 */

import APP_SETTINGS from '../config.js';
import { h } from '../core/dom.js';
import { openModal, safeGet, safeSet } from '../core/ui.js';

const STORAGE_KEY = 'orcamento-autor';
const NAME_MAX = 80;
const OTHER = '__outro__';

/**
 * Nome salvo neste navegador.
 * @returns {string} Nome ('' se ainda não escolhido).
 */
const getReviewer = () => (safeGet(STORAGE_KEY) || '').trim().slice(0, NAME_MAX);

/**
 * Salva o nome escolhido.
 * @param {string} name Nome.
 * @returns {void}
 */
const setReviewer = (name) => safeSet(STORAGE_KEY, name.trim().slice(0, NAME_MAX));

/**
 * Iniciais para o avatar ("Vitor" → "V", "Ana Paula" → "AP").
 * @param {string} name Nome.
 * @returns {string} Iniciais.
 */
const initials = (name) => name.split(/\s+/).filter(Boolean).slice(0, 2)
  .map((part) => part[0].toUpperCase()).join('');

/**
 * Abre o seletor "Quem está acessando?".
 * @param {{current?: string, required?: boolean}} [options] `required`: sem opção de cancelar
 *   (primeiro acesso); Esc e clique fora não fecham.
 * @returns {Promise<?string>} Nome escolhido, ou null se cancelado.
 */
const askReviewer = ({ current = '', required = false } = {}) => new Promise((resolve) => {
  const known = APP_SETTINGS.REVIEWERS;
  const selected = known.includes(current) ? current : (current && OTHER) || '';
  const group = `who-${Math.random().toString(36).slice(2, 8)}`;
  const error = h('div', { class: 'who-error', role: 'alert' });
  const otherInput = /** @type {HTMLInputElement} */ (h('input', {
    class: 'input',
    id: `${group}-other`,
    maxlength: NAME_MAX,
    autocomplete: 'name',
    placeholder: 'Digite seu nome',
    'aria-label': 'Seu nome',
    value: selected === OTHER ? current : '',
  }));

  /**
   * Opção de rádio estilizada.
   * @param {string} value Valor.
   * @param {string} label Rótulo.
   * @returns {HTMLLabelElement} Opção.
   */
  const option = (value, label) => /** @type {HTMLLabelElement} */ (h(
    'label',
    { class: ['who-option', value === OTHER && 'who-other'] },
    h('input', {
      type: 'radio', name: group, value, checked: value === selected,
    }),
    value !== OTHER && h('span', { class: 'who-avatar', 'aria-hidden': 'true', text: initials(label) }),
    h('span', { class: 'who-name', text: label }),
  ));

  const otherOption = option(OTHER, 'Outro');
  const list = h(
    'fieldset',
    { class: 'who-list' },
    h('legend', { class: 'sr-only', text: 'Quem está acessando?' }),
    known.map((name) => option(name, name)),
    otherOption,
  );
  const otherWrap = h('div', { class: 'who-other-field' }, otherInput);

  const syncOther = () => {
    const checked = /** @type {?HTMLInputElement} */ (list.querySelector('input:checked'));
    otherWrap.hidden = !checked || checked.value !== OTHER;
    error.textContent = '';
  };
  list.addEventListener('change', () => {
    syncOther();
    if (!otherWrap.hidden) otherInput.focus();
  });
  otherInput.addEventListener('focus', () => {
    const radio = /** @type {HTMLInputElement} */ (otherOption.querySelector('input'));
    radio.checked = true;
    syncOther();
  });
  syncOther();

  /**
   * Lê a escolha.
   * @returns {?string} Nome, ou null (mensagem exibida) se faltar algo.
   */
  const readChoice = () => {
    const checked = /** @type {?HTMLInputElement} */ (list.querySelector('input:checked'));
    if (!checked) {
      error.textContent = 'Escolha um nome para continuar.';
      return null;
    }
    if (checked.value !== OTHER) return checked.value;
    const typed = otherInput.value.trim().slice(0, NAME_MAX);
    if (!typed) {
      error.textContent = 'Digite seu nome para continuar.';
      otherInput.focus();
      return null;
    }
    return typed;
  };

  const confirm = {
    label: 'Continuar',
    variant: 'btn-primary',
    submit: true,
    onClick: () => {
      const name = readChoice();
      if (name === null) return false;
      resolve(name);
      return true;
    },
  };

  openModal({
    title: 'Quem está acessando?',
    text: 'Seu nome acompanha aprovações, recusas e edições no histórico. A escolha fica salva neste navegador.',
    width: 460,
    dismissible: !required,
    autoFocus: Boolean(selected),
    onDismiss: () => resolve(null),
    body: h('div', { class: 'who' }, list, otherWrap, error),
    actions: required
      ? [confirm]
      : [{ label: 'Cancelar', variant: 'btn-ghost', onClick: () => resolve(null) }, confirm],
  });
});

export { getReviewer, setReviewer, askReviewer };
