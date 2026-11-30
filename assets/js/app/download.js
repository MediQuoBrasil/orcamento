/**
 * @fileoverview Download de arquivos gerados no navegador (Excel/PDF) e nome de arquivo seguro.
 */

/**
 * Baixa um Blob com o nome indicado.
 * @param {Blob} blob Conteúdo.
 * @param {string} fileName Nome do arquivo.
 * @returns {void}
 */
const downloadBlob = (blob, fileName) => {
  const url = URL.createObjectURL(blob);
  const link = document.createElement('a');
  link.href = url;
  link.download = fileName;
  link.rel = 'noopener';
  document.body.appendChild(link);
  link.click();
  link.remove();
  window.setTimeout(() => URL.revokeObjectURL(url), 2000);
};

/**
 * Nome de arquivo a partir do título + data local ("Orcamento-2027-2026-11-29.xlsx").
 * @param {string} title Título do orçamento.
 * @param {string} extension Extensão sem ponto.
 * @returns {string} Nome seguro (ASCII, sem espaços).
 */
const fileNameFor = (title, extension) => {
  const slug = title.normalize('NFD').replace(/[̀-ͯ]/g, '')
    .replace(/[^\w\- ]+/g, '').trim()
    .replace(/\s+/g, '-') || 'orcamento';
  const now = new Date();
  const pad = (value) => String(value).padStart(2, '0');
  return `${slug}-${now.getFullYear()}-${pad(now.getMonth() + 1)}-${pad(now.getDate())}.${extension}`;
};

export { downloadBlob, fileNameFor };
