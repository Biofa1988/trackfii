import { describe, expect, it } from "vitest";
import {
  buildAlertsContext,
  buildGoalContext,
  buildMarketHighlights,
  buildSalesTaxSummary,
  concentrationBySegment,
  detectQueryIntents,
  matchMarketForQuery,
  monthlyChange,
  pct,
  shouldIncludeFacts,
  variationFlags,
} from "./assistant-context";

describe("pct", () => {
  it("returns the share of the total", () => {
    expect(pct(25, 200)).toBe(12.5);
    expect(pct(200, 200)).toBe(100);
  });

  it("returns 0 when there is no total", () => {
    expect(pct(10, 0)).toBe(0);
  });
});

describe("variationFlags", () => {
  it("is empty when the snapshot has no red flag", () => {
    expect(
      variationFlags({ dy_12m: 8, pvp: 1, vacancia: 5, liquidez_diaria: 1_000_000, ffo_yield: 9 }),
    ).toEqual([]);
  });

  it("flags a high DY as worth checking", () => {
    const flags = variationFlags({
      dy_12m: 18,
      pvp: 1,
      vacancia: 5,
      liquidez_diaria: 1_000_000,
      ffo_yield: 12,
    });
    expect(flags.join(" ")).toMatch(/DY 12m acima de 15%/);
  });

  it("flags weak FFO coverage without claiming a trend", () => {
    const flags = variationFlags({
      dy_12m: 12,
      pvp: 1,
      vacancia: 5,
      liquidez_diaria: 1_000_000,
      ffo_yield: 9,
    });
    expect(flags.join(" ")).toMatch(/Cobertura FFO\/DY abaixo de 1,00/);
  });

  it("flags P/VP premium and discount", () => {
    expect(
      variationFlags({ dy_12m: 8, pvp: 1.2, vacancia: 0, liquidez_diaria: 1e6, ffo_yield: 9 }).join(
        " ",
      ),
    ).toMatch(/prêmio/);
    expect(
      variationFlags({ dy_12m: 8, pvp: 0.7, vacancia: 0, liquidez_diaria: 1e6, ffo_yield: 9 }).join(
        " ",
      ),
    ).toMatch(/desconto/);
  });

  it("flags high vacancy and low liquidity", () => {
    const flags = variationFlags({
      dy_12m: 8,
      pvp: 1,
      vacancia: 12,
      liquidez_diaria: 150_000,
      ffo_yield: 9,
    });
    expect(flags.join(" ")).toMatch(/Vacância acima de 10%/);
    expect(flags.join(" ")).toMatch(/Liquidez diária abaixo de R\$ 200 mil/);
  });

  it("ignores missing indicators instead of guessing", () => {
    expect(
      variationFlags({
        dy_12m: null,
        pvp: null,
        vacancia: null,
        liquidez_diaria: null,
        ffo_yield: null,
      }),
    ).toEqual([]);
  });
});

describe("monthlyChange", () => {
  const months = ["2026-01", "2026-02", "2026-03", "2026-04", "2026-05", "2026-06", "2026-07"].map(
    (month, i) => ({
      month,
      total: (i + 1) * 100,
    }),
  );

  it("keeps only the last 6 months", () => {
    const out = monthlyChange(months);
    expect(out).toHaveLength(6);
    expect(out[0]!.month).toBe("2026-02");
  });

  it("compares each month with the previous one", () => {
    const out = monthlyChange(months);
    expect(out[0]!.variacao_vs_mes_anterior).toBeNull();
    expect(out[1]!.variacao_vs_mes_anterior).toBe(100);
    expect(out[1]!.variacao_pct_vs_mes_anterior).toBe(50);
  });
});

