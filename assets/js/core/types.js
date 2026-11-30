/**
 * @fileoverview Contratos de dados compartilhados (somente JSDoc).
 * Espelham os tipos do backend (07_BudgetService.gs).
 */

/**
 * @typedef {'pendente'|'aprovado'|'recusado'} DecisionStatus
 */

/**
 * Como o custo do item é calculado:
 * - `fixo`: valor informado mês a mês;
 * - `headcount`: quantidade (pessoas/licenças) × valor unitário;
 * - `hora`: reajuste do valor/hora — horas do mês × (valor novo − valor atual);
 * - `progressao`: valor base mensal + Σ (quantidade × valor unitário) de cada progressão.
 * @typedef {'fixo'|'headcount'|'hora'|'progressao'} ItemType
 */

/**
 * @typedef {Object} MonthEntry
 * @property {number} valor Custo final do mês (sempre recalculado nos tipos calculados).
 * @property {?number} hc Headcount (headcount) ou horas do mês, calculadas (hora). null nos demais tipos.
 * @property {?number} unitario Valor unitário (headcount) ou acréscimo por hora, calculado (hora). null nos demais.
 * @property {?number[]} qtd Quantidade de cada progressão (progressao) ou horas semanais de cada
 *   profissional (hora) no mês. null nos demais tipos.
 */

/**
 * @typedef {Object} ProgressionDriver
 * @property {string} nome Ex.: "Profissional adicional".
 * @property {number} unitario Valor somado por unidade (ex.: 4,70).
 */

/**
 * @typedef {Object} HourlyProfessional
 * @property {string} nome Ex.: "Thamyres".
 */

/**
 * Parâmetros do reajuste do valor/hora (não variam por mês).
 * @typedef {Object} HourlyCalc
 * @property {number} valorAtual Valor da hora vigente hoje (ex.: 30).
 * @property {number} valorNovo Valor da hora após o reajuste (ex.: 35).
 * @property {number} semanasMes Semanas por mês para converter horas semanais em horas do mês (ex.: 4).
 * @property {HourlyProfessional[]} profissionais Profissionais (horas semanais por mês em `meses[].qtd`).
 */

/**
 * @typedef {Object} ProgressionCalc
 * @property {number} base Valor base mensal.
 * @property {ProgressionDriver[]} progressoes Progressões (0 a 6).
 */

/**
 * @typedef {(HourlyCalc|ProgressionCalc|null)} ItemCalc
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
 * @property {ItemCalc} calculo Parâmetros fixos do cálculo (hora e progressao); null nos demais.
 * @property {number} ordem
 * @property {string} justificativa
 * @property {DecisionStatus} status
 * @property {string} motivoDecisao Justificativa opcional de quem aprovou/recusou.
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
