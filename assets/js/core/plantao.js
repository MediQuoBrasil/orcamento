/**
 * @fileoverview Regras puras do tipo "Escala de plantões" (clínica geral): calendário da vigência,
 * horas da escala semanal, feriados na escala de domingo, SOS, adicional de Natal/Ano Novo e
 * cobertura por hora (curva de calor). Sem DOM e sem rede. As mesmas fórmulas são aplicadas no
 * servidor (02_Validation.gs).
 *
 * Layout de `meses[].qtd` (um array por mês):
 *   qtd[s * 7 + d] = plantonistas do plantão `s` no dia `d` (0 = Seg … 6 = Dom/Feriado);
 *   qtd[n * 7]     = horas de SOS do mês;
 *   qtd[n * 7 + 1] = horas com adicional de Natal/Ano Novo no mês;
 * onde n = número de plantões cadastrados em `calculo.plantoes`.
 */

import { roundMoney } from './format.js';

/** @typedef {import('./types.js').PlantaoCalc} PlantaoCalc */
/** @typedef {import('./types.js').PlantaoShift} PlantaoShift */
/** @typedef {import('./types.js').PlantaoHoliday} PlantaoHoliday */

const DAYS = 7;
const SUNDAY_INDEX = 6;
const DAY_MS = 86400000;

/** Rótulos curtos dos dias, na ordem de `qtd` (segunda a domingo). */
const WEEKDAYS_SHORT = Object.freeze(['Seg', 'Ter', 'Qua', 'Qui', 'Sex', 'Sáb', 'Dom']);
const WEEKDAYS_LONG = Object.freeze(['Segunda', 'Terça', 'Quarta', 'Quinta', 'Sexta', 'Sábado', 'Domingo']);

const PLANTAO_LIMITS = Object.freeze({
  MAX_SHIFTS: 40,
  MAX_PER_SLOT: 20,
  MAX_MONTH_HOURS: 744,
  MAX_HOLIDAYS: 40,
  NAME: 60,
  MAX_ADDITIONAL_PCT: 1000,
  MIN_START_DAY: 1,
  MAX_START_DAY: 28,
  MIN_YEAR: 2000,
  MAX_YEAR: 2100,
});

const PLANTAO_DEFAULTS = Object.freeze({
  VALOR_HORA: 100,
  ADICIONAL_PCT: 50,
  INICIO_VIGENCIA: 21,
});

const ISO_DATE = /^(\d{4})-(\d{2})-(\d{2})$/;

/**
 * @typedef {Object} VigenciaCalendar
 * @property {string} inicio Primeiro dia (YYYY-MM-DD).
 * @property {string} fim Último dia (YYYY-MM-DD).
 * @property {number} dias Total de dias.
 * @property {number[]} porDia Dias de cada dia da semana que NÃO são feriado (Seg … Dom).
 * @property {{data: string, nome: string, dia: number}[]} feriados Feriados dentro da vigência.
 */

/**
 * @typedef {Object} PlantaoMonthDetail
 * @property {VigenciaCalendar} calendario
 * @property {number[]} horasDia Horas da escala em cada dia da semana (Seg … Dom/Feriado).
 * @property {number} horasSemana Σ horasDia.
 * @property {number} horasPlantao Horas da escala no mês (dias × horas do dia; feriado = domingo).
 * @property {number} horasSos Horas de SOS.
 * @property {number} horasAdicional Horas com adicional de Natal/Ano Novo.
 * @property {number} custoPlantao horasPlantao × valor da hora (arredondado só para exibir).
 * @property {number} custoSos horasSos × valor da hora (arredondado só para exibir).
 * @property {number} custoAdicional horasAdicional × valor da hora × adicional % (arredondado só para exibir).
 * @property {number} total Custo do mês, arredondado uma única vez.
 */

/**
 * Data ISO (UTC) a partir de milissegundos.
 * @param {number} ms Milissegundos desde a época.
 * @returns {string} YYYY-MM-DD.
 */
const isoDay = (ms) => new Date(ms).toISOString().slice(0, 10);

/**
 * Indica se o texto é uma data ISO real (YYYY-MM-DD).
 * @param {*} value Valor.
 * @returns {boolean} true se válida.
 */
const isIsoDate = (value) => {
  if (typeof value !== 'string') return false;
  const match = ISO_DATE.exec(value);
  if (!match) return false;
  const ms = Date.UTC(Number(match[1]), Number(match[2]) - 1, Number(match[3]));
  return isoDay(ms) === value;
};

/**
 * Duração do plantão em horas (vira o dia quando fim ≤ início; início = fim → 24 h).
 * @param {{inicio: number, fim: number}} shift Plantão.
 * @returns {number} Horas.
 */
