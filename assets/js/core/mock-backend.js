/**
 * @fileoverview Backend simulado para o MODO DEMONSTRAÇÃO (sem API_URL).
 * Reproduz o contrato do Apps Script sobre localStorage, para testar a interface sem deploy.
 * NÃO é usado em produção e não oferece segurança real.
 */

import SEED_DATA from './seed.js';
import { roundMoney, formatMoney } from './format.js';
import {
  ITEM_TYPES, CALC_LIMITS, isItemType, isUnitPriced, normalizeCalc, normalizeMonth,
} from './calc.js';
import { normalizeItem } from './model.js';
import { PLANTAO_LIMITS, buildPlantaoQtd } from './plantao.js';

const STORAGE_KEY = 'orcamento-demo-db-v4'; // v4: seed com a Clínica Geral em escala de plantões.
const DEMO_ADMIN_KEY = 'demo-admin-2027';
const LATENCY_MS = 220;
const DECIDED = Object.freeze(['aprovado', 'recusado']);

/** @typedef {import('./types.js').BudgetSnapshot} BudgetSnapshot */
/** @typedef {import('./types.js').BudgetItem} BudgetItem */
/** @typedef {import('./types.js').MonthEntry} MonthEntry */
/** @typedef {import('./types.js').ItemCalc} ItemCalc */

/**
 * @typedef {Object} DemoDb
 * @property {import('./types.js').BudgetConfig} config
 * @property {import('./types.js').Category[]} categorias
 * @property {BudgetItem[]} itens
 * @property {import('./types.js').HistoryEntry[]} historico
 */

/**
 * Erro do mock no mesmo formato do backend.
 * @param {string} code Código.
 * @param {string} message Mensagem.
 * @returns {Error} Erro.
 */
const mockError = (code, message) => Object.assign(new Error(message), { code });

const uuid = () => window.crypto.randomUUID();
const now = () => new Date().toISOString();

/**
 * Converte um item do seed em parâmetros + meses do tipo correspondente.
 * @param {import('./seed.js').SeedItem} seedItem Item do seed.
 * @returns {{calculo: ItemCalc, meses: MonthEntry[]}} Dados calculados.
 */
const seedItemData = (seedItem) => {
  const { tipo } = seedItem;
  if (tipo === ITEM_TYPES.PROGRESSION) {
    const calculo = normalizeCalc(tipo, { base: seedItem.base, progressoes: seedItem.progressoes });
    const meses = Array.from({ length: 12 }, (_, index) => normalizeMonth(
      { qtd: seedItem.progressoes.map((driver) => driver.qtd[index]) },
      tipo,
      calculo,
    ));
    return { calculo, meses };
  }
  if (tipo === ITEM_TYPES.HOURLY) {
    const calculo = normalizeCalc(tipo, seedItem);
    const meses = Array.from({ length: 12 }, (_, index) => normalizeMonth(
      { qtd: seedItem.profissionais.map((person) => person.horas[index]) },
      tipo,
      calculo,
    ));
    return { calculo, meses };
  }
  if (tipo === ITEM_TYPES.PLANTAO) {
    const calculo = normalizeCalc(tipo, {
      ano: seedItem.ano,
      inicioVigencia: seedItem.inicioVigencia,
      valorHora: seedItem.valorHora,
      adicionalPct: seedItem.adicionalPct,
      feriados: seedItem.feriados,
      plantoes: seedItem.plantoes,
    });
    const meses = Array.from({ length: 12 }, (_, index) => normalizeMonth(
      { qtd: buildPlantaoQtd(seedItem.plantoes.map((shift) => shift.dias), seedItem.sos[index], seedItem.adicional[index]) },
      tipo,
      calculo,
      index,
    ));
    return { calculo, meses };
  }
  if (isUnitPriced(tipo)) {
    return { calculo: null, meses: seedItem.hc.map((hc, index) => normalizeMonth({ hc, unitario: seedItem.unitario[index] }, tipo, null)) };
  }
  return { calculo: null, meses: seedItem.valores.map((valor) => normalizeMonth({ valor }, tipo, null)) };
};

/**
 * Constrói o banco inicial a partir do seed.
 * @returns {DemoDb} Banco.
 */
