import { describe, expect, it } from "vitest";
import {
  capitalNeededForGoal,
  ceilingStatus,
  computePositions,
  contributionWeights,
  dividendYieldOnPrice,
  estimatedUpcomingDividends,
  fundDividendsPerShare,
  goalProgress,
  isAlertTriggered,
  monthlyContributionForGoal,
  monthlyFundDividends,
  monthsToGoal,
  normalizeSegment,
  planContribution,
  priceCeiling,
  projectedMonthlyIncome,
  quantityHeldAt,
  SEGMENTS,
  segmentFromText,
  totalReturn,
  upcomingDividends,
} from "./fii";

describe("computePositions", () => {
  it("uses weighted average price including fees", () => {
    const p = computePositions([
      { ticker: "mxrf11", kind: "buy", quantity: 100, price: 10, fees: 0, trade_date: "2026-01-02" },
      { ticker: "MXRF11", kind: "buy", quantity: 100, price: 12, fees: 10, trade_date: "2026-02-02" },
    ])[0]!;
    expect(p.ticker).toBe("MXRF11");
    expect(p.quantity).toBe(200);
    expect(p.avgPrice).toBeCloseTo(11.05, 5);
  });

  it("sells keep the average price and book realized gain", () => {
    const p = computePositions([
      { ticker: "HGLG11", kind: "buy", quantity: 10, price: 150, fees: 0, trade_date: "2026-01-02" },
      { ticker: "HGLG11", kind: "sell", quantity: 4, price: 160, fees: 0, trade_date: "2026-03-02" },
    ])[0]!;
    expect(p.quantity).toBe(6);
    expect(p.avgPrice).toBe(150);
    expect(p.realized).toBe(40);
  });
});

describe("projectedMonthlyIncome", () => {
  it("averages the 3 complete months before the current one", () => {
    const divs = [
      { ticker: "A", amount: 90, pay_date: "2026-08-15" },
      { ticker: "A", amount: 120, pay_date: "2026-09-15" },
      { ticker: "A", amount: 150, pay_date: "2026-10-15" },
      { ticker: "A", amount: 999, pay_date: "2026-11-10" }, // current month ignored
    ];
    expect(projectedMonthlyIncome(divs, new Date(2026, 10, 16))).toBe(120);
  });
});

const receivableTxs = [
  { ticker: "HGLG11", kind: "buy" as const, quantity: 10, price: 150, fees: 0, trade_date: "2026-01-10" },
  { ticker: "hglg11", kind: "buy" as const, quantity: 5, price: 152, fees: 0, trade_date: "2026-11-01" },
];

describe("quantityHeldAt", () => {
  it("counts units held up to a date and the current position when the date is null", () => {
    expect(quantityHeldAt(receivableTxs, "HGLG11", "2026-10-31")).toBe(10);
    expect(quantityHeldAt(receivableTxs, "hglg11", "2026-11-01")).toBe(15);
    expect(quantityHeldAt(receivableTxs, "HGLG11", null)).toBe(15);
    expect(quantityHeldAt(receivableTxs, "MXRF11", null)).toBe(0);
  });
});

describe("upcomingDividends", () => {
  it("keeps only future payments and uses the position on the data com", () => {
    const rows = [
      { ticker: "HGLG11", comDate: "2026-10-30", payDate: "2026-12-16", value: 1.17 },
      { ticker: "HGLG11", comDate: "2026-09-30", payDate: "2026-11-16", value: 1.17 }, // already paid
    ];
    const upcoming = upcomingDividends(rows, receivableTxs, "2026-11-30");
    expect(upcoming).toHaveLength(1);
    expect(upcoming[0]!.quantity).toBe(10);
    expect(upcoming[0]!.amount).toBeCloseTo(11.7, 2);
  });
});

