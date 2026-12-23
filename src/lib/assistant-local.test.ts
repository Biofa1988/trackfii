import { describe, expect, it } from "vitest";
import { buildLocalFallbackAnswer, type LocalAssistantData } from "./assistant-local";

function makeData(): LocalAssistantData {
  return {
    data_hoje: "2026-12-23",
    carteira_resumo: {
      quantidade_ativos: 2,
      valor_atual_aprox_total: 15000,
      investido_total: 12000,
      resultado_nao_realizado: 3000,
      resultado_nao_realizado_pct: 25,
      retorno_total_com_proventos_12m: 4200,
      retorno_total_pct_12m: 35,
      yield_on_cost_12m_pct: 9.5,
    },
    renda_estimada: {
      fonte: "proventos pagos pelos fundos (histórico público aplicado à posição atual)",
      media_mensal_3m: 95,
      total_12m: 1140,
      observacao: "Estimativa baseada no histórico público.",
    },
    concentracao_por_segmento: [
      {
        segmento: "Tijolo – Logística",
        valor: 9000,
        investido: 7000,
        ativos: 1,
        pct_valor: 60,
        pct_investido: 58.33,
      },
      {
        segmento: "Papel – CRI / Recebíveis",
        valor: 6000,
        investido: 5000,
        ativos: 1,
        pct_valor: 40,
        pct_investido: 41.67,
      },
    ],
    carteira: [
      {
        ticker: "HGLG11",
        cotas: 50,
        preco_medio: 140,
        cotacao_ref: 180,
        investido: 7000,
        valor_atual_aprox: 9000,
        peso_pct: 60,
        resultado_cotacao: 2000,
        resultado_cotacao_pct: 28.57,
        retorno_total_com_proventos_12m: 2500,
        retorno_total_pct_12m: 35.71,
        yield_on_cost_12m_pct: 8.5,
        dy_na_cotacao_pct: 6.61,
        provento_por_cota_12m: 11.9,
        preco_teto_dy8: 148.75,
        status_teto_dy8: "caro",
        preco_teto_dy10: 119,
        status_teto_dy10: "caro",
        segmento_usuario: "Tijolo – Logística",
        proventos_recebidos_12m: 500,
        proventos_pagos_pelo_fundo_12m: 595,
      },
      {
        ticker: "MXRF11",
        cotas: 600,
        preco_medio: 8.33,
        cotacao_ref: 10,
        investido: 5000,
        valor_atual_aprox: 6000,
        peso_pct: 40,
        resultado_cotacao: 1000,
        resultado_cotacao_pct: 20,
        retorno_total_com_proventos_12m: 1700,
        retorno_total_pct_12m: 34,
        yield_on_cost_12m_pct: 10.8,
        dy_na_cotacao_pct: 12,
        provento_por_cota_12m: 1.2,
        preco_teto_dy8: 15,
        status_teto_dy8: "barato",
        preco_teto_dy10: 12,
        status_teto_dy10: "barato",
        segmento_usuario: "Papel – CRI / Recebíveis",
        proventos_recebidos_12m: 640,
        proventos_pagos_pelo_fundo_12m: 720,
      },
    ],
    indicadores_fiis_citados_ou_na_carteira: [
      {
        ticker: "HGLG11",
        segmento: "Tijolo – Logística",
        cotacao: 180,
        dy_12m: 6.61,
        pvp: 0.95,
        liquidez_diaria: 3_000_000,
        vacancia: 5,
        score: 88,
      },
    ],
    fontes_e_limitacoes: {
      carteira_transacoes_ativos: "Supabase (RLS do usuário autenticado)",
      indicadores_mercado: "Fundamentus (atualizado em 2026-12-23, atraso até ~1 dia útil)",
      score_trackfii: "Indicador quantitativo interno; não é recomendação de compra/venda",
    },
  };
}