const buildSeedDb = () => {
  const stamp = now();
  const categorias = [];
  const itens = [];
  SEED_DATA.forEach((seedCategory, categoryIndex) => {
    const categoryId = uuid();
    categorias.push({
      id: categoryId,
      nome: seedCategory.nome,
      descricao: seedCategory.descricao,
      cor: seedCategory.cor,
      ordem: categoryIndex,
      criadoEm: stamp,
      atualizadoEm: stamp,
    });
    seedCategory.itens.forEach((seedItem, itemIndex) => {
      itens.push({
        id: uuid(),
        categoriaId: categoryId,
        nome: seedItem.nome,
        detalhe: seedItem.detalhe,
        tipo: seedItem.tipo,
        ordem: itemIndex,
        justificativa: '',
        status: 'pendente',
        motivoDecisao: '',
        decididoPor: '',
        decididoEm: '',
        criadoEm: stamp,
        atualizadoEm: stamp,
        ...seedItemData(seedItem),
      });
    });
  });
  return {
    config: {
      titulo: 'Orçamento 2027', subtitulo: 'Setor de Saúde · MediQuo', ano: 2027, permitirEdicaoPublica: true, rev: 1, atualizadoEm: stamp,
    },
    categorias,
    itens,
    historico: [{
      data: stamp, acao: 'seed', entidade: 'config', entidadeId: '-', descricao: 'Carga inicial (modo demonstração)', autor: 'Sistema',
    }],
  };
};

/**
 * Persiste o banco.
 * @param {DemoDb} db Banco.
 * @returns {void}
 */
const saveDb = (db) => {
  try {
    window.localStorage.setItem(STORAGE_KEY, JSON.stringify(db));
  } catch (error) {
    console.warn('[demo] não foi possível salvar no localStorage', error);
  }
};

/**
 * Carrega o banco do localStorage (ou cria a partir do seed).
 * @returns {DemoDb} Banco.
 */
const loadDb = () => {
  try {
    const raw = window.localStorage.getItem(STORAGE_KEY);
    if (raw) {
      const db = JSON.parse(raw);
      db.itens = db.itens.map(normalizeItem);
      return db;
    }
  } catch (error) {
    console.warn('[demo] banco local corrompido; recriando', error);
  }
  const db = buildSeedDb();
  saveDb(db);
  return db;
};

/**
 * Snapshot público.
 * @param {DemoDb} db Banco.
 * @returns {BudgetSnapshot} Snapshot (cópia).
 */
const toSnapshot = (db) => JSON.parse(JSON.stringify({
  config: db.config,
  categorias: [...db.categorias].sort((a, b) => a.ordem - b.ordem),
  itens: [...db.itens].sort((a, b) => a.ordem - b.ordem),
  geradoEm: now(),
}));

/**
 * Valida e normaliza os parâmetros do cálculo (mesmas regras do servidor).
 * @param {string} tipo Tipo.
 * @param {*} calculo Parâmetros recebidos.
 * @returns {ItemCalc} Parâmetros.
 */
const validateCalc = (tipo, calculo) => {
  const normalized = normalizeCalc(/** @type {*} */ (tipo), calculo);
  if (tipo === ITEM_TYPES.PROGRESSION) {
    const raw = (calculo && calculo.progressoes) || [];
    if (raw.length > CALC_LIMITS.MAX_DRIVERS) throw mockError('VALIDATION', `Máximo de ${CALC_LIMITS.MAX_DRIVERS} progressões.`);
    if (normalized.progressoes.some((driver) => !driver.nome.trim())) throw mockError('VALIDATION', 'Dê um nome a cada progressão.');
  }
  if (tipo === ITEM_TYPES.HOURLY) {
    const raw = (calculo && calculo.profissionais) || [];
    if (raw.length > CALC_LIMITS.MAX_PROFESSIONALS) throw mockError('VALIDATION', `Máximo de ${CALC_LIMITS.MAX_PROFESSIONALS} profissionais.`);
    if (normalized.profissionais.some((person) => !person.nome.trim())) throw mockError('VALIDATION', 'Dê um nome a cada profissional.');
    if (normalized.valorNovo < normalized.valorAtual) throw mockError('VALIDATION', 'O valor novo da hora deve ser maior ou igual ao valor atual.');
  }
  if (tipo === ITEM_TYPES.PLANTAO) {
    const raw = (calculo && calculo.plantoes) || [];
    if (raw.length > PLANTAO_LIMITS.MAX_SHIFTS) throw mockError('VALIDATION', `Máximo de ${PLANTAO_LIMITS.MAX_SHIFTS} plantões.`);
    if (normalized.plantoes.some((shift) => !shift.nome.trim())) throw mockError('VALIDATION', 'Dê um nome a cada plantão.');
  }
  return normalized;
};

/**
 * Normaliza meses (mesmas regras do servidor).
 * @param {*} months Meses.
 * @param {string} tipo Tipo.
 * @param {ItemCalc} calculo Parâmetros.
 * @returns {MonthEntry[]} Meses.
 */
const normalizeMonths = (months, tipo, calculo) => {
  if (!Array.isArray(months) || months.length !== 12) throw mockError('VALIDATION', 'Informe exatamente 12 meses.');
  return months.map((month, index) => normalizeMonth(month, /** @type {*} */ (tipo), calculo, index));
};

/**
 * Indica se algum mês mudou (valor, quantidades ou unitários).
 * @param {MonthEntry[]} a Antes.
 * @param {MonthEntry[]} b Depois.
 * @returns {boolean} true se mudou.
 */
