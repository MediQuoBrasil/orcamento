/**
 * @fileoverview Dados iniciais do modo demonstração (espelho de backend/11_Seed.gs).
 */

/**
 * @typedef {Object} SeedDriver
 * @property {string} nome
 * @property {number} unitario Valor por unidade.
 * @property {number[]} qtd Quantidade de cada mês.
 */

/**
 * @typedef {Object} SeedProfessional
 * @property {string} nome
 * @property {number[]} horas Horas semanais de cada mês.
 */

/**
 * @typedef {Object} SeedItem
 * @property {string} nome
 * @property {string} detalhe
 * @property {'fixo'|'headcount'|'hora'|'progressao'|'percentual'|'plantao'} tipo
 * @property {number[]} [valores] Valores mensais (fixo).
 * @property {number[]} [hc] Headcount de cada mês (headcount).
 * @property {number[]} [unitario] Valor unitário de cada mês (headcount).
 * @property {number} [valorAtual] Valor da hora vigente hoje (hora).
 * @property {number} [valorNovo] Valor da hora após o reajuste (hora).
 * @property {number} [semanasMes] Semanas por mês (hora).
 * @property {SeedProfessional[]} [profissionais] Profissionais e horas semanais de cada mês (hora).
 * @property {number} [base] Valor base mensal (progressao).
 * @property {SeedDriver[]} [progressoes] Progressões (progressao).
 * @property {number} [ano] Ano do calendário das vigências (plantao).
 * @property {number} [inicioVigencia] Dia de início da vigência (plantao).
 * @property {number} [valorHora] Valor da hora de plantão e SOS (plantao).
 * @property {number} [adicionalPct] Adicional de Natal/Ano Novo em % (plantao).
 * @property {{data: string, nome: string}[]} [feriados] Feriados (plantao).
 * @property {{nome: string, inicio: number, fim: number, dias: number[]}[]} [plantoes] Plantões e
 *   plantonistas de Seg a Dom/Feriado, iguais em todos os meses (plantao).
 * @property {number[]} [sos] Horas de SOS de cada mês (plantao).
 * @property {number[]} [adicional] Horas com adicional de Natal/Ano Novo de cada mês (plantao).
 */

/**
 * @typedef {Object} SeedCategory
 * @property {string} nome
 * @property {string} descricao
 * @property {number} cor
 * @property {SeedItem[]} itens
 */

