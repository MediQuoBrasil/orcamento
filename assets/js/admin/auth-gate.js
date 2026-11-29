/**
 * @fileoverview Tela de acesso do /admin/ por chave secreta.
 * A chave fica apenas em sessionStorage (apagada ao fechar a aba) e é validada no servidor.
 */

import { h, icon } from '../core/dom.js';
import { isDemoMode } from '../core/api.js';
import { DEMO_ADMIN_KEY } from '../core/mock-backend.js';

const SESSION_KEY = 'orcamento-admin-key';

/**
 * Lê a chave da sessão.
 * @returns {string} Chave ('' se ausente).
 */
const getStoredKey = () => {
  try {
    return window.sessionStorage.getItem(SESSION_KEY) || '';
  } catch (error) {
    return '';
  }
};

/**
 * Grava ou remove a chave da sessão.
 * @param {string} key Chave ('' remove).
 * @returns {void}
 */
const storeKey = (key) => {
  try {
    if (key) window.sessionStorage.setItem(SESSION_KEY, key);
    else window.sessionStorage.removeItem(SESSION_KEY);
  } catch (error) {
    // Sem sessionStorage: a chave vale só enquanto a página estiver aberta.
  }
};

/**
 * Exibe a tela de acesso até a chave ser validada.
 * @param {function(string): Promise<void>} verify Valida a chave (lança erro se inválida).
 * @returns {Promise<string>} Chave válida.
 */
const showGate = (verify) => new Promise((resolve) => {
  const input = /** @type {HTMLInputElement} */ (h('input', {
    class: 'input', id: 'adminKey', type: 'password', autocomplete: 'current-password', required: true, placeholder: '••••••••••••',
  }));
  const error = h('div', { class: 'gate-error', role: 'alert' });
  const submit = /** @type {HTMLButtonElement} */ (h('button', { type: 'submit', class: 'btn btn-primary', text: 'Entrar' }));

  const gate = h(
    'div',
    { class: 'gate' },
    h(
      'form',
      {
        class: 'card gate-card',
        novalidate: true,
        onSubmit: async (event) => {
          event.preventDefault();
          const key = input.value.trim();
          if (!key) {
            error.textContent = 'Informe a chave de administrador.';
            return;
          }
          submit.disabled = true;
          submit.textContent = 'Verificando…';
          error.textContent = '';
          try {
            await verify(key);
            storeKey(key);
            gate.remove();
            resolve(key);
          } catch (err) {
            error.textContent = err.message || 'Não foi possível validar a chave.';
            input.select();
          } finally {
            submit.disabled = false;
            submit.textContent = 'Entrar';
          }
        },
      },
      h('div', { class: 'gate-icon' }, icon('lock', 24)),
      h('h1', { text: 'Área administrativa' }),
      h('p', { text: 'Adicione, edite e organize categorias e itens do orçamento.' }),
      h('label', { class: 'field', for: 'adminKey' }, h('span', { class: 'field-label', text: 'Chave de administrador' }), input),
      error,
      submit,
      isDemoMode() && h('div', { class: 'gate-hint' }, 'Modo demonstração — chave: ', h('code', { text: DEMO_ADMIN_KEY })),
    ),
  );
  document.body.appendChild(gate);
  input.focus();
});

export { getStoredKey, storeKey, showGate };
