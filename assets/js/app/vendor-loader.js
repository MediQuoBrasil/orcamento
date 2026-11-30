/**
 * @fileoverview Carregamento sob demanda das bibliotecas de exportação (assets/vendor/), apenas quando
 * alguém pede o Excel ou o PDF. Tudo é servido pelo próprio site: compatível com a CSP script-src 'self'.
 * Versões e hashes estão em assets/vendor/README.md.
 */

const VENDOR_BASE = new URL('../../vendor/', import.meta.url);

/** @type {Map<string, Promise<*>>} */
const pendingScripts = new Map();

/**
 * Carrega uma biblioteca UMD (script clássico) uma única vez e devolve o global que ela expõe.
 * @param {string} path Caminho relativo a assets/vendor/.
 * @param {string} globalName Nome do global (ex.: "ExcelJS").
 * @returns {Promise<*>} Valor do global.
 */
const loadVendorScript = (path, globalName) => {
  if (window[globalName]) return Promise.resolve(window[globalName]);
  if (!pendingScripts.has(path)) {
    const started = performance.now();
    pendingScripts.set(path, new Promise((resolve, reject) => {
      const script = document.createElement('script');
      script.src = new URL(path, VENDOR_BASE).href;
      script.async = true;
      script.addEventListener('load', () => {
        console.info('[vendor]', path, { ms: Math.round(performance.now() - started) });
        if (window[globalName]) resolve(window[globalName]);
        else reject(new Error(`Biblioteca ${globalName} indisponível após o carregamento.`));
      });
      script.addEventListener('error', () => {
        pendingScripts.delete(path);
        script.remove();
        reject(new Error(`Falha ao carregar ${path}.`));
      });
      document.head.appendChild(script);
    }));
  }
  return pendingScripts.get(path);
};

/**
 * Importa um módulo ES de assets/vendor/.
 * @param {string} path Caminho relativo a assets/vendor/.
 * @returns {Promise<*>} Módulo.
 */
const importVendorModule = (path) => import(new URL(path, VENDOR_BASE).href);

export { loadVendorScript, importVendorModule };