/** @type {ReadonlyArray<SeedCategory>} */
const SEED_DATA = Object.freeze([
  {
    "nome": "Prestação de serviço PJ",
    "descricao": "Prestadores do app por frente assistencial",
    "cor": 1,
    "itens": [
      {
        "nome": "Psicologia",
        "detalhe": "Prestadores PJ",
        "tipo": "fixo",
        "valores": [
          66989.91,
          69694.37,
          72479.58,
          76215.98,
          80651.4,
          85844.54,
          91882.22,
          98797.32,
          106321.75,
          114175.0,
          121902.62,
          128627.68
        ]
      },
      {
        "nome": "Nutrição",
        "detalhe": "Prestadores PJ",
        "tipo": "fixo",
        "valores": [
          13665.78,
          14217.49,
          14785.66,
          15547.88,
          16452.7,
          17512.08,
          18743.76,
          20154.42,
          21689.39,
          23291.43,
          24867.85,
          26239.74
        ]
      },
      {
        "nome": "Educador Físico",
        "detalhe": "Treinadores · prestadores PJ",
        "tipo": "fixo",
        "valores": [
          6463.4,
          6724.33,
          6993.06,
          7353.56,
          7781.5,
          8282.55,
          8865.09,
          9532.28,
          10258.26,
          11015.96,
          11761.55,
          12410.4
        ]
      },
      {
        "nome": "Veterinária",
        "detalhe": "Prestadores PJ",
        "tipo": "fixo",
        "valores": [
          2514.77,
          2616.29,
          2720.85,
          2861.11,
          3027.61,
          3222.56,
          3449.21,
          3708.8,
          3991.27,
          4286.07,
          4576.17,
          4828.62
        ]
      },
      {
        "nome": "Dermatologia",
        "detalhe": "Prestadores PJ",
        "tipo": "fixo",
        "valores": [
          4819.97,
          5014.56,
          5214.96,
          5483.8,
          5802.93,
          6176.58,
          6610.99,
          7108.54,
          7649.93,
          8214.98,
          8770.98,
          9254.86
        ]
      },
      {
        "nome": "Ginecologia",
        "detalhe": "Prestadores PJ",
        "tipo": "fixo",
        "valores": [
          2029.46,
          2111.39,
          2195.77,
          2308.97,
          2443.34,
          2600.66,
          2783.58,
          2993.07,
          3221.02,
          3458.94,
          3693.05,
          3896.78
        ]
      },
      {
        "nome": "Clínica Geral",
        "detalhe": "Plantões PJ · escala do Portal da Transparência (353 h/semana)",
        "tipo": "plantao",
        "ano": 2027,
        "inicioVigencia": 21,
        "valorHora": 100,
        "adicionalPct": 50,
        "feriados": [
          { "data": "2026-12-24", "nome": "Véspera de Natal" },
          { "data": "2026-12-25", "nome": "Natal" },
          { "data": "2026-12-31", "nome": "Véspera de ano novo" },
          { "data": "2027-01-01", "nome": "Confraternização universal" },
          { "data": "2027-02-16", "nome": "Carnaval" },
          { "data": "2027-02-17", "nome": "Carnaval" },
          { "data": "2027-02-18", "nome": "Cinzas" },
          { "data": "2027-04-03", "nome": "Paixão de Cristo" },
          { "data": "2027-04-20", "nome": "Ponto facultativo" },
          { "data": "2027-04-21", "nome": "Tiradentes" },
          { "data": "2027-05-01", "nome": "Dia mundial do trabalho" },
          { "data": "2027-06-04", "nome": "Corpus Christi" },
          { "data": "2027-06-05", "nome": "Ponto facultativo" },
          { "data": "2027-09-07", "nome": "Independência" },
          { "data": "2027-10-12", "nome": "Nossa Senhora Aparecida" },
          { "data": "2027-10-28", "nome": "Dia do servidor público" },
          { "data": "2027-11-02", "nome": "Finados" },
          { "data": "2027-11-15", "nome": "Proclamação da República" },
          { "data": "2027-11-20", "nome": "Consciência negra" },
          { "data": "2027-12-24", "nome": "Véspera de Natal" },
          { "data": "2027-12-25", "nome": "Natal" },
          { "data": "2027-12-31", "nome": "Véspera de ano novo" }
        ],
        "plantoes": [
          { "nome": "Cássio", "inicio": 7, "fim": 13, "dias": [1, 1, 1, 0, 0, 0, 0] },
          { "nome": "João Leonardo/Isabella", "inicio": 8, "fim": 20, "dias": [1, 1, 1, 1, 1, 0, 0] },
          { "nome": "Alfafin", "inicio": 7, "fim": 19, "dias": [1, 1, 0, 1, 0, 0, 0] },
          { "nome": "Alfafin", "inicio": 7, "fim": 10, "dias": [0, 0, 1, 0, 0, 0, 0] },
          { "nome": "Alfafin", "inicio": 13, "fim": 19, "dias": [0, 0, 1, 0, 0, 0, 0] },
          { "nome": "Alfafin", "inicio": 7, "fim": 13, "dias": [0, 0, 0, 0, 1, 0, 0] },
          { "nome": "Natália", "inicio": 14, "fim": 18, "dias": [1, 0, 0, 0, 0, 0, 0] },
          { "nome": "Variável/time Leandro", "inicio": 6, "fim": 7, "dias": [1, 1, 0, 0, 0, 0, 0] },
          { "nome": "Variável/time Leandro", "inicio": 7, "fim": 14, "dias": [1, 0, 0, 0, 0, 0, 0] },
          { "nome": "Variável/time Leandro", "inicio": 7, "fim": 19, "dias": [0, 1, 0, 1, 1, 2, 2] },
          { "nome": "Variável/time Leandro", "inicio": 10, "fim": 19, "dias": [0, 0, 1, 0, 0, 0, 0] },
          { "nome": "Variável/time Leandro", "inicio": 13, "fim": 19, "dias": [1, 1, 0, 0, 1, 0, 0] },
          { "nome": "Variável/time Leandro", "inicio": 18, "fim": 19, "dias": [1, 0, 0, 0, 0, 0, 0] },
          { "nome": "Variável/time Leandro", "inicio": 19, "fim": 22, "dias": [1, 1, 1, 1, 1, 0, 0] },
          { "nome": "Variável/time Leandro", "inicio": 19, "fim": 7, "dias": [1, 1, 1, 1, 1, 1, 1] }
        ],
        "sos": [20, 20, 20, 20, 20, 20, 20, 20, 20, 20, 20, 20],
        "adicional": [24, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0]
      }
    ]
  },
  {
    "nome": "Mensalidades e assinaturas",
    "descricao": "Ferramentas, licenças e conselhos de classe",
    "cor": 2,
    "itens": [
      {
        "nome": "Mfit",
        "detalhe": "Assinatura mensal",
        "tipo": "fixo",
        "valores": [
          39.9,
          39.9,
          39.9,
          39.9,
          39.9,
          39.9,
          39.9,
          39.9,
          39.9,
          39.9,
          39.9,
          39.9
        ]
      },
      {
        "nome": "AgendaZap",
        "detalhe": "Mensalidade base + profissional adicional + serviço",
        "tipo": "progressao",
        "base": 314,
        "progressoes": [
          {
            "nome": "Profissional adicional",
            "unitario": 4.7,
            "qtd": [
              3,
              6,
              9,
              12,
              15,
              18,
              21,
              24,
              27,
              30,
              33,
              36
            ]
          },
          {
            "nome": "Serviço",
            "unitario": 0.3,
            "qtd": [
              0,
              0,
              0,
              0,
              0,
              0,
              0,
              0,
              0,
              0,
              0,
              0
            ]
          }
        ]
      },
      {
        "nome": "Google Workspace",
        "detalhe": "Licença por usuário",
        "tipo": "headcount",
        "hc": [
          3,
          3,
          3,
          3,
          3,
          3,
          3,
          3,
          3,
          3,
          3,
          3
        ],
        "unitario": [
          50.39,
          50.39,
          50.39,
          50.39,
          50.39,
          50.39,
          50.39,
          50.39,
          50.39,
          50.39,
          50.39,
          50.39
        ]
      },
      {
        "nome": "Wellhub",
        "detalhe": "Benefício por colaborador",
        "tipo": "headcount",
        "hc": [
          5,
          5,
          5,
          5,
          5,
          5,
          5,
          5,
          5,
          5,
          5,
          5
        ],
        "unitario": [
          6.99,
          6.99,
          6.99,
          6.99,
          6.99,
          6.99,
          6.99,
          6.99,
          6.99,
          6.99,
          6.99,
          6.99
        ]
      },
      {
        "nome": "CRM-MG",
        "detalhe": "Anuidade (mês estimado)",
        "tipo": "fixo",
        "valores": [
          0,
          0,
          2844,
          0,
          0,
          0,
          0,
          0,
          0,
          0,
          0,
          0
        ]
      },
      {
        "nome": "CRP-MG",
        "detalhe": "Anuidade (mês estimado)",
        "tipo": "fixo",
        "valores": [
          0,
          0,
          794.82,
          0,
          0,
          0,
          0,
          0,
          0,
          0,
          0,
          0
        ]
      },
      {
        "nome": "CRN-MG",
        "detalhe": "Anuidade (mês estimado)",
        "tipo": "fixo",
        "valores": [
          0,
          0,
          2068.6,
          0,
          0,
          0,
          0,
          0,
          0,
          0,
          0,
          0
        ]
      },
      {
        "nome": "CRMV-MG",
        "detalhe": "Anuidade (mês estimado)",
        "tipo": "fixo",
        "valores": [
          0,
          0,
          2792,
          0,
          0,
          0,
          0,
          0,
          0,
          0,
          0,
          0
        ]
      },
      {
        "nome": "CREF-MG",
        "detalhe": "Anuidade (mês estimado)",
        "tipo": "fixo",
        "valores": [
          0,
          0,
          941.8,
          0,
          0,
          0,
          0,
          0,
          0,
          0,
          0,
          0
        ]
      }
    ]
  },
  {
    "nome": "Gestão",
    "descricao": "Gestão do setor, escalas e responsabilidade técnica",
    "cor": 3,
    "itens": [
      {
        "nome": "Head assistencial",
        "detalhe": "Gestão do setor",
        "tipo": "fixo",
        "valores": [
          12000,
          12000,
          12000,
          12000,
          12000,
          12000,
          12000,
          12000,
          12000,
          12000,
          12000,
          12000
        ]
      },
      {
        "nome": "Aumento valor hora da gestão p/ R$ 35",
        "detalhe": "Aumento de R$ 30 hora para R$ 35 hora apenas dos profissionais de saúde da gestão (Alicia, Gabriela, Ivan, Thamyres e Natália).",
        "tipo": "hora",
        "valorAtual": 30,
        "valorNovo": 35,
        "semanasMes": 4,
        "profissionais": [
          {
            "nome": "Thamyres",
            "horas": [
              37,
              37,
              37,
              37,
              37,
              37,
              37,
              37,
              37,
              37,
              37,
              37
            ]
          },
          {
            "nome": "Ivan",
            "horas": [
              13,
              13,
              13,
              13,
              13,
              13,
              13,
              13,
              13,
              13,
              13,
              13
            ]
          },
          {
            "nome": "Natalia",
            "horas": [
              15,
              15,
              15,
              15,
              15,
              15,
              15,
              15,
              15,
              15,
              15,
              15
            ]
          },
          {
            "nome": "Alicia",
            "horas": [
              23.5,
              23.5,
              23.5,
              23.5,
              23.5,
              23.5,
              23.5,
              23.5,
              23.5,
              23.5,
              23.5,
              23.5
            ]
          },
          {
            "nome": "Gabriela",
            "horas": [
              15,
              15,
              15,
              15,
              15,
              15,
              15,
              15,
              15,
              15,
              15,
              15
            ]
          }
        ]
      },
      {
        "nome": "Responsáveis técnicos",
        "detalhe": "RT",
        "tipo": "fixo",
        "valores": [
          2350,
          2350,
          2350,
          2350,
          2350,
          2350,
          2350,
          2350,
          2350,
          2350,
          2350,
          2350
        ]
      }
    ]
  }
]);

export default SEED_DATA;