describe("concentrationBySegment", () => {
  it("groups by segment, sums value and sorts the biggest first", () => {
    const out = concentrationBySegment([
      { segmento: "Tijolo – Logística", valor: 600, investido: 500 },
      { segmento: "Papel – CRI / Recebíveis", valor: 300, investido: 280 },
      { segmento: "Tijolo – Logística", valor: 100, investido: 90 },
    ]);
    expect(out[0]!.segmento).toBe("Tijolo – Logística");
    expect(out[0]!.valor).toBe(700);
    expect(out[0]!.ativos).toBe(2);
    expect(out[0]!.pct_valor).toBe(70);
    expect(out[1]!.pct_valor).toBe(30);
  });

  it("puts funds without a segment under Não classificado", () => {
    const out = concentrationBySegment([{ segmento: null, valor: 100, investido: 100 }]);
    expect(out[0]!.segmento).toBe("Não classificado");
    expect(out[0]!.pct_valor).toBe(100);
  });

  it("does not divide by zero on an empty portfolio", () => {
    expect(concentrationBySegment([])).toEqual([]);
  });
});

describe("buildGoalContext", () => {
  it("computes goal progress, monthly gap and extra capital needed", () => {
    const out = buildGoalContext(1000, 800, 100_000);
    expect(out.progresso_pct).toBe(80);
    expect(out.faltam_por_mes).toBe(200);
    expect(out.capital_estimado_adicional).toBe(25_000);
    expect(out.atingiu_meta).toBe(false);
  });

  it("marks goal as reached when monthly income meets or exceeds target", () => {
    const out = buildGoalContext(500, 650, 80_000);
    expect(out.progresso_pct).toBe(100);
    expect(out.faltam_por_mes).toBe(0);
    expect(out.atingiu_meta).toBe(true);
  });
});

describe("buildAlertsContext", () => {
  it("flags threshold alerts triggered by the current market snapshot", () => {
    const market = new Map([
      ["HGLG11", { cotacao: 150, dy_12m: 9.5, pvp: 0.92 }],
      ["MXRF11", { cotacao: 10.2, dy_12m: 12, pvp: 1.04 }],
    ]);
    const out = buildAlertsContext(
      [
        { ticker: "hglg11", kind: "pvp", direction: "below", target_price: 0.95, active: true },
        { ticker: "MXRF11", kind: "price", direction: "below", target_price: 9.5, active: true },
        { ticker: "KNRI11", kind: "fact", direction: "above", target_price: 0, active: true },
        { ticker: "XPML11", kind: "price", direction: "below", target_price: 100, active: false },
      ],
      market,
    );
    expect(out.total_ativos).toBe(3);
    expect(out.disparados_no_snapshot).toBe(1);
    expect(out.itens[0]?.disparado_no_snapshot).toBe(true);
    expect(out.itens[1]?.disparado_no_snapshot).toBe(false);
    expect(out.itens[2]?.disparado_no_snapshot).toBeNull();
  });
});

describe("matchMarketForQuery and buildMarketHighlights", () => {
  const sample = [
    {
      ticker: "HGLG11",
      segmento: "Tijolo – Logística",
      cotacao: 155,
      dy_12m: 8.8,
      pvp: 0.96,
      liquidez_diaria: 4_000_000,
      vacancia: 6,
      ffo_yield: 9.2,
      score: 88,
    },
    {
      ticker: "XPLG11",
      segmento: "Tijolo – Logística",
      cotacao: 98,
      dy_12m: 9.5,
      pvp: 0.87,
      liquidez_diaria: 2_500_000,
      vacancia: 4,
      ffo_yield: 9.8,
      score: 91,
    },
    {
      ticker: "MXRF11",
      segmento: "Papel – CRI / Recebíveis",
      cotacao: 10.1,
      dy_12m: 12.1,
      pvp: 1.02,
      liquidez_diaria: 10_000_000,
      vacancia: 0,
      ffo_yield: 12.4,
      score: 84,
    },
    {
      ticker: "TINY11",
      segmento: "Tijolo – Logística",
      cotacao: 50,
      dy_12m: 11,
      pvp: 0.65,
      liquidez_diaria: 20_000,
      vacancia: 15,
      ffo_yield: 8,
      score: 40,
    },
  ];

  it("filters liquid funds matching segment and discount keywords", () => {
    const res = matchMarketForQuery(sample, "Quais FIIs de logística descontados?", 5);
    expect(res.filtros_detectados).toEqual(["Logística", "P/VP descontado"]);
    expect(res.fiis.map((f) => f.ticker)).toEqual(["XPLG11", "HGLG11"]);
  });

  it("returns empty filters when the question is not about market discovery", () => {
    expect(matchMarketForQuery(sample, "Qual meu preço médio?", 5)).toEqual({
      filtros_detectados: [],
      fiis: [],
    });
  });

  it("builds category highlights excluding illiquid funds", () => {
    const h = buildMarketHighlights(sample);
    expect(h.melhores_por_segmento.length).toBeGreaterThanOrEqual(2);
    expect(h.maiores_descontos_pvp.map((x) => x.ticker)).toEqual(["XPLG11"]);
    expect(h.maiores_dy_liquidos[0]?.ticker).toBe("MXRF11");
  });
});

