/**
 * @fileoverview Primitivas de interface: tema, toast, modal, confirmação, popover e status de sync.
 * Padrões herdados do ui.js de referência (tema escuro padrão, toast 4 s, Esc fecha modais).
 */

import { h, icon, clear } from './dom.js';

const THEME_KEY = 'orcamento-theme';

/**
 * Lê do localStorage com tolerância a falhas (modo privado, cota, etc.).
 * @param {string} key Chave.
 * @returns {?string} Valor.
 */
const safeGet = (key) => {
  try {
    return window.localStorage.getItem(key);
  } catch (error) {
    return null;
  }
};

/**
 * Grava no localStorage com tolerância a falhas.
 * @param {string} key Chave.
 * @param {string} value Valor.
 * @returns {void}
 */
const safeSet = (key, value) => {
  try {
    window.localStorage.setItem(key, value);
  } catch (error) {
    // Armazenamento indisponível: preferência apenas não persiste.
  }
};

/**
 * Aplica o tema e atualiza o botão de alternância.
 * @param {'dark'|'light'} theme Tema.
 * @param {?HTMLButtonElement} button Botão de tema.
 * @returns {void}
 */
const applyTheme = (theme, button) => {
  document.documentElement.setAttribute('data-theme', theme);
  safeSet(THEME_KEY, theme);
  if (button) {
    clear(button).appendChild(icon(theme === 'dark' ? 'sun' : 'moon'));
    button.setAttribute('aria-label', theme === 'dark' ? 'Ativar tema claro' : 'Ativar tema escuro');
    button.title = button.getAttribute('aria-label');
  }
  document.dispatchEvent(new CustomEvent('themechange', { detail: { theme } }));
};

/**
 * Inicializa o tema (escuro por padrão) e liga o botão.
 * @param {?HTMLButtonElement} button Botão.
 * @returns {void}
 */
const initTheme = (button) => {
  const saved = safeGet(THEME_KEY);
  applyTheme(saved === 'light' ? 'light' : 'dark', button);
  if (button) {
    button.addEventListener('click', () => {
      const current = document.documentElement.getAttribute('data-theme');
      applyTheme(current === 'dark' ? 'light' : 'dark', button);
    });
  }
};

let toastTimer = 0;

/**
 * Exibe um toast.
 * @param {string} message Mensagem.
 * @param {'info'|'success'|'error'} [type] Tipo.
 * @param {{label: string, onClick: function(): void}} [action] Ação opcional (ex.: Desfazer).
 * @returns {void}
 */
const showToast = (message, type = 'info', action) => {
  document.querySelectorAll('.toast').forEach((el) => el.remove());
  const iconName = { success: 'check', error: 'alert', info: 'info' }[type];
  const el = h(
    'div',
    { class: ['toast', type !== 'info' && `toast-${type}`], role: type === 'error' ? 'alert' : 'status' },
    icon(iconName),
    h('span', { text: message }),
    action && h('button', {
      class: 'btn btn-ghost btn-sm toast-action',
      type: 'button',
      text: action.label,
      onClick: () => { el.remove(); action.onClick(); },
    }),
  );
  document.body.appendChild(el);
  requestAnimationFrame(() => el.classList.add('show'));
  window.clearTimeout(toastTimer);
  toastTimer = window.setTimeout(() => {
    el.classList.remove('show');
    window.setTimeout(() => el.remove(), 400);
  }, action ? 6000 : 4000);
};

/** Pilha de camadas abertas (modais/drawers/popovers) para o Esc fechar a de cima. */
const layerStack = [];

document.addEventListener('keydown', (event) => {
  if (event.key !== 'Escape' || layerStack.length === 0) return;
  event.preventDefault();
  layerStack[layerStack.length - 1]();
});

/**
 * Registra uma camada fechável por Esc.
 * @param {function(): void} close Função de fechar.
 * @returns {function(): void} Função para desregistrar.
 */
const pushLayer = (close) => {
  layerStack.push(close);
  return () => {
    const index = layerStack.lastIndexOf(close);
    if (index >= 0) layerStack.splice(index, 1);
  };
};

/**
 * Indica se há alguma camada aberta (usado para pausar re-render em background).
 * @returns {boolean} true se houver.
 */
const hasOpenLayer = () => layerStack.length > 0;

/**
 * @typedef {Object} ModalAction
 * @property {string} label Rótulo.
 * @property {string} [variant] Classe do botão (btn-primary, btn-secondary, btn-danger...).
 * @property {function(): (boolean|void|Promise<(boolean|void)>)} [onClick] Retornar false mantém aberto.
 * @property {boolean} [submit] Ação disparada por Enter no formulário.
 */

