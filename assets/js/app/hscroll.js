/**
 * @fileoverview Rolagem horizontal da tabela com partes fixas (padrão de data grid):
 * - barra de rolagem fixa com thumb desenhado (não depende da scrollbar nativa, que some em
 *   macOS/touch), arraste por ponteiro (mouse, toque, caneta), clique na trilha, botões ‹ › e teclado;
 * - "espelhos" (cabeçalho fixo no topo e total fixo no rodapé) com as mesmas larguras de coluna
 *   da tabela principal e o mesmo deslocamento horizontal.
 */

import { h, icon } from '../core/dom.js';
import { MONTHS_SHORT } from '../core/format.js';

const MIN_THUMB_PX = 48;
const KEY_STEP_PX = 120;

/**
 * @typedef {Object} HorizontalScroller
 * @property {function(): void} refresh Recalcula medidas (após render ou resize).
 */

/**
 * @typedef {Object} Mirror
 * @property {HTMLElement} wrap Contêiner com overflow oculto (recebe o scrollLeft).
 * @property {HTMLTableElement} table Tabela espelho (cabeçalho ou total).
 */

/**
 * Aplica largura fixa a uma célula.
 * @param {HTMLTableCellElement} cell Célula.
 * @param {number} width Largura em px.
 * @returns {void}
 */
const fixWidth = (cell, width) => {
  ['width', 'min-width', 'max-width'].forEach((prop) => cell.style.setProperty(prop, `${width}px`));
};

/**
 * Cria a barra e a liga ao contêiner rolável e aos espelhos.
 * @param {{rail: HTMLElement, scroller: HTMLElement, table: HTMLTableElement, mirrors: Mirror[],
 *   root: HTMLElement}} params Elementos (`root` recebe a variável --col-item-w).
 * @returns {HorizontalScroller} Controlador.
 */