describe("estimatedUpcomingDividends", () => {
  const history = [
    { ticker: "HGLG11", comDate: "2026-09-15", payDate: "2026-09-15", value: 1.1 },
    { ticker: "HGLG11", comDate: "2026-10-15", payDate: "2026-10-15", value: 1.15 },
    { ticker: "HGLG11", comDate: "2026-10-30", payDate: "2026-11-16", value: 1.17 },
  ];

  it("projects the next payment from the last value and interval", () => {
    const [e] = estimatedUpcomingDividends(history, receivableTxs, "2026-11-30");
    expect(e).toBeDefined();
    expect(e!.payDate).toBe("2026-12-17");
    expect(e!.comDate).toBe("2026-11-30");
    expect(e!.value).toBe(1.17);
    expect(e!.quantity).toBe(15);
    expect(e!.amount).toBeCloseTo(17.55, 2);
  });

  it("does not duplicate a payment already announced", () => {
    const announced = upcomingDividends(
      [{ ticker: "HGLG11", comDate: "2026-11-30", payDate: "2026-12-15", value: 1.2 }],
      receivableTxs,
      "2026-11-30",
    );
    expect(announced).toHaveLength(1);
    expect(estimatedUpcomingDividends(history, receivableTxs, "2026-11-30", announced)).toHaveLength(0);
  });

  it("ignores funds the user does not hold", () => {
    const mxrf = [{ ticker: "MXRF11", comDate: "2026-10-30", payDate: "2026-11-16", value: 0.1 }];
    expect(estimatedUpcomingDividends(mxrf, receivableTxs, "2026-11-30")).toHaveLength(0);
  });
});

describe("goals", () => {
  it("caps progress at 100%", () => {
    expect(goalProgress(500, 1000)).toBe(0.5);
    expect(goalProgress(1500, 1000)).toBe(1);
  });
  it("computes capital still needed at current yield", () => {
    // R$100k yielding R$800/month (0.8%) → R$1000 goal needs R$125k → R$25k more
    expect(capitalNeededForGoal(1000, 800, 100000)).toBe(25000);
  });
});

describe("projection to the income goal", () => {
  // R$100k yielding R$800/month (0.8% a month); goal R$1000/month → missing R$200/month.
  it("estimates months to the goal from a monthly contribution", () => {
    // R$1000/month at 0.8% adds R$8/month → R$200 / R$8 = 25 months.
    expect(monthsToGoal(800, 1000, 0.008, 1000)).toBe(25);
    // Rounds up partial months.
    expect(monthsToGoal(800, 900, 0.008, 1000)).toBe(13);
  });

  it("returns 0 when the goal is already reached", () => {
    expect(monthsToGoal(1000, 1000, 0.008, 500)).toBe(0);
    expect(monthsToGoal(1200, 1000, 0.008, 500)).toBe(0);
    expect(monthlyContributionForGoal(1000, 1000, 0.008, 60)).toBe(0);
  });

  it("returns null for invalid inputs or a horizon over 50 years", () => {
    expect(monthsToGoal(800, 1000, 0, 1000)).toBeNull();
    expect(monthsToGoal(800, 1000, 0.008, 0)).toBeNull();
    expect(monthsToGoal(800, 0, 0.008, 1000)).toBeNull();
    expect(monthlyContributionForGoal(800, 1000, 0, 60)).toBeNull();
    expect(monthlyContributionForGoal(800, 1000, 0.008, 0)).toBeNull();
    // 1 cent a month at 0.001% a month would take far more than 600 months.
    expect(monthsToGoal(800, 1000, 0.00001, 0.01)).toBeNull();
  });

  it("computes the monthly contribution for a deadline", () => {
    // Missing R$200/month; 60 months at 0.8% → 200 / (0.008 × 60) = 416.67/month.
    expect(monthlyContributionForGoal(800, 1000, 0.008, 60)).toBe(416.67);
    expect(monthlyContributionForGoal(800, 1000, 0.008, 12)).toBe(2083.33);
  });
});

