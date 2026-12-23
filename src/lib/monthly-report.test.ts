import { describe, expect, it } from "vitest";
import {
  buildMonthlyReport,
  fullMonthLabel,
  reportFileName,
  type MonthlyReportInput,
} from "./monthly-report";

function makeInput(overrides: Partial<MonthlyReportInput> = {}): MonthlyReportInput {
  const base: MonthlyReportInput = {
    generatedAt: "2026-12-23T15:00:00.000Z",
    referenceMonth: "2026-12",
    goal: 1000,
    positions: [
      {
        ticker: "HGLG11",
        segment: "Tijolo – Logística",
        quantity: 50,
        avgPrice: 140,
        price: 180,
        priceSource: "live",
        marketValue: 9000,
        invested: 7000,
        gain: 2000,
        gainPct: 0.2857,
        dividends12m: 500,
        fundDividends12m: 595,
        totalGain: 2500,
        totalGainPct: 0.3571,
      },
      {
        ticker: "MXRF11",
        segment: "Papel – CRI / Recebíveis",
        quantity: 600,
        avgPrice: 8.33,
        price: 10,
        priceSource: "delayed",
        marketValue: 6000,
        invested: 5000,
        gain: 1000,
        gainPct: 0.2,
        dividends12m: 640,
        fundDividends12m: 720,
        totalGain: 1700,
        totalGainPct: 0.34,
      },
    ],
    totals: {
      patrimony: 15000,
      invested: 12000,
      gain: 3000,
      gainPct: 0.25,
      income12m: 1140,
      monthlyIncome: 95,
      yieldOnCost: 0.095,
      dividendsReceived: 1140,
      totalGain: 4200,
      totalGainPct: 0.35,
    },
    income: {
      monthlyIncome: 95,
      income12m: 1140,
      yieldOnCost: 0.095,
      source: "fund",
      months: [
        { month: "2026-01", label: "jan/26", total: 90 },
        { month: "2026-02", label: "fev/26", total: 92 },
        { month: "2026-03", label: "mar/26", total: 88 },
        { month: "2026-04", label: "abr/26", total: 80 },
        { month: "2026-05", label: "mai/26", total: 82 },
        { month: "2026-06", label: "jun/26", total: 84 },
        { month: "2026-07", label: "jul/26", total: 86 },
        { month: "2026-08", label: "ago/26", total: 88 },
        { month: "2026-09", label: "set/26", total: 90 },
        { month: "2026-10", label: "out/26", total: 92 },
        { month: "2026-11", label: "nov/26", total: 93 },
        { month: "2026-12", label: "dez/26", total: 100 },
      ],
    },
    history: [
      { month: "2026-01", marketValue: 12000, invested: 10000, covered: 2, total: 2 },
      { month: "2026-06", marketValue: 13000, invested: 11000, covered: 2, total: 2 },
      { month: "2026-11", marketValue: 14000, invested: 12000, covered: 2, total: 2 },
      { month: "2026-12", marketValue: 15000, invested: 12000, covered: 2, total: 2 },
    ],
    transactions: [
      {
        ticker: "HGLG11",
        kind: "buy",
        quantity: 10,
        price: 170,
        fees: 2,
        trade_date: "2026-12-05",
      },
      {
        ticker: "MXRF11",
        kind: "sell",
        quantity: 100,
        price: 10.5,
        fees: 1.5,
        trade_date: "2026-12-10",
      },
      {
        ticker: "HGLG11",
        kind: "buy",
        quantity: 5,
        price: 150,
        fees: 0,
        trade_date: "2026-11-15",
      },
    ],
    dividends: [
      { ticker: "HGLG11", amount: 55, pay_date: "2026-12-20" },
      { ticker: "MXRF11", amount: 45, pay_date: "2026-12-22" },
      { ticker: "HGLG11", amount: 50, pay_date: "2026-11-20" },
    ],
    alerts: [
      { ticker: "HGLG11", kind: "price", active: true },
      { ticker: "MXRF11", kind: "pvp", active: false },
    ],
    triggeredAlerts: [],
    quotes: {
      marketOpen: true,
      updatedAt: 1766500000000,
      warning: null,
      errors: [],
      sources: { b3: 1, yahoo: 1 },
    },
  };
  return { ...base, ...overrides };
}

describe("monthly report metadata", () => {
  it("labels months and builds a stable PDF filename", () => {
    expect(fullMonthLabel("2026-12")).toBe("dezembro/2026");
    expect(fullMonthLabel("2027-01")).toBe("janeiro/2027");
    expect(reportFileName("2026-12")).toBe("trackfii-relatorio-mensal-2026-12.pdf");
  });
});