describe("buildSalesTaxSummary", () => {
  it("carries losses forward and computes 20% FII tax only on net profits", () => {
    const out = buildSalesTaxSummary(
      [
        {
          ticker: "HGLG11",
          kind: "buy",
          quantity: 10,
          price: 150,
          fees: 0,
          trade_date: "2026-01-10",
        },
        {
          ticker: "HGLG11",
          kind: "sell",
          quantity: 5,
          price: 130,
          fees: 0,
          trade_date: "2026-02-10",
        },
        {
          ticker: "HGLG11",
          kind: "sell",
          quantity: 5,
          price: 180,
          fees: 0,
          trade_date: "2026-03-10",
        },
      ],
      2026,
    );
    // Feb loss: -100; Mar profit: +150 -> net after carry-forward: +50 -> tax: 10
    expect(out.prejuizos_no_ano).toBe(100);
    expect(out.lucros_no_ano).toBe(150);
    expect(out.ir_estimado_no_ano_20pct).toBe(10);
    expect(out.prejuizo_acumulado_a_compensar).toBe(0);
    expect(out.meses_com_venda_no_ano).toHaveLength(2);
  });
});

describe("shouldIncludeFacts", () => {
  it("detects questions about facts, moves, risks and monthly diagnosis", () => {
    expect(shouldIncludeFacts("Teve algum fato relevante?")).toBe(true);
    expect(shouldIncludeFacts("Por que KNRI11 caiu?")).toBe(true);
    expect(shouldIncludeFacts("Faça um diagnóstico mensal")).toBe(true);
    expect(shouldIncludeFacts("Qual meu preço médio em MXRF11?")).toBe(false);
  });
});

describe("detectQueryIntents", () => {
  it("keeps simple questions lean instead of attaching every heavy block", () => {
    const intents = detectQueryIntents("Qual meu preço médio em MXRF11?");
    expect(intents.diagnosis).toBe(false);
    expect(intents.market).toBe(false);
    expect(intents.tax).toBe(false);
    expect(intents.facts).toBe(false);
    expect(intents.alerts).toBe(false);
    expect(intents.goal).toBe(false);
  });

  it("enables specific blocks when the question asks for them", () => {
    expect(detectQueryIntents("Quanto devo de DARF pelas vendas?").tax).toBe(true);
    expect(detectQueryIntents("Quais FIIs de logística estão descontados?").market).toBe(true);
    expect(detectQueryIntents("Algum alerta disparou?").alerts).toBe(true);
    expect(detectQueryIntents("Quanto falta para a minha meta?").goal).toBe(true);
  });

  it("enables all blocks for a full monthly diagnosis", () => {
    const intents = detectQueryIntents("Faça um diagnóstico mensal da minha carteira");
    expect(intents.diagnosis).toBe(true);
    expect(intents.market).toBe(true);
    expect(intents.incomeHistory).toBe(true);
    expect(intents.tax).toBe(true);
    expect(intents.facts).toBe(true);
    expect(intents.alerts).toBe(true);
    expect(intents.goal).toBe(true);
  });
});