describe("contribution weights", () => {
  const holdings = [
    { ticker: "HGLG11", marketValue: 6000, price: 150, ceiling: 160 },
    { ticker: "MXRF11", marketValue: 4000, price: 10, ceiling: 12 },
  ];

  it("keeps the current portfolio weights in proportional mode", () => {
    const weights = contributionWeights(holdings, "proportional");
    expect(weights.map((w) => w.ticker)).toEqual(["HGLG11", "MXRF11"]);
    expect(weights[0]!.weight).toBeCloseTo(0.6, 6);
    expect(weights[1]!.weight).toBeCloseTo(0.4, 6);
  });

  it("splits evenly in equal mode", () => {
    const weights = contributionWeights(holdings, "equal");
    expect(weights.every((w) => Math.abs(w.weight - 0.5) < 1e-9)).toBe(true);
  });

  it("falls back to equal weights when there is no market value yet", () => {
    const weights = contributionWeights(
      [
        { ticker: "HGLG11", marketValue: 0, price: 150 },
        { ticker: "MXRF11", marketValue: 0, price: 10 },
      ],
      "proportional",
    );
    expect(weights[0]!.weight).toBeCloseTo(0.5, 6);
  });

  it("skips funds without a positive price and zero-weight funds in proportional mode", () => {
    const proportional = contributionWeights(
      [
        { ticker: "HGLG11", marketValue: 6000, price: 150 },
        { ticker: "ZERO11", marketValue: 0, price: 10 },
        { ticker: "NOPR11", marketValue: 1000, price: 0 },
      ],
      "proportional",
    );
    expect(proportional).toHaveLength(1);
    expect(proportional[0]!.ticker).toBe("HGLG11");
    expect(proportional[0]!.weight).toBe(1);
    expect(contributionWeights([{ ticker: "X", marketValue: 10, price: -1 }], "equal")).toEqual([]);
  });

  it("picks only funds at/just above their ceiling and tilts to those furthest below it", () => {
    const weights = contributionWeights(
      [
        { ticker: "HGLG11", marketValue: 100, price: 150, ceiling: 160 }, // room 6.7%
        { ticker: "MXRF11", marketValue: 100, price: 10, ceiling: 12 }, // room 20%
        { ticker: "JUST11", marketValue: 100, price: 170, ceiling: 160 }, // within 10%: justo
        { ticker: "CARO11", marketValue: 100, price: 200, ceiling: 160 }, // 25% above: excluded
        { ticker: "SEMTETO", marketValue: 100, price: 100, ceiling: null }, // no history
      ],
      "ceiling",
    );
    expect(weights.map((w) => w.ticker)).toEqual(["MXRF11", "HGLG11", "JUST11"]);
    const mxrf = weights.find((w) => w.ticker === "MXRF11")!;
    const hglg = weights.find((w) => w.ticker === "HGLG11")!;
    expect(mxrf.weight).toBeGreaterThan(hglg.weight);
    expect(weights.reduce((s, w) => s + w.weight, 0)).toBeCloseTo(1, 9);
  });

  it("returns no weights in ceiling mode when every fund is above the ceiling", () => {
    expect(
      contributionWeights(
        [{ ticker: "CARO11", marketValue: 100, price: 200, ceiling: 160 }],
        "ceiling",
      ),
    ).toEqual([]);
  });
});