describe("buildLocalFallbackAnswer", () => {
  it("builds a deterministic portfolio summary without any optional block", () => {
    const data = makeData();
    const answer = buildLocalFallbackAnswer(data, "Qual meu preço médio?");
    expect(answer).toBe(buildLocalFallbackAnswer(data, "Qual meu preço médio?"));
    expect(answer).toContain("Resumo automático");
    expect(answer).toContain("## Resumo da carteira (23/12/2026)");
    expect(answer).toContain("15.000,00");
    expect(answer).toContain("12.000,00");
    expect(answer).toContain("+25,00%");
    expect(answer).toContain("9,50%");
    expect(answer).toContain("## Posições");
    expect(answer).toContain("| HGLG11 |");
    expect(answer).toContain("abaixo do teto");
    expect(answer).toContain("## Concentração por segmento");
    expect(answer).toContain("Atenção: maior concentração em Tijolo – Logística");
    expect(answer).toContain("## Indicadores dos fundos citados e da carteira");
    expect(answer).toContain("## Fontes e limitações");
    expect(answer).toContain("Carteira e transações");
    expect(answer).toContain("não constituem recomendação de investimento");
  });

  it("handles an empty portfolio without positions or concentration", () => {
    const data = makeData();
    data.carteira = [];
    data.concentracao_por_segmento = [];
    data.indicadores_fiis_citados_ou_na_carteira = [];
    data.carteira_resumo = {
      ...data.carteira_resumo,
      quantidade_ativos: 0,
      valor_atual_aprox_total: 0,
      investido_total: 0,
      resultado_nao_realizado: 0,
      resultado_nao_realizado_pct: 0,
      retorno_total_com_proventos_12m: 0,
      retorno_total_pct_12m: 0,
      yield_on_cost_12m_pct: 0,
    };
    const answer = buildLocalFallbackAnswer(data, "Como está minha carteira?");
    expect(answer).toContain("Nenhum ativo na carteira");
    expect(answer).not.toContain("## Posições");
    expect(answer).not.toContain("## Concentração por segmento");
  });

  it("shows the income goal block only when the context includes it", () => {
    const data = makeData();
    data.meta_de_renda = {
      meta_renda_mensal: 1000,
      renda_mensal_estimada: 400,
      progresso_pct: 40,
      faltam_por_mes: 600,
      capital_estimado_adicional: 80_000,
      atingiu_meta: false,
    };
    const answer = buildLocalFallbackAnswer(data, "Quanto falta para a minha meta?");
    expect(answer).toContain("## Meta de renda");
    expect(answer).toContain("40,0%");
    expect(answer).toContain("600,00");
    expect(answer).toContain("80.000,00");
  });

  it("lists upcoming announced and estimated dividends with the difference explained", () => {
    const data = makeData();
    data.proventos_a_receber = {
      anunciados_total: 120.5,
      anunciados: [
        {
          ticker: "HGLG11",
          data_com: "2026-12-20",
          data_pagamento: "2026-12-30",
          por_cota: 1.1,
          cotas_na_data_com: 50,
          valor_total: 55,
        },
      ],
      estimados_total: 240,
      estimados: [
        {
          ticker: "MXRF11",
          data_com_estimada: "2027-01-10",
          data_pagamento_estimada: "2027-01-20",
          por_cota_estimado: 0.1,
          cotas: 600,
          valor_estimado: 60,
        },
      ],
    };
    data.proventos_recebidos_12m_total = 1140;
    const answer = buildLocalFallbackAnswer(data, "Quais proventos tenho a receber?");
    expect(answer).toContain("## Proventos a receber");
    expect(answer).toContain("Anunciados");
    expect(answer).toContain("30/12/2026");
    expect(answer).toContain("20/01/2027");
    expect(answer).toContain("Anunciados são pagamentos comunicados pelo fundo");
    expect(answer).toContain("Proventos registrados manualmente nos últimos 12 meses");
    expect(answer).toContain("1.140,00");
  });

  it("summarizes alerts, taxes, market filters, highlights and facts", () => {
    const data = makeData();
    data.alertas = {
      total_ativos: 2,
      disparados_no_snapshot: 1,
      itens: [
        {
          ticker: "HGLG11",
          tipo: "price",
          direcao: "below",
          alvo: 150,
          disparado_no_snapshot: false,
          valor_atual_snapshot: 180,
        },
        {
          ticker: "MXRF11",
          tipo: "pvp",
          direcao: "below",
          alvo: 1.05,
          disparado_no_snapshot: true,
          valor_atual_snapshot: 1.02,
        },
      ],
    };
    data.imposto_e_vendas = {
      ano_referencia: 2026,
      lucro_realizado_acumulado_total: 500,
      vendas_no_ano: 2,
      lucros_no_ano: 500,
      prejuizos_no_ano: 100,
      ir_estimado_no_ano_20pct: 80,
      prejuizo_acumulado_a_compensar: 0,
      observacao: "Cálculo estimado; confirme com contador.",
    };
    data.fiis_filtrados_pela_pergunta = {
      filtros_detectados: ["Logística", "P/VP descontado"],
      fiis: [
        {
          ticker: "XPLG11",
          segmento: "Tijolo – Logística",
          cotacao: 98,
          dy_12m: 9.5,
          pvp: 0.87,
          liquidez_diaria: 2_500_000,
          vacancia: 4,
          score: 91,
        },
      ],
    };
    data.destaques_mercado = {
      melhores_por_segmento: [
        {
          segmento: "Tijolo – Logística",
          fundos: [
            {
              ticker: "XPLG11",
              segmento: "Tijolo – Logística",
              cotacao: 98,
              dy_12m: 9.5,
              pvp: 0.87,
              vacancia: 4,
              liquidez_diaria: 2_500_000,
              score: 91,
            },
          ],
        },
      ],
      maiores_descontos_pvp: [
        {
          ticker: "XPLG11",
          segmento: "Tijolo – Logística",
          cotacao: 98,
          dy_12m: 9.5,
          pvp: 0.87,
          vacancia: 4,
          liquidez_diaria: 2_500_000,
          score: 91,
        },
      ],
      maiores_dy_liquidos: [],
    };
    data.top10_radar_trackfii = [
      {
        ticker: "XPLG11",
        segmento: "Tijolo – Logística",
        cotacao: 98,
        dy_12m: 9.5,
        pvp: 0.87,
        vacancia: 4,
        liquidez_diaria: 2_500_000,
        score: 91,
      },
    ];
    data.fatos_relevantes_recentes = [
      {
        ticker: "HGLG11",
        data: "2026-12-15",
        tipo: "Fato relevante",
        url: "https://fnet.bmfbovespa.com.br/doc.pdf",
      },
      {
        ticker: null,
        data: "2026-12-16",
        tipo: "Comunicado",
        url: "javascript:alert(1)",
      },
    ];

    const answer = buildLocalFallbackAnswer(
      data,
      "Faça um diagnóstico mensal com fatos e impostos",
    );
    expect(answer).toContain("## Alertas");
    expect(answer).toContain("MXRF11");
    expect(answer).toContain("disparado");
    expect(answer).toContain("## Imposto e vendas (2026)");
    expect(answer).toContain("80,00");
    expect(answer).toContain("## FIIs filtrados pela pergunta (Logística, P/VP descontado)");
    expect(answer).toContain("| XPLG11 |");
    expect(answer).toContain("## Destaques do mercado");
    expect(answer).toContain("Maiores descontos em P/VP");
    expect(answer).toContain("## Top Radar TrackFii");
    expect(answer).toContain("## Fatos relevantes recentes");
    expect(answer).toContain("15/12/2026");
    expect(answer).toContain("[link](https://fnet.bmfbovespa.com.br/doc.pdf)");
    expect(answer).not.toContain("javascript:alert");
  });

  it("includes a mentioned position even when it is outside the top holdings", () => {
    const data = makeData();
    const base = data.carteira[0]!;
    data.carteira = Array.from({ length: 12 }, (_, index) => ({
      ...base,
      ticker: `FII${String(index + 1).padStart(2, "0")}11`,
      valor_atual_aprox: 1000 - index * 10,
    }));
    data.carteira[11] = { ...data.carteira[11]!, ticker: "ZZZZ11" };
    data.comparacao_solicitada = { tickers_mencionados: ["ZZZZ11"] };
    const answer = buildLocalFallbackAnswer(data, "Compare com ZZZZ11");
    expect(answer).toContain("| ZZZZ11 |");
  });
});
