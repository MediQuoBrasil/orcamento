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
 * - `progressao`: valor base mensal + Σ (quantidade × valor unitário) de cada progressão;
 * - `percentual`: base + % progressivo — valor base × (1 + percentual de aumento do mês / 100);
 * - `plantao`: escala de plantões — horas da escala na vigência × valor da hora + SOS + adicional
 *   de Natal/Ano Novo (ver core/plantao.js).
 * @typedef {'fixo'|'headcount'|'hora'|'progressao'|'percentual'|'plantao'} ItemType
 */

/**
 * @typedef {Object} MonthEntry
 * @property {number} valor Custo final do mês (sempre recalculado nos tipos calculados).
 * @property {?number} hc Headcount (headcount) ou horas do mês, calculadas (hora; plantao = plantão + SOS).
 *   null nos demais tipos.
 * @property {?number} unitario Valor unitário (headcount), acréscimo por hora (hora) ou valor da hora (plantao),
 *   calculados. null nos demais.
 * @property {?number[]} qtd Quantidade de cada progressão (progressao), horas semanais de cada
 *   profissional (hora), [percentual de aumento sobre a base] (percentual) ou plantonistas de cada plantão
 *   de Seg a Dom + [horas de SOS, horas com adicional] (plantao) no mês. null nos demais tipos.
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
 * Parâmetros do base + % progressivo (o percentual de cada mês fica em `meses[].qtd[0]`).
 * @typedef {Object} PercentCalc
 * @property {number} base Valor base mensal sobre o qual o percentual incide.
 */

/**
 * Plantão da escala (o número de plantonistas por dia fica em `meses[].qtd`).
 * @typedef {Object} PlantaoShift
 * @property {string} nome Ex.: "Variável/time Leandro".
 * @property {number} inicio Hora de início (0–23).
 * @property {number} fim Hora de término (0–24; menor ou igual ao início = vira o dia, ex.: 19h a 07h).
 */

/**
 * @typedef {Object} PlantaoHoliday
 * @property {string} data YYYY-MM-DD.
 * @property {string} nome Ex.: "Tiradentes".
 */

/**
 * Parâmetros da escala de plantões (clínica geral).
 * @typedef {Object} PlantaoCalc
 * @property {number} ano Ano do orçamento (define o calendário das vigências).
 * @property {number} inicioVigencia Dia em que a vigência começa (21 = de 21 do mês anterior a 20; 1 = mês civil).
 * @property {number} valorHora Valor da hora de plantão e de SOS (ex.: 100).
 * @property {number} adicionalPct Adicional sobre a hora no Natal/Ano Novo (ex.: 50 = +50%).
 * @property {PlantaoHoliday[]} feriados Feriados (rodam com a escala de domingo).
 * @property {PlantaoShift[]} plantoes Plantões cadastrados.
 */

/**
 * @typedef {(HourlyCalc|ProgressionCalc|PercentCalc|PlantaoCalc|null)} ItemCalc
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
 * @property {ItemCalc} calculo Parâmetros fixos do cálculo (hora, progressao, percentual e plantao); null nos demais.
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