describe("planContribution", () => {
  it("buys whole shares following the target weights and estimates added income", () => {
    const plan = planContribution(1000, [
      { ticker: "HGLG11", weight: 0.6, price: 150, dividendPerShare12m: 12 },
      { ticker: "MXRF11", weight: 0.4, price: 10, dividendPerShare12m: 1.2 },
    ]);
    const hglg = plan.allocations.find((a) => a.ticker === "HGLG11")!;
    const mxrf = plan.allocations.find((a) => a.ticker === "MXRF11")!;
    expect(hglg.quantity).toBe(4);
    expect(hglg.cost).toBe(600);
    expect(hglg.monthlyIncome).toBe(4);
    expect(mxrf.quantity).toBe(40);
    expect(mxrf.cost).toBe(400);
    expect(mxrf.monthlyIncome).toBe(4);
    expect(plan.spent).toBe(1000);
    expect(plan.leftover).toBe(0);
    expect(plan.monthlyIncome).toBe(8);
  });

  it("keeps leftover cash that cannot buy another whole share", () => {
    const single = planContribution(200, [{ ticker: "HGLG11", weight: 1, price: 150 }]);
    expect(single.allocations).toHaveLength(1);
    expect(single.allocations[0]!.quantity).toBe(1);
    expect(single.allocations[0]!.cost).toBe(150);
    expect(single.spent).toBe(150);
    expect(single.leftover).toBe(50);

    const tooSmall = planContribution(100, [{ ticker: "HGLG11", weight: 1, price: 150 }]);
    expect(tooSmall.allocations).toEqual([]);
    expect(tooSmall.spent).toBe(0);
    expect(tooSmall.leftover).toBe(100);
  });

  it("avoids over-concentrating in the cheaper fund when a high-priced fund needs a full share", () => {
    // Equal targets of R$75: the R$100 share cannot be bought alone with 75, so the plan combines
    // 1 share of the R$100 fund with 5 shares of the R$10 fund (R$150 total) instead of 15 cheap shares.
    const plan = planContribution(150, [
      { ticker: "AAA11", weight: 0.5, price: 10 },
      { ticker: "BBB11", weight: 0.5, price: 100 },
    ]);
    const cheap = plan.allocations.find((a) => a.ticker === "AAA11")!;
    const expensive = plan.allocations.find((a) => a.ticker === "BBB11")!;
    expect(cheap.quantity).toBe(5);
    expect(cheap.cost).toBe(50);
    expect(expensive.quantity).toBe(1);
    expect(expensive.cost).toBe(100);
    expect(plan.spent).toBe(150);
    expect(plan.leftover).toBe(0);
  });

  it("spends the budget across equally weighted funds with whole shares", () => {
    const plan = planContribution(1000, [
      { ticker: "AAA11", weight: 0.5, price: 10 },
      { ticker: "BBB11", weight: 0.5, price: 100 },
    ]);
    expect(plan.allocations.find((a) => a.ticker === "AAA11")!.quantity).toBe(50);
    expect(plan.allocations.find((a) => a.ticker === "BBB11")!.quantity).toBe(5);
    expect(plan.spent).toBe(1000);
    expect(plan.leftover).toBe(0);
  });

  it("ignores invalid targets and returns the amount as leftover when nothing can be bought", () => {
    expect(planContribution(0, [{ ticker: "HGLG11", weight: 1, price: 150 }])).toEqual({
      amount: 0,
      allocations: [],
      spent: 0,
      leftover: 0,
      monthlyIncome: 0,
    });
    expect(planContribution(100, [])).toEqual({
      amount: 100,
      allocations: [],
      spent: 0,
      leftover: 100,
      monthlyIncome: 0,
    });
    const plan = planContribution(500, [
      { ticker: "NOPR11", weight: 1, price: 0 },
      { ticker: "NOWEIGHT", weight: 0, price: 10 },
      { ticker: "HGLG11", weight: 1, price: 150 },
    ]);
    expect(plan.allocations).toHaveLength(1);
    expect(plan.allocations[0]!.ticker).toBe("HGLG11");
    expect(plan.allocations[0]!.quantity).toBe(3);
    expect(plan.spent).toBe(450);
    expect(plan.leftover).toBe(50);
  });

  it("normalizes weights that do not sum to 1", () => {
    const plan = planContribution(300, [
      { ticker: "AAA11", weight: 2, price: 10 },
      { ticker: "BBB11", weight: 1, price: 100 },
    ]);
    // Target budgets: R$200 and R$100 → 20 × R$10 + 1 × R$100.
    expect(plan.allocations.find((a) => a.ticker === "AAA11")!.quantity).toBe(20);
    expect(plan.allocations.find((a) => a.ticker === "BBB11")!.quantity).toBe(1);
    expect(plan.spent).toBe(300);
    expect(plan.leftover).toBe(0);
  });
});

describe("isAlertTriggered", () => {
  it("below fires at or under target, above at or over", () => {
    expect(isAlertTriggered("below", 10, 9.99)).toBe(true);
    expect(isAlertTriggered("below", 10, 10.01)).toBe(false);
    expect(isAlertTriggered("above", 10, 10)).toBe(true);
    expect(isAlertTriggered("above", 10, null)).toBe(false);
  });
});

