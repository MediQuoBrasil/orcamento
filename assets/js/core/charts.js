/**
 * @fileoverview Gráficos em SVG/HTML puro (sem dependências externas).
 * Regras: marcas finas, cantos 4px no topo, 2px de respiro entre segmentos,
 * grade recessiva, um único eixo, legenda + tooltip, cor segue a categoria (slot fixo).
 */

import { h, s, clear } from './dom.js';
import { formatMoney, formatCompactMoney, formatPercent } from './format.js';

/**
 * @typedef {Object} ChartSeries
 * @property {string} id
 * @property {string} name
 * @property {number} cor Slot 1–8.
 * @property {number[]} values 12 valores.
 */

let tooltipEl = null;

/**
 * Tooltip singleton.
 * @returns {HTMLElement} Elemento.
 */
const getTooltip = () => {
  if (!tooltipEl) {
    tooltipEl = h('div', { class: 'viz-tooltip', role: 'tooltip' });
    document.body.appendChild(tooltipEl);
  }
  return tooltipEl;
};

/**
 * Mostra o tooltip próximo ao ponteiro.
 * @param {MouseEvent} event Evento.
 * @param {Node} content Conteúdo.
 * @returns {void}
 */
const showTooltip = (event, content) => {
  const tip = getTooltip();
  clear(tip).appendChild(content);
  tip.classList.add('show');
  const { offsetWidth: w, offsetHeight: hgt } = tip;
  let left = event.clientX + 14;
  if (left + w > window.innerWidth - 8) left = event.clientX - w - 14;
  let top = event.clientY - hgt / 2;
  top = Math.max(8, Math.min(top, window.innerHeight - hgt - 8));
  tip.style.setProperty('left', `${left}px`);
  tip.style.setProperty('top', `${top}px`);
};

const hideTooltip = () => { if (tooltipEl) tooltipEl.classList.remove('show'); };

/**
 * Path de retângulo com cantos superiores arredondados.
 * @param {number} x X.
 * @param {number} y Y.
 * @param {number} w Largura.
 * @param {number} hgt Altura.
 * @param {number} r Raio.
 * @returns {string} Atributo d.
 */
const topRoundedRect = (x, y, w, hgt, r) => {
  const radius = Math.min(r, w / 2, hgt);
  return `M${x},${y + hgt}V${y + radius}Q${x},${y} ${x + radius},${y}H${x + w - radius}Q${x + w},${y} ${x + w},${y + radius}V${y + hgt}Z`;
};

/**
 * "Bom" teto para o eixo Y (1, 2, 2.5, 5 × 10^n).
 * @param {number} max Máximo dos dados.
 * @returns {number} Teto.
 */
const niceCeil = (max) => {
  if (max <= 0) return 1;
  const exponent = 10 ** Math.floor(Math.log10(max));
  const fraction = max / exponent;
  const nice = [1, 1.2, 1.5, 2, 2.5, 3, 4, 5, 6, 8, 10].find((step) => fraction <= step) || 10;
  return nice * exponent;
};

/**
 * Barras empilhadas por mês (uma série por categoria).
 * @param {HTMLElement} container Contêiner.
 * @param {{labels: string[], series: ChartSeries[], tooltipLabels?: string[]}} data Dados.
 * @returns {void}
 */
const renderStackedMonthly = (container, { labels, series, tooltipLabels = labels }) => {
  clear(container);
  const width = Math.max(container.clientWidth, 320);
  const height = 260;
  const pad = {
    top: 12, right: 8, bottom: 26, left: 62,
  };
  const innerW = width - pad.left - pad.right;
  const innerH = height - pad.top - pad.bottom;
  const totals = labels.map((_, index) => series.reduce((sum, entry) => sum + entry.values[index], 0));
  const yMax = niceCeil(Math.max(...totals, 0) * 1.05);
  const band = innerW / labels.length;
  const barW = Math.min(38, band * 0.58);
  const y = (value) => pad.top + innerH - (value / yMax) * innerH;

  const svg = s('svg', {
    width, height, viewBox: `0 0 ${width} ${height}`, class: 'viz-svg', role: 'img', 'aria-label': 'Custo mensal empilhado por categoria',
  });

  // Grade e eixo Y (recessivos)
  [0, 0.25, 0.5, 0.75, 1].forEach((ratio) => {
    const value = yMax * ratio;
    const gy = y(value);
    svg.appendChild(s('line', {
      x1: pad.left, x2: width - pad.right, y1: gy, y2: gy, class: ratio === 0 ? 'viz-baseline' : 'viz-grid',
    }));
    svg.appendChild(s('text', {
      x: pad.left - 10, y: gy + 4, 'text-anchor': 'end', class: 'viz-axis-label', text: formatCompactMoney(value),
    }));
  });

  labels.forEach((label, index) => {
    const cx = pad.left + band * index + band / 2;
    const x = cx - barW / 2;
    const group = s('g', { class: 'viz-band' });
    const highlight = s('rect', {
      x: pad.left + band * index + 2, y: pad.top, width: band - 4, height: innerH, rx: 6, class: 'viz-band-bg',
    });
    group.appendChild(highlight);

    let base = 0;
    const visible = series.filter((entry) => entry.values[index] > 0);
    visible.forEach((entry, stackIndex) => {
      const value = entry.values[index];
      const top = y(base + value);
      const bottom = y(base);
      const isTop = stackIndex === visible.length - 1;
      // 2px de respiro entre segmentos empilhados.
      const segH = Math.max(bottom - top - (isTop ? 0 : 2), 0.5);
      const segY = isTop ? top : top + 2;
      const mark = s('path', { d: isTop ? topRoundedRect(x, segY, barW, segH, 4) : `M${x},${segY}h${barW}v${segH}h${-barW}Z`, class: 'viz-mark' });
      mark.style.setProperty('fill', `var(--cat-${entry.cor})`);
      group.appendChild(mark);
      base += value;
    });

    group.appendChild(s('text', {
      x: cx, y: height - 8, 'text-anchor': 'middle', class: 'viz-axis-label', text: label,
    }));

    // Alvo de hover maior que a marca.
    const hit = s('rect', {
      x: pad.left + band * index, y: pad.top, width: band, height: innerH + pad.bottom, fill: 'transparent',
    });
    hit.addEventListener('mousemove', (event) => {
      const rows = series.filter((entry) => entry.values[index] > 0).slice().reverse().map((entry) => {
        const sw = h('span', { class: 'swatch' });
        sw.style.setProperty('--swatch', `var(--cat-${entry.cor})`);
        return h('div', { class: 'viz-tooltip-row' }, h('span', {}, sw, entry.name), h('span', { class: 'num', text: formatMoney(entry.values[index]) }));
      });
      showTooltip(event, h(
        'div',
        {},
        h('div', { class: 'viz-tooltip-title', text: tooltipLabels[index] }),
        rows.length ? rows : h('div', { class: 'muted', text: 'Sem custos' }),
        h('div', { class: 'viz-tooltip-row viz-tooltip-total' }, h('span', { text: 'Total' }), h('span', { class: 'num', text: formatMoney(totals[index]) })),
      ));
      group.classList.add('is-hover');
    });
    hit.addEventListener('mouseleave', () => { hideTooltip(); group.classList.remove('is-hover'); });
    group.appendChild(hit);
    svg.appendChild(group);
  });

  container.appendChild(svg);
};

