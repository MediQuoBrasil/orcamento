/**
 * @fileoverview Configuração do frontend.
 * Cole em API_URL a URL /exec do Web App do Apps Script.
 * Com API_URL vazio, o app roda em MODO DEMONSTRAÇÃO (dados no localStorage deste navegador;
 * chave admin do demo: "demo-admin-2027").
 */

/**
 * @typedef {Object} AppSettings
 * @property {string} API_URL URL do Web App (https://script.google.com/macros/s/.../exec).
 * @property {number} REQUEST_TIMEOUT_MS Timeout por tentativa.
 * @property {number} RETRY_ATTEMPTS Máximo de tentativas em falha transitória.
 * @property {number} POLL_INTERVAL_MS Intervalo de sincronização em segundo plano.
 * @property {ReadonlyArray<string>} REVIEWERS Nomes oferecidos em "Quem está acessando?" (há também "Outro").
 */

/** @type {Readonly<AppSettings>} */
const APP_SETTINGS = Object.freeze({
  REVIEWERS: Object.freeze(['Jayne', 'Vitor', 'Adalberto', 'Vinicius']),
  API_URL: 'https://script.google.com/macros/s/AKfycbycKgH2H84x20t-uPTpiKRgc4K-j_eCoz8BYCgJ-RVUwfas6MyH7jYEuqwT8AZMhQmsMA/exec',
  REQUEST_TIMEOUT_MS: 30000,
  RETRY_ATTEMPTS: 3,
  POLL_INTERVAL_MS: 60000,
});

export default APP_SETTINGS;