const shiftHours = (shift) => {
  const diff = (shift.fim - shift.inicio + 24) % 24;
  return diff === 0 ? 24 : diff;
};

/**
 * "07h a 19h".
 * @param {{inicio: number, fim: number}} shift Plantão.
 * @returns {string} Período.
 */
const shiftPeriod = (shift) => `${String(shift.inicio).padStart(2, '0')}h a ${String(shift.fim % 24).padStart(2, '0')}h`;

/**
 * Tamanho de `qtd` para n plantões.
 * @param {number} shiftCount Plantões.
 * @returns {number} Tamanho.
 */
const plantaoQtdLength = (shiftCount) => shiftCount * DAYS + 2;

/**
 * Plantonistas de um plantão num dia.
 * @param {?number[]} qtd Quantidades do mês.
 * @param {number} shiftIndex Plantão.
 * @param {number} day Dia 0–6.
 * @returns {number} Plantonistas.
 */
const slotCount = (qtd, shiftIndex, day) => (qtd && qtd[shiftIndex * DAYS + day]) || 0;

/**
 * Horas de SOS do mês.
 * @param {PlantaoCalc} calc Parâmetros.
 * @param {?number[]} qtd Quantidades do mês.
 * @returns {number} Horas.
 */
const sosHours = (calc, qtd) => (qtd && qtd[calc.plantoes.length * DAYS]) || 0;

/**
 * Horas com adicional de Natal/Ano Novo no mês.
 * @param {PlantaoCalc} calc Parâmetros.
 * @param {?number[]} qtd Quantidades do mês.
 * @returns {number} Horas.
 */
const additionalHours = (calc, qtd) => (qtd && qtd[calc.plantoes.length * DAYS + 1]) || 0;

/**
 * Calendário da vigência do mês: com início no dia 21, "Janeiro" vai de 21/12 do ano anterior a 20/01;
 * com início no dia 1, é o mês civil.
 * @param {PlantaoCalc} calc Parâmetros.
 * @param {number} monthIndex Mês 0–11.
 * @returns {VigenciaCalendar} Calendário.
 */
const vigenciaCalendar = (calc, monthIndex) => {
  const startDay = calc.inicioVigencia;
  const start = startDay === 1
    ? Date.UTC(calc.ano, monthIndex, 1)
    : Date.UTC(calc.ano, monthIndex - 1, startDay);
  const end = startDay === 1
    ? Date.UTC(calc.ano, monthIndex + 1, 0)
    : Date.UTC(calc.ano, monthIndex, startDay - 1);
  const holidays = new Map(calc.feriados.map((holiday) => [holiday.data, holiday.nome]));
  const porDia = new Array(DAYS).fill(0);
  const feriados = [];
  for (let ms = start; ms <= end; ms += DAY_MS) {
    const key = isoDay(ms);
    const day = (new Date(ms).getUTCDay() + 6) % 7;
    if (holidays.has(key)) feriados.push({ data: key, nome: holidays.get(key), dia: day });
    else porDia[day] += 1;
  }
  return {
    inicio: isoDay(start),
    fim: isoDay(end),
    dias: Math.round((end - start) / DAY_MS) + 1,
    porDia,
    feriados,
  };
};

/**
 * Horas da escala em cada dia da semana (Σ plantonistas × duração do plantão).
 * @param {PlantaoCalc} calc Parâmetros.
 * @param {?number[]} qtd Quantidades do mês.
 * @returns {number[]} Horas de Seg … Dom.
 */
const dayHours = (calc, qtd) => Array.from({ length: DAYS }, (_, day) => calc.plantoes.reduce(
  (sum, shift, shiftIndex) => sum + slotCount(qtd, shiftIndex, day) * shiftHours(shift),
  0,
));

/**
 * Horas semanais de cada plantão (Σ plantonistas nos 7 dias × duração).
 * @param {PlantaoCalc} calc Parâmetros.
 * @param {?number[]} qtd Quantidades do mês.
 * @returns {number[]} Horas por plantão.
 */
const shiftWeeklyHours = (calc, qtd) => calc.plantoes.map((shift, shiftIndex) => {
  let count = 0;
  for (let day = 0; day < DAYS; day += 1) count += slotCount(qtd, shiftIndex, day);
  return count * shiftHours(shift);
});

/**
 * Detalhe completo do mês (horas, dias e custos). Mesma fórmula do servidor.
 * @param {PlantaoCalc} calc Parâmetros.
 * @param {?number[]} qtd Quantidades do mês.
 * @param {number} monthIndex Mês 0–11.
 * @returns {PlantaoMonthDetail} Detalhe.
 */