const createHorizontalScroller = ({
  rail, scroller, table, mirrors, root,
}) => {
  const thumb = h('div', { class: 'hscroll-thumb' });
  const track = h('div', {
    class: 'hscroll-track',
    role: 'scrollbar',
    tabindex: 0,
    'aria-controls': scroller.id,
    'aria-orientation': 'horizontal',
    'aria-label': 'Rolar meses horizontalmente',
    'aria-valuemin': 0,
    'aria-valuemax': 100,
    'aria-valuenow': 0,
  }, thumb);
  const label = h('span', { class: 'hscroll-label', 'aria-live': 'polite' });
  const prev = h('button', {
    type: 'button', class: 'icon-btn hscroll-btn', 'aria-label': 'Meses anteriores', title: 'Meses anteriores',
  }, icon('chevronLeft'));
  const next = h('button', {
    type: 'button', class: 'icon-btn hscroll-btn', 'aria-label': 'Próximos meses', title: 'Próximos meses',
  }, icon('chevron'));
  rail.append(prev, track, next, label);

  /** Largura útil (área dos meses, fora das colunas fixas). */
  const headTable = mirrors[0].table;

  const visibleSpan = () => {
    const stickyLeft = Array.from(headTable.querySelectorAll('thead .col-item, thead .col-year'))
      .reduce((sum, el) => sum + el.getBoundingClientRect().width, 0);
    const decision = headTable.querySelector('thead .col-decision');
    const stickyRight = decision ? decision.getBoundingClientRect().width : 0;
    return Math.max(scroller.clientWidth - stickyLeft - stickyRight, 120);
  };

  const maxScroll = () => Math.max(scroller.scrollWidth - scroller.clientWidth, 0);

  /**
   * Meses (colunas) inteiramente ou majoritariamente visíveis.
   * @returns {string} Texto do rótulo.
   */
  const visibleMonthsLabel = () => {
    const headers = Array.from(headTable.querySelectorAll('thead th.col-month'));
    if (headers.length !== 12) return '';
    const view = scroller.getBoundingClientRect();
    const left = Array.from(headTable.querySelectorAll('thead .col-item, thead .col-year'))
      .reduce((edge, el) => Math.max(edge, el.getBoundingClientRect().right), view.left);
    const decision = headTable.querySelector('thead .col-decision');
    const right = decision ? decision.getBoundingClientRect().left : view.right;
    const visible = headers
      .map((th, index) => ({ index, rect: th.getBoundingClientRect() }))
      .filter(({ rect }) => rect.left + rect.width / 2 >= left && rect.left + rect.width / 2 <= right)
      .map(({ index }) => index);
    if (visible.length === 0) return '';
    if (visible.length === 12) return 'Todos os meses visíveis';
    const first = MONTHS_SHORT[visible[0]];
    const last = MONTHS_SHORT[visible[visible.length - 1]];
    return `${first === last ? first : `${first} – ${last}`} · ${visible.length} de 12 meses`;
  };

  /**
   * Posiciona o thumb conforme o scroll da tabela.
   * @returns {void}
   */
  const sync = () => {
    mirrors.forEach(({ wrap }) => { wrap.scrollLeft = scroller.scrollLeft; });
    if (rail.hidden) return;
    const max = maxScroll();
    const trackWidth = track.clientWidth;
    const ratio = scroller.clientWidth / Math.max(scroller.scrollWidth, 1);
    const thumbWidth = Math.min(Math.max(trackWidth * ratio, MIN_THUMB_PX), trackWidth);
    const progress = max > 0 ? scroller.scrollLeft / max : 0;
    thumb.style.setProperty('width', `${thumbWidth}px`);
    thumb.style.setProperty('transform', `translateX(${(trackWidth - thumbWidth) * progress}px)`);
    track.setAttribute('aria-valuenow', String(Math.round(progress * 100)));
    prev.disabled = scroller.scrollLeft <= 1;
    next.disabled = scroller.scrollLeft >= max - 1;
    label.textContent = visibleMonthsLabel();
  };

  /**
   * Converte a posição do ponteiro na trilha em scrollLeft.
   * @param {number} clientX X do ponteiro.
   * @param {number} grabOffset Distância do ponteiro à borda esquerda do thumb.
   * @returns {void}
   */
  const scrollToPointer = (clientX, grabOffset) => {
    const rect = track.getBoundingClientRect();
    const thumbWidth = thumb.getBoundingClientRect().width;
    const free = Math.max(rect.width - thumbWidth, 1);
    const position = Math.min(Math.max(clientX - rect.left - grabOffset, 0), free);
    scroller.scrollLeft = (position / free) * maxScroll();
  };

  track.addEventListener('pointerdown', (event) => {
    if (event.button !== 0) return;
    event.preventDefault();
    const thumbRect = thumb.getBoundingClientRect();
    const onThumb = event.clientX >= thumbRect.left && event.clientX <= thumbRect.right;
    // Clique fora do thumb: centraliza o thumb no ponteiro e segue arrastando.
    const grabOffset = onThumb ? event.clientX - thumbRect.left : thumbRect.width / 2;
    if (!onThumb) scrollToPointer(event.clientX, grabOffset);
    track.setPointerCapture(event.pointerId);
    rail.classList.add('is-dragging');
    const move = (moveEvent) => scrollToPointer(moveEvent.clientX, grabOffset);
    const end = () => {
      rail.classList.remove('is-dragging');
      track.removeEventListener('pointermove', move);
      track.removeEventListener('pointerup', end);
      track.removeEventListener('pointercancel', end);
    };
    track.addEventListener('pointermove', move);
    track.addEventListener('pointerup', end);
    track.addEventListener('pointercancel', end);
    track.focus({ preventScroll: true });
  });

  track.addEventListener('keydown', (event) => {
    const actions = {
      ArrowLeft: () => scroller.scrollBy({ left: -KEY_STEP_PX }),
      ArrowRight: () => scroller.scrollBy({ left: KEY_STEP_PX }),
      PageUp: () => scroller.scrollBy({ left: -visibleSpan() }),
      PageDown: () => scroller.scrollBy({ left: visibleSpan() }),
      Home: () => { scroller.scrollLeft = 0; },
      End: () => { scroller.scrollLeft = maxScroll(); },
    };
    if (!actions[event.key]) return;
    event.preventDefault();
    actions[event.key]();
  });

  const page = (direction) => scroller.scrollBy({ left: direction * visibleSpan() * 0.85, behavior: 'smooth' });
  prev.addEventListener('click', () => page(-1));
  next.addEventListener('click', () => page(1));

  // Roda do mouse/trackpad sobre a barra rola na horizontal (qualquer eixo).
  rail.addEventListener('wheel', (event) => {
    const delta = Math.abs(event.deltaX) > Math.abs(event.deltaY) ? event.deltaX : event.deltaY;
    if (delta === 0) return;
    event.preventDefault();
    scroller.scrollBy({ left: delta });
  }, { passive: false });
  // Sobre o cabeçalho/total fixos, só o gesto horizontal é repassado (o vertical rola a página).
  mirrors.forEach(({ wrap }) => {
    wrap.addEventListener('wheel', (event) => {
      if (Math.abs(event.deltaX) <= Math.abs(event.deltaY)) return;
      event.preventDefault();
      scroller.scrollBy({ left: event.deltaX });
    }, { passive: false });
  });

  let frame = 0;
  const scheduleSync = () => {
    window.cancelAnimationFrame(frame);
    frame = window.requestAnimationFrame(sync);
  };
  scroller.addEventListener('scroll', scheduleSync, { passive: true });

  /**
   * Copia as larguras das colunas da tabela principal para os espelhos.
   * Referência: primeira linha do tfoot (sempre tem todas as colunas, sem colspan).
   * @returns {void}
   */
  const syncWidths = () => {
    const reference = table.querySelector('tfoot tr') || table.querySelector('tbody tr');
    if (!reference) return;
    const widths = Array.from(reference.cells).map((cell) => cell.getBoundingClientRect().width);
    const total = table.getBoundingClientRect().width;
    root.style.setProperty('--col-item-w', `${widths[0] || 280}px`);
    mirrors.forEach(({ table: mirror }) => {
      mirror.style.setProperty('width', `${total}px`);
      mirror.querySelectorAll('tr').forEach((row) => {
        if (row.cells.length !== widths.length) return;
        Array.from(row.cells).forEach((cell, index) => fixWidth(cell, widths[index]));
      });
    });
  };

  /**
   * Recalcula larguras, mostra a barra só quando há rolagem horizontal e sincroniza.
   * @returns {void}
   */
  const refresh = () => {
    syncWidths();
    rail.hidden = maxScroll() <= 1;
    sync();
  };

  const observer = new ResizeObserver(refresh);
  observer.observe(scroller);
  observer.observe(table);
  refresh();
  return { refresh };
};

export default createHorizontalScroller;
