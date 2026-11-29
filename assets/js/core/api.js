/**
 * @fileoverview Cliente da API (Apps Script Web App) com timeout, retry e logs.
 * - POST com Content-Type text/plain + redirect 'follow' (evita preflight/CORS no Apps Script).
 * - Todas as ações de escrita são idempotentes (ids gerados no cliente), logo o retry é seguro.
 * - Sem API_URL configurada → modo demonstração (mock-backend.js).
 */

import APP_SETTINGS from '../config.js';
import { mockCall } from './mock-backend.js';

/** Erro de API com código estável. */
class ApiError extends Error {
  /**
   * @param {string} code Código (VALIDATION, UNAUTHORIZED, NETWORK, TIMEOUT...).
   * @param {string} message Mensagem segura para exibição.
   * @param {boolean} transient Se vale tentar novamente.
   */
  constructor(code, message, transient = false) {
    super(message);
    this.name = 'ApiError';
    this.code = code;
    this.transient = transient;
  }
}

/** @typedef {{adminKey?: string, autor?: string}} CallOptions */

const isDemoMode = () => !APP_SETTINGS.API_URL;

/**
 * Pausa assíncrona.
 * @param {number} ms Milissegundos.
 * @returns {Promise<void>} Promessa.
 */
const sleep = (ms) => new Promise((resolve) => { window.setTimeout(resolve, ms); });

/**
 * Faz uma única tentativa HTTP.
 * @param {string} action Ação.
 * @param {Object} payload Payload.
 * @param {CallOptions} options Opções.
 * @returns {Promise<*>} Dados da resposta.
 */
const requestOnce = async (action, payload, options) => {
  const controller = new AbortController();
  const timer = window.setTimeout(() => controller.abort(), APP_SETTINGS.REQUEST_TIMEOUT_MS);
  const isRead = action === 'getBudget';
  const url = isRead ? `${APP_SETTINGS.API_URL}?action=getBudget` : APP_SETTINGS.API_URL;
  let response;
  try {
    response = await fetch(url, {
      method: isRead ? 'GET' : 'POST',
      redirect: 'follow',
      credentials: 'omit',
      cache: 'no-store',
      signal: controller.signal,
      headers: isRead ? undefined : { 'Content-Type': 'text/plain;charset=utf-8' },
      body: isRead ? undefined : JSON.stringify({
        action, payload, adminKey: options.adminKey, autor: options.autor,
      }),
    });
  } catch (error) {
    if (error.name === 'AbortError') throw new ApiError('TIMEOUT', 'O servidor demorou para responder.', true);
    throw new ApiError('NETWORK', 'Falha de conexão com o servidor.', true);
  } finally {
    window.clearTimeout(timer);
  }

  if (!response.ok) {
    throw new ApiError('HTTP', `Erro HTTP ${response.status}.`, response.status >= 500 || response.status === 429);
  }
  const text = await response.text();
  let body;
  try {
    body = JSON.parse(text);
  } catch (error) {
    // Apps Script devolve HTML em falhas de infraestrutura/cota: tratar como transitório.
    throw new ApiError('BAD_RESPONSE', 'Resposta inesperada do servidor.', true);
  }
  if (!body || body.ok !== true) {
    const code = (body && body.error && body.error.code) || 'INTERNAL';
    const message = (body && body.error && body.error.message) || 'Erro desconhecido.';
    throw new ApiError(code, message, code === 'BUSY');
  }
  return body.data;
};

/**
 * Chama uma ação da API com retry/backoff para falhas transitórias.
 * @param {string} action Ação.
 * @param {Object} [payload] Payload.
 * @param {CallOptions} [options] Opções.
 * @returns {Promise<*>} Dados.
 */
const callApi = async (action, payload = {}, options = {}) => {
  if (isDemoMode()) {
    try {
      return await mockCall(action, payload, options);
    } catch (error) {
      throw new ApiError(error.code || 'INTERNAL', error.message || 'Erro no modo demonstração.');
    }
  }

  const attempts = APP_SETTINGS.RETRY_ATTEMPTS;
  let lastError = null;
  for (let attempt = 1; attempt <= attempts; attempt += 1) {
    const started = performance.now();
    try {
      const data = await requestOnce(action, payload, options);
      console.info('[api]', action, { attempt, ms: Math.round(performance.now() - started), ok: true });
      return data;
    } catch (error) {
      lastError = error instanceof ApiError ? error : new ApiError('INTERNAL', 'Erro inesperado.');
      console.warn('[api]', action, {
        attempt, ms: Math.round(performance.now() - started), code: lastError.code, transient: lastError.transient,
      });
      if (!lastError.transient || attempt === attempts) break;
      await sleep(600 * (2 ** (attempt - 1)) + Math.random() * 250);
    }
  }
  console.error('[api]', action, 'falhou definitivamente', { code: lastError.code });
  throw lastError;
};

export { ApiError, callApi, isDemoMode };