const monthsChanged = (a, b) => a.some((m, i) => m.valor !== b[i].valor || m.hc !== b[i].hc
  || m.unitario !== b[i].unitario || JSON.stringify(m.qtd) !== JSON.stringify(b[i].qtd));

const reopen = (item) => ({
  ...item, status: 'pendente', motivoDecisao: '', decididoPor: '', decididoEm: '',
});

/**
 * Finaliza escrita: rev++, histórico, persistência.
 * @param {DemoDb} db Banco.
 * @param {string} acao Ação.
 * @param {string} descricao Descrição.
 * @param {string} autor Autor.
 * @returns {BudgetSnapshot} Snapshot.
 */
const commit = (db, acao, descricao, autor) => {
  db.config.rev += 1;
  db.config.atualizadoEm = now();
  db.historico.push({
    data: now(), acao, entidade: acao.split('.')[0], entidadeId: '-', descricao, autor: autor || 'Anônimo',
  });
  saveDb(db);
  return toSnapshot(db);
};

/** Handlers do mock (mesmos nomes de ação do Router.gs). */
const HANDLERS = {
  getBudget: (db) => toSnapshot(db),
  verifyAdmin: () => ({ valid: true }),

  saveCategory: (db, { categoria }, autor) => {
    const nome = String(categoria.nome || '').trim();
    if (!nome) throw mockError('VALIDATION', 'Campo "nome" é obrigatório.');
    const existing = db.categorias.find((c) => c.id === categoria.id);
    if (existing) {
      Object.assign(existing, {
        nome, descricao: categoria.descricao || '', cor: categoria.cor, atualizadoEm: now(),
      });
    } else {
      db.categorias.push({
        id: categoria.id || uuid(), nome, descricao: categoria.descricao || '', cor: categoria.cor, ordem: db.categorias.length, criadoEm: now(), atualizadoEm: now(),
      });
    }
    return commit(db, existing ? 'categoria.editada' : 'categoria.criada', `${existing ? 'Editou' : 'Criou'} a categoria "${nome}"`, autor);
  },

  deleteCategory: (db, { id }, autor) => {
    const target = db.categorias.find((c) => c.id === id);
    db.categorias = db.categorias.filter((c) => c.id !== id)
      .sort((a, b) => a.ordem - b.ordem).map((c, i) => ({ ...c, ordem: i }));
    const before = db.itens.length;
    db.itens = db.itens.filter((item) => item.categoriaId !== id);
    return commit(db, 'categoria.excluida', `Excluiu a categoria "${target ? target.nome : id}" e ${before - db.itens.length} item(ns)`, autor);
  },

  reorderCategories: (db, { ids }, autor) => {
    db.categorias.forEach((c) => { c.ordem = ids.indexOf(c.id) >= 0 ? ids.indexOf(c.id) : ids.length + c.ordem; });
    db.categorias.sort((a, b) => a.ordem - b.ordem).forEach((c, i) => { c.ordem = i; });
    return commit(db, 'categoria.reordenada', 'Reordenou as categorias', autor);
  },

  saveItem: (db, { item }, autor) => {
    const nome = String(item.nome || '').trim();
    if (!nome) throw mockError('VALIDATION', 'Campo "nome" é obrigatório.');
    if (!isItemType(item.tipo)) throw mockError('VALIDATION', 'Campo "tipo" inválido.');
    if (!db.categorias.some((c) => c.id === item.categoriaId)) throw mockError('NOT_FOUND', 'Categoria não encontrada.');
    const calculo = validateCalc(item.tipo, item.calculo);
    const meses = normalizeMonths(item.meses, item.tipo, calculo);
    const index = db.itens.findIndex((existing) => existing.id === item.id);
    const fields = {
      categoriaId: item.categoriaId, nome, detalhe: item.detalhe || '', justificativa: item.justificativa || '', tipo: item.tipo, calculo, meses, atualizadoEm: now(),
    };
    if (index >= 0) {
      const current = db.itens[index];
      let next = { ...current, ...fields };
      if (current.categoriaId !== item.categoriaId) next.ordem = db.itens.filter((i) => i.categoriaId === item.categoriaId).length;
      if (current.status !== 'pendente' && (monthsChanged(current.meses, meses) || current.tipo !== item.tipo)) next = reopen(next);
      db.itens[index] = next;
    } else {
      db.itens.push({
        id: item.id || uuid(),
        ...fields,
        ordem: db.itens.filter((i) => i.categoriaId === item.categoriaId).length,
        status: 'pendente',
        motivoDecisao: '',
        decididoPor: '',
        decididoEm: '',
        criadoEm: now(),
      });
    }
    const total = formatMoney(meses.reduce((sum, m) => sum + m.valor, 0));
    return commit(db, index >= 0 ? 'item.editado' : 'item.criado', `${index >= 0 ? 'Editou' : 'Criou'} o item "${nome}" (${total}/ano)`, autor);
  },

  deleteItem: (db, { id }, autor) => {
    const target = db.itens.find((item) => item.id === id);
    db.itens = db.itens.filter((item) => item.id !== id);
    return commit(db, 'item.excluido', `Excluiu o item "${target ? target.nome : id}"`, autor);
  },

  reorderItems: (db, { categoriaId, ids }, autor) => {
    ids.forEach((id, position) => {
      const item = db.itens.find((entry) => entry.id === id);
      if (item) Object.assign(item, { categoriaId, ordem: position });
    });
    const groups = db.itens.reduce((acc, item) => {
      (acc[item.categoriaId] = acc[item.categoriaId] || []).push(item);
      return acc;
    }, {});
    Object.values(groups).forEach((group) => group.sort((a, b) => a.ordem - b.ordem).forEach((item, i) => { item.ordem = i; }));
    return commit(db, 'item.reordenado', 'Reordenou itens', autor);
  },

  updateItemMonths: (db, { itemId, meses }, autor) => {
    if (!db.config.permitirEdicaoPublica) throw mockError('FORBIDDEN', 'A edição de valores está desativada.');
    const index = db.itens.findIndex((item) => item.id === itemId);
    if (index < 0) throw mockError('NOT_FOUND', 'Item não encontrado.');
    const current = db.itens[index];
    const next = current.meses.map((m) => ({ ...m }));
    meses.forEach((patch) => {
      next[patch.index] = normalizeMonth(patch, current.tipo, current.calculo, patch.index);
    });
    let updated = { ...current, meses: next, atualizadoEm: now() };
    if (current.status !== 'pendente' && monthsChanged(current.meses, next)) updated = reopen(updated);
    db.itens[index] = updated;
    const total = formatMoney(roundMoney(next.reduce((sum, m) => sum + m.valor, 0)));
    return commit(db, 'item.valores', `Alterou valores de "${current.nome}" (${meses.length} mês(es)) → ${total}/ano`, autor);
  },

  setDecision: (db, { itemIds, status, motivo }, autor) => {
    const note = DECIDED.includes(status) ? String(motivo || '').trim().slice(0, 1000) : '';
    const names = [];
    db.itens = db.itens.map((item) => {
      if (!itemIds.includes(item.id)) return item;
      names.push(item.nome);
      if (status === 'pendente') return reopen(item);
      return {
        ...item, status, motivoDecisao: note, decididoPor: autor || '', decididoEm: now(),
      };
    });
    const verb = { aprovado: 'Aprovou', recusado: 'Recusou', pendente: 'Reabriu' }[status];
    const label = names.length === 1 ? `"${names[0]}"` : `${names.length} itens`;
    const suffix = note ? ` — ${status === 'recusado' ? 'motivo' : 'justificativa'}: ${note}` : '';
    return commit(db, `item.${status}`, `${verb} ${label}${suffix}`, autor);
  },

  updateConfig: (db, { config }, autor) => {
    Object.assign(db.config, {
      titulo: config.titulo, subtitulo: config.subtitulo, ano: config.ano, permitirEdicaoPublica: config.permitirEdicaoPublica === true,
    });
    return commit(db, 'config.editada', 'Atualizou as configurações do orçamento', autor);
  },

  getHistory: (db, { limit = 100 }) => [...db.historico].reverse().slice(0, limit),
};