/**
 * Abre um modal acessível.
 * @param {{title: string, text?: string, body?: Node, actions: ModalAction[], width?: number,
 *   onDismiss?: function(): void, dismissible?: boolean, autoFocus?: boolean}} options Opções.
 *   `onDismiss` roda ao fechar sem ação (Esc/overlay); com `dismissible: false`, Esc e clique fora
 *   não fecham (escolha obrigatória); com `autoFocus: false`, o foco vai para o diálogo (nenhuma
 *   opção parece pré-selecionada).
 * @returns {function(): void} Função para fechar.
 */
const openModal = ({
  title, text, body, actions, width, onDismiss, dismissible = true, autoFocus = true,
}) => {
  const previousFocus = /** @type {?HTMLElement} */ (document.activeElement);
  const titleId = `modal-title-${Math.random().toString(36).slice(2, 8)}`;
  let unregister = () => {};
  let closed = false;
  const overlay = h('div', { class: 'modal-overlay' });

  const close = () => {
    if (closed) return;
    closed = true;
    unregister();
    overlay.remove();
    if (previousFocus && typeof previousFocus.focus === 'function') previousFocus.focus();
  };

  const dismiss = () => {
    if (closed || !dismissible) return;
    close();
    if (onDismiss) onDismiss();
  };

  const runAction = async (action, button) => {
    if (!action.onClick) {
      close();
      return;
    }
    button.disabled = true;
    try {
      const result = await action.onClick();
      if (result !== false) close();
    } finally {
      button.disabled = false;
    }
  };

  const buttons = actions.map((action) => {
    const button = h('button', { class: ['btn', action.variant || 'btn-secondary'], type: 'button', text: action.label });
    button.addEventListener('click', () => runAction(action, button));
    return { action, button };
  });

  const form = h(
    'form',
    {
      class: 'modal-card',
      role: 'dialog',
      'aria-modal': 'true',
      'aria-labelledby': titleId,
      novalidate: true,
      onSubmit: (event) => {
        event.preventDefault();
        const submit = buttons.find((entry) => entry.action.submit);
        if (submit) runAction(submit.action, submit.button);
      },
    },
    h('h2', { class: 'modal-title', id: titleId, text: title }),
    text && h('p', { class: 'modal-text', text }),
    body,
    h('div', { class: 'modal-actions' }, buttons.map((entry) => entry.button)),
  );
  if (width) form.style.setProperty('max-width', `${width}px`);

  overlay.appendChild(form);
  overlay.addEventListener('mousedown', (event) => { if (event.target === overlay) dismiss(); });
  document.body.appendChild(overlay);
  unregister = pushLayer(dismiss);

  if (!autoFocus) {
    form.tabIndex = -1;
    form.focus();
    return close;
  }
  const firstInput = form.querySelector('input, textarea, select');
  const primary = buttons.find((entry) => entry.action.submit) || buttons[buttons.length - 1];
  (firstInput || (primary && primary.button)).focus();
  return close;
};

/**
 * Confirmação simples.
 * @param {{title: string, text: string, confirmLabel?: string, danger?: boolean}} options Opções.
 * @returns {Promise<boolean>} true se confirmado.
 */
const confirmDialog = ({
  title, text, confirmLabel = 'Confirmar', danger = false,
}) => new Promise((resolve) => {
  openModal({
    title,
    text,
    onDismiss: () => resolve(false),
    actions: [
      { label: 'Cancelar', variant: 'btn-ghost', onClick: () => resolve(false) },
      {
        label: confirmLabel,
        variant: danger ? 'btn-danger' : 'btn-primary',
        submit: true,
        onClick: () => resolve(true),
      },
    ],
  });
});

/**
 * Posiciona um elemento flutuante junto a uma âncora, dentro da viewport.
 * @param {HTMLElement} floating Elemento flutuante (position: fixed).
 * @param {Element} anchor Âncora.
 * @returns {void}
 */
const positionFloating = (floating, anchor) => {
  const rect = anchor.getBoundingClientRect();
  const { offsetWidth: width, offsetHeight: height } = floating;
  const margin = 8;
  let left = rect.left + rect.width / 2 - width / 2;
  left = Math.max(margin, Math.min(left, window.innerWidth - width - margin));
  let top = rect.bottom + margin;
  if (top + height > window.innerHeight - margin) top = Math.max(margin, rect.top - height - margin);
  floating.style.setProperty('left', `${Math.round(left)}px`);
  floating.style.setProperty('top', `${Math.round(top)}px`);
};

/**
 * Atualiza o indicador de sincronização.
 * @param {HTMLElement} el Elemento .sync.
 * @param {'saved'|'saving'|'error'|'demo'} state Estado.
 * @param {string} label Texto.
 * @returns {void}
 */
const setSyncState = (el, state, label) => {
  el.dataset.state = state;
  clear(el).append(h('span', { class: 'sync-dot', 'aria-hidden': 'true' }), h('span', { text: label }));
};

export {
  safeGet,
  safeSet,
  initTheme,
  showToast,
  openModal,
  confirmDialog,
  pushLayer,
  hasOpenLayer,
  positionFloating,
  setSyncState,
};