const plantaoMonthDetail = (calc, qtd, monthIndex) => {
  const calendario = vigenciaCalendar(calc, monthIndex);
  const horasDia = dayHours(calc, qtd);
  const horasPlantao = calendario.porDia.reduce((sum, days, day) => sum + days * horasDia[day], 0)
    + calendario.feriados.length * horasDia[SUNDAY_INDEX];
  const horasSos = sosHours(calc, qtd);
  const horasAdicional = additionalHours(calc, qtd);
  const rawPlantao = horasPlantao * calc.valorHora;
  const rawSos = horasSos * calc.valorHora;
  const rawAdicional = horasAdicional * calc.valorHora * (calc.adicionalPct / 100);
  return {
    calendario,
    horasDia,
    horasSemana: horasDia.reduce((sum, hours) => sum + hours, 0),
    horasPlantao,
    horasSos,
    horasAdicional,
    custoPlantao: roundMoney(rawPlantao),
    custoSos: roundMoney(rawSos),
    custoAdicional: roundMoney(rawAdicional),
    total: roundMoney(rawPlantao + rawSos + rawAdicional),
  };
};

/**
 * Cobertura por hora da semana (curva de calor): plantonistas em serviço em cada hora.
 * Plantões que viram o dia contam nas horas do dia seguinte (domingo → segunda).
 * @param {PlantaoCalc} calc Parâmetros.
 * @param {?number[]} qtd Quantidades do mês.
 * @returns {number[][]} coverage[dia 0–6][hora 0–23].
 */
const hourlyCoverage = (calc, qtd) => {
  const grid = Array.from({ length: DAYS }, () => new Array(24).fill(0));
  calc.plantoes.forEach((shift, shiftIndex) => {
    const duration = shiftHours(shift);
    for (let day = 0; day < DAYS; day += 1) {
      const count = slotCount(qtd, shiftIndex, day);
      if (count > 0) {
        for (let offset = 0; offset < duration; offset += 1) {
          const absolute = shift.inicio + offset;
          grid[(day + Math.floor(absolute / 24)) % DAYS][absolute % 24] += count;
        }
      }
    }
  });
  return grid;
};

/**
 * Copia as quantidades do mês sem as linhas de um plantão (remoção).
 * @param {number[]} qtd Quantidades do mês.
 * @param {number} shiftIndex Plantão removido.
 * @returns {number[]} Novo qtd.
 */
const qtdWithoutShift = (qtd, shiftIndex) => [
  ...qtd.slice(0, shiftIndex * DAYS),
  ...qtd.slice((shiftIndex + 1) * DAYS),
];

/**
 * Copia as quantidades do mês com um plantão novo no fim da escala (antes de SOS/adicional).
 * @param {number[]} qtd Quantidades do mês.
 * @param {number} shiftCount Plantões antes da inclusão.
 * @param {number[]} [counts] Plantonistas do novo plantão de Seg a Dom (padrão: zeros).
 * @returns {number[]} Novo qtd.
 */
const qtdWithShift = (qtd, shiftCount, counts = new Array(DAYS).fill(0)) => [
  ...qtd.slice(0, shiftCount * DAYS),
  ...counts,
  ...qtd.slice(shiftCount * DAYS),
];

/**
 * Monta o qtd de um mês a partir das partes.
 * @param {number[][]} countsByShift Plantonistas de cada plantão de Seg a Dom.
 * @param {number} sos Horas de SOS.
 * @param {number} additional Horas com adicional.
 * @returns {number[]} qtd.
 */
const buildPlantaoQtd = (countsByShift, sos, additional) => [...countsByShift.flat(), sos, additional];

/**
 * Parte da escala (sem SOS e adicional) do qtd.
 * @param {PlantaoCalc} calc Parâmetros.
 * @param {number[]} qtd Quantidades do mês.
 * @returns {number[]} Plantonistas (n × 7).
 */
const scheduleSlice = (calc, qtd) => qtd.slice(0, calc.plantoes.length * DAYS);

export {
  DAYS,
  SUNDAY_INDEX,
  WEEKDAYS_SHORT,
  WEEKDAYS_LONG,
  PLANTAO_LIMITS,
  PLANTAO_DEFAULTS,
  isIsoDate,
  shiftHours,
  shiftPeriod,
  plantaoQtdLength,
  slotCount,
  sosHours,
  additionalHours,
  vigenciaCalendar,
  dayHours,
  shiftWeeklyHours,
  plantaoMonthDetail,
  hourlyCoverage,
  qtdWithoutShift,
  qtdWithShift,
  buildPlantaoQtd,
  scheduleSlice,
};