describe("buildMonthlyReport", () => {
  it("builds a complete report from the portfolio, income, history and transactions", () => {
    const report = buildMonthlyReport(makeInput());

    expect(report.referenceMonth).toBe("2026-12");
    expect(report.monthLabel).toBe("dezembro/2026");
    expect(report.monthShortLabel).toBe("dez/26");
    expect(report.filename).toBe("trackfii-relatorio-mensal-2026-12.pdf");
    expect(report.generatedAtLabel).toContain("23/12/2026");

    expect(report.patrimony).toMatchObject({
      value: 15000,
      invested: 12000,
      unrealizedGain: 3000,
      unrealizedPct: 0.25,
      totalReturn: 4200,
      totalReturnPct: 0.35,
      dividendsReceived: 1140,
      positionsCount: 2,
      monthChange: 1000,
      monthChangePct: 1000 / 14000,
    });

    expect(report.performance.monthReturn).toMatchObject({
      fromMonth: "2026-11",
      toMonth: "2026-12",
      start: 14000,
      end: 15000,
      change: 1000,
    });
    expect(report.performance.monthReturn?.pct).toBeCloseTo(1000 / 14000);
    expect(report.performance.trailing12m).toMatchObject({
      from: "2026-01",
      to: "2026-12",
      start: 12000,
      end: 15000,
      change: 3000,
    });
    expect(report.performance.dy12m).toBeCloseTo(1140 / 15000);
    expect(report.performance.yieldOnCost).toBeCloseTo(0.095);
    expect(report.performance.history.map((point) => point.month)).toEqual([
      "2026-01",
      "2026-06",
      "2026-11",
      "2026-12",
    ]);

    expect(report.dividends.monthTotal).toBe(100);
    expect(report.dividends.registeredMonthCount).toBe(2);
    expect(report.dividends.registeredMonthTotal).toBe(100);
    expect(report.dividends.last12mTotal).toBe(1140);
    expect(report.dividends.monthlyAverage3m).toBe(95);
    expect(report.dividends.source).toBe("fund");
    expect(report.dividends.sourceLabel).toContain("Proventos pagos pelos fundos");
    expect(report.dividends.series).toHaveLength(12);

    expect(report.movements.count).toBe(2);
    expect(report.movements.buys).toHaveLength(1);
    expect(report.movements.sells).toHaveLength(1);
    expect(report.movements.buysTotal).toBe(1702);
    expect(report.movements.sellsTotal).toBe(1048.5);
    expect(report.movements.netContributions).toBe(653.5);
    expect(report.movements.items[0]).toMatchObject({
      date: "2026-12-05",
      ticker: "HGLG11",
      kind: "buy",
      total: 1702,
    });
    expect(report.movements.items[1]).toMatchObject({
      date: "2026-12-10",
      ticker: "MXRF11",
      kind: "sell",
      total: 1048.5,
    });

    expect(report.risks.concentration.map((entry) => entry.segment)).toEqual([
      "Tijolo – Logística",
      "Papel – CRI / Recebíveis",
    ]);
    expect(report.risks.topSegment).toMatchObject({
      segment: "Tijolo – Logística",
      value: 9000,
      pct: 60,
      funds: 1,
    });
    expect(report.risks.topPosition).toMatchObject({
      ticker: "HGLG11",
      value: 9000,
      pct: 60,
    });
    expect(report.risks.priceQuality).toEqual({
      realtime: 1,
      delayed: 1,
      manual: 0,
      cost: 0,
    });
    expect(report.risks.activeAlertsCount).toBe(1);
    expect(report.risks.flags.map((flag) => flag.level)).toContain("high");
    expect(report.risks.flags.map((flag) => flag.message).join(" ")).toContain(
      "Concentração elevada em Tijolo – Logística",
    );

    expect(report.goal.target).toBe(1000);
    expect(report.goal.estimatedMonthlyIncome).toBe(95);
    expect(report.goal.progressPct).toBeCloseTo(9.5);
    expect(report.goal.met).toBe(false);
    expect(report.goal.gapPerMonth).toBe(905);
    expect(report.goal.capitalNeeded).not.toBeNull();
    expect(report.goal.capitalNeeded!).toBeGreaterThan(0);
    expect(report.goal.evolution).toHaveLength(6);
    expect(report.goal.evolution.at(-1)).toMatchObject({
      month: "2026-12",
      income: 100,
      progressPct: 10,
    });
    expect(report.goal.trend).toMatchObject({
      currentAvg: 91.67,
      previousAvg: 86,
    });
    expect(report.goal.trend?.changePct).toBeCloseTo(((91.67 - 86) / 86) * 100);

    expect(report.positions[0]?.ticker).toBe("HGLG11");
    expect(report.highlights.join(" ")).toContain("Patrimônio de R$");
    expect(report.highlights.join(" ")).toContain("Movimentações no mês: 1 compra(s) e 1 venda(s)");
    expect(report.notes.join(" ")).toContain("histórico público dos fundos");
  });

  it("is deterministic for identical input", () => {
    const input = makeInput();
    expect(buildMonthlyReport(input)).toEqual(buildMonthlyReport(input));
  });

  it("uses the current snapshot when the current month has no closing history yet", () => {
    const report = buildMonthlyReport(
      makeInput({
        generatedAt: "2026-12-23T15:00:00.000Z",
        referenceMonth: "2026-12",
        history: [
          { month: "2026-10", marketValue: 13000, invested: 11000, covered: 2, total: 2 },
          { month: "2026-11", marketValue: 14000, invested: 12000, covered: 2, total: 2 },
          { month: "2026-12", marketValue: null, invested: 12000, covered: 0, total: 2 },
        ],
      }),
    );
    const current = report.performance.history.find((point) => point.month === "2026-12");
    expect(current?.marketValue).toBe(15000);
    expect(report.performance.monthReturn).toMatchObject({
      start: 14000,
      end: 15000,
      change: 1000,
    });
    // No duplicate December point after replacing the null-close point.
    expect(
      report.performance.history.filter((point) => point.month === "2026-12"),
    ).toHaveLength(1);
  });

  it("handles an empty portfolio, empty month and unavailable history", () => {
    const report = buildMonthlyReport(
      makeInput({
        positions: [],
        history: [],
        transactions: [],
        dividends: [],
        totals: {
          patrimony: 0,
          invested: 0,
          gain: 0,
          gainPct: 0,
          income12m: 0,
          monthlyIncome: 0,
          yieldOnCost: 0,
          dividendsReceived: 0,
          totalGain: 0,
          totalGainPct: 0,
        },
        income: {
          monthlyIncome: 0,
          income12m: 0,
          yieldOnCost: 0,
          source: "registered",
          months: [],
        },
        goal: 0,
        alerts: [],
        triggeredAlerts: [],
      }),
    );

    expect(report.positions).toEqual([]);
    expect(report.patrimony.positionsCount).toBe(0);
    expect(report.performance.monthReturn).toBeNull();
    expect(report.performance.history).toEqual([]);
    expect(report.dividends.monthTotal).toBe(0);
    expect(report.dividends.sourceLabel).toContain("registrados manualmente");
    expect(report.movements.count).toBe(0);
    expect(report.risks.concentration).toEqual([]);
    expect(report.risks.flags).toEqual([]);
    expect(report.risks.topPosition).toBeNull();
    expect(report.goal.progressPct).toBe(0);
    expect(report.goal.capitalNeeded).toBeNull();
    expect(report.goal.target).toBe(0);
    expect(report.goal.evolution).toEqual([]);
    expect(report.goal.trend).toBeNull();
    expect(report.highlights.join(" ")).toContain("nenhuma posição cadastrada");
    expect(report.highlights.join(" ")).toContain("Nenhuma compra ou venda");
    expect(report.highlights.join(" ")).toContain("Nenhuma meta de renda");
    expect(report.notes.join(" ")).toContain("proventos registrados manualmente");
  });

  it("flags price quality, triggered alerts and low diversification risks", () => {
    const data = makeInput({
      positions: [
        {
          ...makeInput().positions[0]!,
          ticker: "HGLG11",
          marketValue: 15000,
          invested: 12000,
        },
      ],
      totals: {
        ...makeInput().totals,
        patrimony: 15000,
        invested: 12000,
      },
      triggeredAlerts: [
        { ticker: "HGLG11", description: "Preço abaixo de R$ 150,00", current: "Atual: R$ 148,00" },
      ],
      quotes: {
        warning: "Cotações de fallback",
        errors: ["MXRF11: timeout", "KNRI11: timeout"],
        sources: { b3: 0 },
      },
    });
    data.positions[0]!.priceSource = "manual";
    const report = buildMonthlyReport(data);
    const messages = report.risks.flags.map((flag) => flag.message).join(" | ");
    expect(messages).toContain("Concentração elevada em Tijolo – Logística");
    expect(messages).toContain("Carteira com poucos fundos (1)");
    expect(messages).toContain("sem cotação de mercado");
    expect(messages).toContain("alerta(s) disparado(s)");
    expect(messages).toContain("Falha ao atualizar a cotação de 2 fundo(s)");
    expect(report.risks.quotesWarning).toBe("Cotações de fallback");
    expect(report.risks.triggeredAlerts[0]).toMatchObject({
      ticker: "HGLG11",
      current: "Atual: R$ 148,00",
    });
  });

  it("does not flag risks below the thresholds and reports registered income notes", () => {
    const base = makeInput();
    const positions = Array.from({ length: 6 }, (_, index) => ({
      ...base.positions[0]!,
      ticker: `FII${String(index + 1).padStart(2, "0")}11`,
      segment: `Segmento ${index + 1}`,
      priceSource: "live",
      marketValue: 2500,
      invested: 2000,
      quantity: 25,
      price: 100,
      avgPrice: 80,
    }));
    const report = buildMonthlyReport({
      ...base,
      goal: 100,
      positions,
      totals: { ...base.totals, patrimony: 15000, invested: 12000 },
      income: {
        ...base.income,
        source: "registered",
        monthlyIncome: 120,
        months: [],
        loading: true,
      },
      triggeredAlerts: [],
      alerts: [],
      quotes: { warning: null, errors: [] },
    });
    expect(report.risks.flags).toEqual([]);
    expect(report.risks.topSegment?.pct).toBeCloseTo(100 / 6);
    expect(report.goal.met).toBe(true);
    expect(report.goal.gapPerMonth).toBe(0);
    expect(report.highlights.join(" ")).toContain("Meta de renda de R$");
    expect(report.notes.join(" ")).toContain("proventos registrados manualmente");
    expect(report.notes.join(" ")).toContain("ainda estava sendo carregado");
  });

  it("flags a moderate segment concentration between 30% and 40%", () => {
    const base = makeInput();
    const report = buildMonthlyReport({
      ...base,
      positions: [
        { ...base.positions[0]!, segment: "Tijolo", marketValue: 5000 },
        { ...base.positions[1]!, segment: "Papel", marketValue: 4000 },
        {
          ...base.positions[0]!,
          ticker: "KNRI11",
          segment: "Híbrido",
          marketValue: 3500,
          priceSource: "live",
        },
        {
          ...base.positions[0]!,
          ticker: "VISC11",
          segment: "Shoppings",
          marketValue: 2500,
          priceSource: "live",
        },
      ],
    });
    // 5000/15000 = 33.3% -> moderate concentration (>= 30%, < 40%).
    expect(report.risks.flags.find((flag) => flag.message.includes("Concentração moderada"))).toMatchObject({
      level: "medium",
    });
  });

  it("falls back to the generation month when referenceMonth is invalid", () => {
    const report = buildMonthlyReport(
      makeInput({
        generatedAt: "2026-12-23T15:00:00.000Z",
        referenceMonth: "2026-13",
      }),
    );
    expect(report.referenceMonth).toBe("2026-12");
  });

  it("filters movements by month and sorts them by date and ticker", () => {
    const report = buildMonthlyReport(
      makeInput({
        transactions: [
          {
            ticker: "MXRF11",
            kind: "sell",
            quantity: 10,
            price: 10,
            fees: 0,
            trade_date: "2027-01-02",
          },
          {
            ticker: "ZZZZ11",
            kind: "buy",
            quantity: 1,
            price: 100,
            fees: 1,
            trade_date: "2026-12-02",
          },
          {
            ticker: "AAAA11",
            kind: "buy",
            quantity: 1,
            price: 50,
            fees: 0,
            trade_date: "2026-12-02",
          },
          {
            ticker: "BBBB11",
            kind: "buy",
            quantity: 2,
            price: 20,
            fees: 0,
            trade_date: "2026-12-01",
          },
        ],
      }),
    );
    expect(report.movements.items.map((item) => item.ticker)).toEqual([
      "BBBB11",
      "AAAA11",
      "ZZZZ11",
    ]);
  });

  it("uses the current month in Brasília time when no reference month is given", () => {
    const report = buildMonthlyReport(
      makeInput({
        referenceMonth: undefined,
        generatedAt: "2027-01-01T01:30:00.000Z", // 31/12/2026 22:30 in Brasília
      }),
    );
    expect(report.referenceMonth).toBe("2026-12");
  });
});