describe("categorias padrão dos ativos", () => {
  it("keeps the 14 standard categories plus the Outros fallback", () => {
    expect(SEGMENTS).toHaveLength(15);
    expect(SEGMENTS[0]).toBe("Papel – CRI / Recebíveis");
    expect(SEGMENTS[13]).toBe("Fiagro – Terras Agrícolas");
    expect(SEGMENTS[14]).toBe("Outros");
  });

  it("round-trips every standard label without changes", () => {
    for (const label of SEGMENTS) expect(normalizeSegment(label)).toBe(label);
  });

  it("maps legacy labels and market spellings to the standard categories", () => {
    expect(normalizeSegment("Shoppings")).toBe("Tijolo – Shopping");
    expect(normalizeSegment("Papel (recebíveis)")).toBe("Papel – CRI / Recebíveis");
    expect(normalizeSegment("Fundo de fundos")).toBe("Fundo de Fundos (FOF)");
    expect(normalizeSegment("Lajes corporativas")).toBe("Tijolo – Lajes Corporativas");
    expect(normalizeSegment("Híbrido")).toBe("Híbrido / Multiestratégia");
    expect(normalizeSegment("Agro")).toBe("Fiagro – Agronegócio");
    expect(normalizeSegment("Renda urbana")).toBe("Tijolo – Varejo");
    expect(normalizeSegment("hotel")).toBe("Tijolo – Hotéis");
  });

  it("falls back to Outros when the label is unknown or empty", () => {
    expect(normalizeSegment("")).toBe("Outros");
    expect(normalizeSegment(null)).toBe("Outros");
    expect(normalizeSegment("Fundo de papel higiênico")).toBe("Outros");
    expect(segmentFromText("")).toBeNull();
    expect(segmentFromText("Outros")).toBe("Outros");
  });
});

describe("monthlyFundDividends", () => {
  it("uses the current position and keeps only the last 12 months", () => {
    const months = monthlyFundDividends(
      [
        { ticker: "hglg11", payDate: "2026-11-14", value: 1.1 },
        { ticker: "HGLG11", payDate: "2026-10-15", value: 1 },
        { ticker: "MXRF11", payDate: "2026-09-15", value: 0.1 }, // not in the portfolio
        { ticker: "HGLG11", payDate: "2025-10-15", value: 9 }, // older than 12 months
        { ticker: "HGLG11", payDate: null, value: 9 }, // no payment date
      ],
      [{ ticker: "HGLG11", quantity: 10 }],
      12,
      new Date(2026, 10, 30),
    );
    expect(months).toHaveLength(12);
    expect(months[0]!.month).toBe("2025-12");
    expect(months[11]!.month).toBe("2026-11");
    expect(months.find((m) => m.month === "2026-11")!.total).toBe(11);
    expect(months.find((m) => m.month === "2026-10")!.total).toBe(10);
    expect(months.find((m) => m.month === "2026-09")!.total).toBe(0);
    expect(months.reduce((s, m) => s + m.total, 0)).toBe(21);
  });

  it("rounds the monthly total to cents", () => {
    const months = monthlyFundDividends(
      [{ ticker: "MXRF11", payDate: "2026-11-10", value: 0.1 }],
      [{ ticker: "MXRF11", quantity: 3 }],
      12,
      new Date(2026, 10, 30),
    );
    expect(months.find((m) => m.month === "2026-11")!.total).toBe(0.3);
  });
});

describe("fundDividendsPerShare", () => {
  it("sums the fund's last 12 months of payments per share", () => {
    expect(
      fundDividendsPerShare(
        "HGLG11",
        [
          { ticker: "HGLG11", payDate: "2026-11-14", value: 1.1 },
          { ticker: "hglg11", payDate: "2026-10-15", value: 1 },
          { ticker: "MXRF11", payDate: "2026-10-15", value: 5 }, // other fund, ignored
          { ticker: "HGLG11", payDate: "2025-11-15", value: 9 }, // older than 12 months
          { ticker: "HGLG11", payDate: null, value: 9 }, // no payment date
        ],
        12,
        new Date(2026, 10, 30),
      ),
    ).toBe(2.1);
  });

  it("returns zero when the fund has no payment in the window", () => {
    expect(fundDividendsPerShare("HGLG11", [], 12, new Date(2026, 10, 30))).toBe(0);
  });
});