/**
 * Legenda (sempre presente para ≥ 2 séries).
 * @param {HTMLElement} container Contêiner.
 * @param {Array<{name: string, cor: number}>} entries Entradas.
 * @returns {void}
 */
const renderLegend = (container, entries) => {
  clear(container);
  entries.forEach((entry) => {
    const sw = h('span', { class: 'swatch' });
    sw.style.setProperty('--swatch', `var(--cat-${entry.cor})`);
    container.appendChild(h('span', { class: 'viz-legend-item' }, sw, entry.name));
  });
};

/**
 * Barras horizontais ranqueadas com rótulos diretos (participação por categoria).
 * @param {HTMLElement} container Contêiner.
 * @param {Array<{name: string, cor: number, value: number, count: number}>} rows Linhas.
 * @returns {void}
 */
const renderRankedBars = (container, rows) => {
  clear(container);
  const total = rows.reduce((sum, row) => sum + row.value, 0);
  const max = Math.max(...rows.map((row) => row.value), 1);
  [...rows].sort((a, b) => b.value - a.value).forEach((row) => {
    const fill = h('div', { class: 'rank-fill' });
    fill.style.setProperty('width', `${Math.max((row.value / max) * 100, row.value > 0 ? 1.5 : 0)}%`);
    fill.style.setProperty('background', `var(--cat-${row.cor})`);
    const sw = h('span', { class: 'swatch' });
    sw.style.setProperty('--swatch', `var(--cat-${row.cor})`);
    const line = h(
      'div',
      { class: 'rank-row' },
      h(
        'div',
        { class: 'rank-head' },
        h('span', { class: 'rank-name' }, sw, row.name, h('span', { class: 'dim', text: ` · ${row.count} ${row.count === 1 ? 'item' : 'itens'}` })),
        h('span', { class: 'rank-value num' }, formatMoney(row.value), h('span', { class: 'rank-share', text: formatPercent(total ? row.value / total : 0) })),
      ),
      h('div', { class: 'rank-track' }, fill),
    );
    container.appendChild(line);
  });
  if (rows.length === 0) container.appendChild(h('p', { class: 'muted', text: 'Nenhuma categoria ainda.' }));
};

/**
 * Mini gráfico de barras (12 meses) para linhas de tabela e cards.
 * @param {number[]} values Valores.
 * @param {number} cor Slot de cor.
 * @param {{width?: number, height?: number}} [size] Tamanho.
 * @returns {SVGElement} SVG.
 */
const sparkBars = (values, cor, { width = 84, height = 22 } = {}) => {
  const max = Math.max(...values, 0);
  const gap = 2;
  const barW = (width - gap * (values.length - 1)) / values.length;
  const svg = s('svg', {
    width, height, viewBox: `0 0 ${width} ${height}`, class: 'spark', 'aria-hidden': 'true',
  });
  values.forEach((value, index) => {
    const barH = max > 0 ? Math.max((value / max) * (height - 2), value > 0 ? 2 : 0) : 0;
    const bar = s('rect', {
      x: index * (barW + gap), y: height - barH, width: barW, height: Math.max(barH, 1), rx: 1.5,
      class: value > 0 ? 'spark-bar' : 'spark-empty',
    });
    if (value > 0) bar.style.setProperty('fill', `var(--cat-${cor})`);
    svg.appendChild(bar);
  });
  return svg;
};

export {
  renderStackedMonthly, renderLegend, renderRankedBars, sparkBars, showTooltip, hideTooltip,
};
