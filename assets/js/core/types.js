/**
 * @fileoverview Contratos de dados compartilhados (somente JSDoc).
 * Espelham os tipos do backend (07_BudgetService.gs).
 */

/**
 * @typedef {'pendente'|'aprovado'|'recusado'} DecisionStatus
 */

/**
 * @typedef {'fixo'|'headcount'} ItemType
 */

/**
 * @typedef {Object} MonthEntry
 * @property {number} valor Custo do mês (para headcount = hc × unitario).
 * @property {?number} hc Headcount (apenas headcount).
 * @property {?number} unitario Valor unitário (apenas headcount).
 */

/**
 * @typedef {Object} BudgetConfig
 * @property {string} titulo
 * @property {string} subtitulo
 * @property {number} ano
 * @property {boolean} permitirEdicaoPublica
 * @property {number} rev
 * @property {string} atualizadoEm
 */

/**
 * @typedef {Object} Category
 * @property {string} id
 * @property {string} nome
 * @property {string} descricao
 * @property {number} cor Slot 1–8.
 * @property {number} ordem
 * @property {string} criadoEm
 * @property {string} atualizadoEm
 */

/**
 * @typedef {Object} BudgetItem
 * @property {string} id
 * @property {string} categoriaId
 * @property {string} nome
 * @property {string} detalhe
 * @property {ItemType} tipo
 * @property {number} ordem
 * @property {string} justificativa
 * @property {DecisionStatus} status
 * @property {string} motivoRecusa
 * @property {string} decididoPor
 * @property {string} decididoEm
 * @property {string} criadoEm
 * @property {string} atualizadoEm
 * @property {MonthEntry[]} meses
 */

/**
 * @typedef {Object} BudgetSnapshot
 * @property {BudgetConfig} config
 * @property {Category[]} categorias
 * @property {BudgetItem[]} itens
 * @property {string} geradoEm
 */

/**
 * @typedef {Object} HistoryEntry
 * @property {string} data
 * @property {string} acao
 * @property {string} entidade
 * @property {string} entidadeId
 * @property {string} descricao
 * @property {string} autor
 */

export {};
