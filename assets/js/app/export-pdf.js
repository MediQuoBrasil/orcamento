/**
 * @fileoverview Download da página inteira em PDF de PÁGINA ÚNICA (sem quebras), fiel à tela.
 *
 * Mesma ideia do SingleFile: a página é clonada, recebe o layout de exportação (tabela completa
 * com os 12 meses, sem barras fixas nem botões), as fontes são embutidas e o resultado vira PDF com
 * SnapDOM + @zumer/snapdom-pdf (carregados sob demanda de assets/vendor/). O PDF tem a imagem nítida
 * da página e o texto por cima (selecionável e pesquisável). Nada sai do navegador.
 */

import { importVendorModule } from './vendor-loader.js';
import { downloadBlob } from './download.js';

/** Densidade da imagem (2 = nítida em telas retina e na impressão). */
const EXPORT_DPR = 2;

/**
 * Aguarda o próximo quadro de renderização.
 * @returns {Promise<void>} Promessa.
 */
const nextFrame = () => new Promise((resolve) => { window.requestAnimationFrame(() => resolve()); });

/**
 * @typedef {Object} PdfExportOptions
 * @property {HTMLElement} source Elemento a exportar (a página: `.app`).
 * @property {function(HTMLElement): (void|Promise<void>)} prepare Ajusta o clone já no DOM
 *   (re-renderiza tabela/gráficos no layout de exportação e define a largura).
 * @property {string} fileName Nome do arquivo.
 * @property {string} title Título (metadados do PDF).
 * @property {string} author Autor (metadados do PDF).
 */

/**
 * Gera e baixa o PDF.
 * @param {PdfExportOptions} options Opções.
 * @returns {Promise<void>} Promessa (rejeita em falha; o chamador avisa o usuário).
 */
const exportPagePdf = async ({
  source, prepare, fileName, title, author,
}) => {
  const started = performance.now();
  const [{ snapdom }, { pdf }] = await Promise.all([
    importVendorModule('snapdom/snapdom.mjs'),
    importVendorModule('snapdom-pdf/index.js'),
  ]);

  const host = document.createElement('div');
  host.className = 'export-host';
  host.setAttribute('aria-hidden', 'true');
  const clone = /** @type {HTMLElement} */ (source.cloneNode(true));
  clone.classList.add('is-export');
  host.appendChild(clone);
  document.body.appendChild(host);

  try {
    await prepare(clone);
    await document.fonts.ready;
    await nextFrame();
    await nextFrame();
    const background = window.getComputedStyle(document.body).backgroundColor;
    const shot = await snapdom(clone, {
      plugins: [pdf({ forms: false, outline: false })],
      embedFonts: true,
      scale: 1,
      dpr: EXPORT_DPR,
      backgroundColor: background,
    });
    const blob = await shot.toPdf({
      page: 'fit',
      margin: 0,
      fields: false,
      backgroundColor: background,
      meta: {
        title, author, creator: 'Orçamento · MediQuo', created: new Date(),
      },
    });
    downloadBlob(blob, fileName);
    console.info('[export] pdf', { ms: Math.round(performance.now() - started), kb: Math.round(blob.size / 1024) });
  } finally {
    host.remove();
  }
};

export default exportPagePdf;