const ADMIN_ACTIONS = new Set(['verifyAdmin', 'saveCategory', 'deleteCategory', 'reorderCategories', 'saveItem', 'deleteItem', 'reorderItems', 'updateConfig', 'getHistory']);

/**
 * Executa uma ação no banco simulado.
 * @param {string} action Ação.
 * @param {Object} payload Payload.
 * @param {{adminKey?: string, autor?: string}} options Opções.
 * @returns {Promise<*>} Resposta.
 */
const mockCall = async (action, payload, options) => {
  await new Promise((resolve) => { window.setTimeout(resolve, LATENCY_MS); });
  const handler = HANDLERS[action];
  if (!handler) throw mockError('BAD_REQUEST', 'Ação desconhecida.');
  if (ADMIN_ACTIONS.has(action) && options.adminKey !== DEMO_ADMIN_KEY) {
    throw mockError('UNAUTHORIZED', 'Chave de administrador inválida.');
  }
  const db = loadDb();
  return handler(db, payload, options.autor || (ADMIN_ACTIONS.has(action) ? 'Admin' : ''));
};

/**
 * Restaura o banco de demonstração para o seed.
 * @returns {void}
 */
const resetDemoDb = () => saveDb(buildSeedDb());

export { mockCall, resetDemoDb, DEMO_ADMIN_KEY };