describe("preço teto por DY alvo", () => {
  it("divides the 12m dividends per share by the target yield", () => {
    expect(priceCeiling(12, 8)).toBe(150);
    expect(priceCeiling(0.96, 8)).toBe(12);
    expect(priceCeiling(12, 0)).toBeNull();
    expect(priceCeiling(0, 8)).toBeNull();
    expect(priceCeiling(null, 8)).toBeNull();
  });

  it("classifies the price against the ceiling", () => {
    expect(ceilingStatus(9, 10)).toBe("barato");
    expect(ceilingStatus(10, 10)).toBe("barato");
    expect(ceilingStatus(10.5, 10)).toBe("justo");
    expect(ceilingStatus(12, 10)).toBe("caro");
    expect(ceilingStatus(null, 10)).toBeNull();
    expect(ceilingStatus(10, null)).toBeNull();
  });

  it("turns dividends per share and price into a yield", () => {
    expect(dividendYieldOnPrice(12, 150)).toBe(8);
    expect(dividendYieldOnPrice(12, 0)).toBeNull();
  });
});

describe("totalReturn", () => {
  it("adds the dividends already received to the market value", () => {
    expect(totalReturn(1050, 240, 1000)).toEqual({ gain: 290, pct: 0.29 });
    expect(totalReturn(1000, 0, 0)).toEqual({ gain: 1000, pct: 0 });
  });
});

import {
  buildB3TradesCsv,
  buildPositionsCsv,
  computeIrpf,
  isB3Open,
  paidDividendsToSync,
  quoteRefreshMs,
} from "./fii";

describe("B3 market hours (Brasília time)", () => {
  it("is open on a weekday at 16:41 BRT and refreshes every minute", () => {
    const now = new Date("2026-11-17T19:41:00Z"); // Tue 16:41 BRT
    expect(isB3Open(now)).toBe(true);
    expect(quoteRefreshMs(now)).toBe(60_000);
  });
  it("is closed before 10:00 BRT, after 18:00 BRT and on weekends", () => {
    expect(isB3Open(new Date("2026-11-17T12:59:00Z"))).toBe(false); // 09:59 BRT
    expect(isB3Open(new Date("2026-11-17T21:00:00Z"))).toBe(false); // 18:00 BRT
    expect(isB3Open(new Date("2026-11-21T15:00:00Z"))).toBe(false); // Saturday
    expect(quoteRefreshMs(new Date("2026-11-21T15:00:00Z"))).toBe(900_000);
  });
});

describe("B3 CSV export", () => {
  it("exports held positions with quantity and average price in pt-BR CSV format", () => {
    const csv = buildPositionsCsv([
      {
        ticker: "mxrf11",
        segment: "Papel (recebíveis)",
        quantity: 200,
        avgPrice: 11.05,
        invested: 2210,
        price: 10.5,
        marketValue: 2100,
        gain: -110,
        dividends12m: 240.5,
      },
      {
        ticker: "HGLG11",
        segment: "Logística",
        quantity: 0,
        avgPrice: 0,
        invested: 0,
      },
    ]);

    expect(csv.startsWith("\uFEFF")).toBe(true);
    const lines = csv.slice(1).split("\r\n");
    expect(lines).toHaveLength(2);
    expect(lines[0]).toBe(
      "Código de Negociação;Segmento;Quantidade;Preço Médio;Valor Investido;Cotação Atual;Valor Atualizado;Resultado;Proventos 12m",
    );
    expect(lines[1]).toBe(
      "MXRF11;Papel (recebíveis);200;11,05;2210,00;10,50;2100,00;-110,00;240,50",
    );
  });

  it("exports transactions in B3 negotiation CSV layout ordered newest first", () => {
    const csv = buildB3TradesCsv([
      { ticker: "mxrf11", kind: "buy", quantity: 100, price: 10, fees: 0, trade_date: "2026-01-02" },
      { ticker: "HGLG11", kind: "sell", quantity: 4, price: 160.5, fees: 1.25, trade_date: "2026-03-15" },
    ]);

    expect(csv.startsWith("\uFEFF")).toBe(true);
    const lines = csv.slice(1).split("\r\n");
    expect(lines).toHaveLength(3);
    expect(lines[0]).toBe(
      "Data do Negócio;Tipo de Movimentação;Mercado;Código de Negociação;Quantidade;Preço;Taxas;Valor",
    );
    expect(lines[1]).toBe("15/03/2026;Venda;Mercado à Vista;HGLG11;4;160,50;1,25;642,00");
    expect(lines[2]).toBe("02/01/2026;Compra;Mercado à Vista;MXRF11;100;10,00;0,00;1000,00");
  });
});

