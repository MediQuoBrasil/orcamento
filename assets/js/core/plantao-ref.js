/**
 * @fileoverview Escala de referência da clínica geral (Portal da Transparência — Saúde MediQuo,
 * vigência Janeiro/2027: 353 h/semana) e feriados cadastrados para 2027. Usada para pré-preencher
 * itens novos do tipo "Escala de plantões" e no modo demonstração. Espelho de backend/11_Seed.gs.
 */

/**
 * @typedef {Object} ReferenceShift
 * @property {string} nome
 * @property {number} inicio Hora de início (0–23).
 * @property {number} fim Hora de término (0–24; ≤ início = vira o dia).
 * @property {number[]} dias Plantonistas de Seg a Dom/Feriado.
 */

/** @type {ReadonlyArray<ReferenceShift>} */
const REFERENCE_SHIFTS = Object.freeze([
  { nome: 'Cássio', inicio: 7, fim: 13, dias: [1, 1, 1, 0, 0, 0, 0] },
  { nome: 'João Leonardo/Isabella', inicio: 8, fim: 20, dias: [1, 1, 1, 1, 1, 0, 0] },
  { nome: 'Alfafin', inicio: 7, fim: 19, dias: [1, 1, 0, 1, 0, 0, 0] },
  { nome: 'Alfafin', inicio: 7, fim: 10, dias: [0, 0, 1, 0, 0, 0, 0] },
  { nome: 'Alfafin', inicio: 13, fim: 19, dias: [0, 0, 1, 0, 0, 0, 0] },
  { nome: 'Alfafin', inicio: 7, fim: 13, dias: [0, 0, 0, 0, 1, 0, 0] },
  { nome: 'Natália', inicio: 14, fim: 18, dias: [1, 0, 0, 0, 0, 0, 0] },
  { nome: 'Variável/time Leandro', inicio: 6, fim: 7, dias: [1, 1, 0, 0, 0, 0, 0] },
  { nome: 'Variável/time Leandro', inicio: 7, fim: 14, dias: [1, 0, 0, 0, 0, 0, 0] },
  { nome: 'Variável/time Leandro', inicio: 7, fim: 19, dias: [0, 1, 0, 1, 1, 2, 2] },
  { nome: 'Variável/time Leandro', inicio: 10, fim: 19, dias: [0, 0, 1, 0, 0, 0, 0] },
  { nome: 'Variável/time Leandro', inicio: 13, fim: 19, dias: [1, 1, 0, 0, 1, 0, 0] },
  { nome: 'Variável/time Leandro', inicio: 18, fim: 19, dias: [1, 0, 0, 0, 0, 0, 0] },
  { nome: 'Variável/time Leandro', inicio: 19, fim: 22, dias: [1, 1, 1, 1, 1, 0, 0] },
  { nome: 'Variável/time Leandro', inicio: 19, fim: 7, dias: [1, 1, 1, 1, 1, 1, 1] },
]);

/** Feriados de 2027 cadastrados no portal, mais os do fim de 2026 que caem na vigência de Janeiro. */
const REFERENCE_HOLIDAYS = Object.freeze([
  { data: '2026-12-24', nome: 'Véspera de Natal' },
  { data: '2026-12-25', nome: 'Natal' },
  { data: '2026-12-31', nome: 'Véspera de ano novo' },
  { data: '2027-01-01', nome: 'Confraternização universal' },
  { data: '2027-02-16', nome: 'Carnaval' },
  { data: '2027-02-17', nome: 'Carnaval' },
  { data: '2027-02-18', nome: 'Cinzas' },
  { data: '2027-04-03', nome: 'Paixão de Cristo' },
  { data: '2027-04-20', nome: 'Ponto facultativo' },
  { data: '2027-04-21', nome: 'Tiradentes' },
  { data: '2027-05-01', nome: 'Dia mundial do trabalho' },
  { data: '2027-06-04', nome: 'Corpus Christi' },
  { data: '2027-06-05', nome: 'Ponto facultativo' },
  { data: '2027-09-07', nome: 'Independência' },
  { data: '2027-10-12', nome: 'Nossa Senhora Aparecida' },
  { data: '2027-10-28', nome: 'Dia do servidor público' },
  { data: '2027-11-02', nome: 'Finados' },
  { data: '2027-11-15', nome: 'Proclamação da República' },
  { data: '2027-11-20', nome: 'Consciência negra' },
  { data: '2027-12-24', nome: 'Véspera de Natal' },
  { data: '2027-12-25', nome: 'Natal' },
  { data: '2027-12-31', nome: 'Véspera de ano novo' },
]);

/** Horas de SOS por mês (limite do banco de horas emergencial: 20 h × R$ 100 = R$ 2.000). */
const REFERENCE_SOS_HOURS = 20;

/** Horas com adicional de Natal/Ano Novo (12 h no Natal + 12 h no Ano Novo). */
const REFERENCE_ADDITIONAL_HOURS = 24;

/**
 * Mês (0–11) cuja vigência contém o Natal e o Ano Novo — com vigência de 21 a 20, é "Janeiro"
 * (21/12 a 20/01); no mês civil, "Dezembro" (o 1º de janeiro do ano seguinte não entra no orçamento).
 * @param {number} startDay Dia de início da vigência.
 * @returns {number} Mês.
 */
const christmasMonthIndex = (startDay) => (startDay > 1 && startDay <= 25 ? 0 : 11);

export {
  REFERENCE_SHIFTS,
  REFERENCE_HOLIDAYS,
  REFERENCE_SOS_HOURS,
  REFERENCE_ADDITIONAL_HOURS,
  christmasMonthIndex,
};