describe("IRPF FII", () => {
  it("lucro em venda gera IR de 20% sobre o ganho líquido", () => {
    const txs = [
      { ticker: "MXRF11", kind: "buy" as const, quantity: 100, price: 10, fees: 0, trade_date: "2026-01-02" },
      { ticker: "MXRF11", kind: "sell" as const, quantity: 50, price: 14, fees: 10, trade_date: "2026-06-15" },
    ];
    // custo: 50*10=500, receita: 50*14=700, taxas: 10 → ganho: 190, IR: 38
    const [s] = computeIrpf(txs, [], 2026);
    expect(s).toBeDefined();
    expect(s!.grossGain).toBeCloseTo(190, 2);
    expect(s!.taxDue).toBeCloseTo(38, 2);
    expect(s!.carryoverLoss).toBe(0);
  });

  it("prejuízo é compensado no mesmo ano e sobra é transportada", () => {
    const txs = [
      { ticker: "HGLG11", kind: "buy" as const, quantity: 10, price: 150, fees: 0, trade_date: "2026-01-05" },
      { ticker: "HGLG11", kind: "sell" as const, quantity: 5, price: 120, fees: 0, trade_date: "2026-04-10" },
      { ticker: "MXRF11", kind: "buy" as const, quantity: 100, price: 10, fees: 0, trade_date: "2026-01-02" },
      { ticker: "MXRF11", kind: "sell" as const, quantity: 50, price: 12, fees: 0, trade_date: "2026-06-01" },
    ];
    // HGLG prejuizo: 5*(120-150)=-150; MXRF lucro: 50*(12-10)=100; net= -50 → sem IR, carryover=50
    const [s] = computeIrpf(txs, [], 2026);
    expect(s!.taxDue).toBe(0);
    expect(s!.carryoverLoss).toBeCloseTo(50, 2);
  });

  it("proventos isentos somam por ticker", () => {
    const divs = [
      { ticker: "mxrf11", amount: 120, pay_date: "2026-07-15" },
      { ticker: "MXRF11", amount: 80, pay_date: "2026-08-15" },
      { ticker: "HGLG11", amount: 200, pay_date: "2026-09-20" },
    ];
    const [s] = computeIrpf([], divs, 2026);
    expect(s!.dividends).toBeCloseTo(400, 2);
    expect(s!.dividendsByTicker["MXRF11"]).toBeCloseTo(200, 2);
    expect(s!.dividendsByTicker["HGLG11"]).toBeCloseTo(200, 2);
  });
});

describe("paidDividendsToSync", () => {
  const txs = [
    { ticker: "MXRF11", kind: "buy" as const, quantity: 100, price: 10, fees: 0, trade_date: "2026-06-01" },
  ];

  it("selects only paid dividends entitled on data com that are not yet registered", () => {
    const out = paidDividendsToSync(
      [
        { ticker: "mxrf11", comDate: "2026-05-30", payDate: "2026-06-15", value: 0.1 }, // bought after data com
        { ticker: "MXRF11", comDate: "2026-06-30", payDate: "2026-07-15", value: 0.1 }, // already registered
        { ticker: "MXRF11", comDate: "2026-07-31", payDate: "2026-08-14", value: 0.11 }, // should sync
        { ticker: "MXRF11", comDate: "2026-07-31", payDate: "2026-08-14", value: 0.11 }, // duplicate row
        { ticker: "MXRF11", comDate: "2026-12-30", payDate: "2027-01-15", value: 0.1 }, // future payment
      ],
      txs,
      [{ ticker: "MXRF11", amount: 10, pay_date: "2026-07-15" }],
      "2026-12-23",
    );
    expect(out).toHaveLength(1);
    expect(out[0]).toMatchObject({
      ticker: "MXRF11",
      pay_date: "2026-08-14",
      quantity: 100,
      amount: 11,
    });
  });

  it("ignores payments older than the requested month window", () => {
    const out = paidDividendsToSync(
      [{ ticker: "MXRF11", comDate: "2026-06-30", payDate: "2025-10-15", value: 0.1 }],
      [
        {
          ticker: "MXRF11",
          kind: "buy",
          quantity: 100,
          price: 10,
          fees: 0,
          trade_date: "2025-01-01",
        },
      ],
      [],
      "2026-12-23",
      12,
    );
    expect(out).toEqual([]);
  });
});
