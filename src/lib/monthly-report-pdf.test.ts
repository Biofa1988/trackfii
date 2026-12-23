import { describe, expect, it } from "vitest";
import { buildMonthlyReport, type MonthlyReportInput } from "./monthly-report";
import { buildMonthlyReportPdf } from "./monthly-report-pdf";

function makeInput(): MonthlyReportInput {
  return {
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
    ],
    totals: {
      patrimony: 9000,
      invested: 7000,
      gain: 2000,
      gainPct: 0.2857,
      income12m: 595,
      monthlyIncome: 50,
      yieldOnCost: 0.085,
      dividendsReceived: 595,
      totalGain: 2500,
      totalGainPct: 0.3571,
    },
    income: {
      monthlyIncome: 50,
      income12m: 595,
      yieldOnCost: 0.085,
      source: "fund",
      months: [
        { month: "2026-11", label: "nov/26", total: 49 },
        { month: "2026-12", label: "dez/26", total: 50 },
      ],
    },
    history: [
      { month: "2026-11", marketValue: 8500, invested: 7000, covered: 1, total: 1 },
      { month: "2026-12", marketValue: 9000, invested: 7000, covered: 1, total: 1 },
    ],
    transactions: [
      {
        ticker: "HGLG11",
        kind: "buy",
        quantity: 50,
        price: 140,
        fees: 5,
        trade_date: "2026-12-01",
      },
    ],
    dividends: [{ ticker: "HGLG11", amount: 50, pay_date: "2026-12-20" }],
    alerts: [{ ticker: "HGLG11", kind: "price", active: true }],
    triggeredAlerts: [],
    quotes: { warning: null, errors: [], sources: { b3: 1 } },
  };
}

function pdfPrefix(blob: Blob): Promise<string> {
  return new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onload = () => resolve(String(reader.result).slice(0, 5));
    reader.onerror = () => reject(reader.error);
    reader.readAsText(blob);
  });
}

describe("buildMonthlyReportPdf", () => {
  it("renders a valid PDF with the report filename", async () => {
    const report = buildMonthlyReport(makeInput());
    const result = await buildMonthlyReportPdf(report);
    expect(result.filename).toBe("trackfii-relatorio-mensal-2026-12.pdf");
    expect(result.pageCount).toBeGreaterThanOrEqual(1);
    expect(result.blob.size).toBeGreaterThan(5_000);
    expect(await pdfPrefix(result.blob)).toBe("%PDF-");
  });

  it("renders an empty portfolio report without throwing", async () => {
    const report = buildMonthlyReport({
      generatedAt: "2026-12-23T15:00:00.000Z",
      referenceMonth: "2026-12",
      goal: 0,
      positions: [],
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
      history: [],
      transactions: [],
      dividends: [],
      alerts: [],
      triggeredAlerts: [],
    });
    const result = await buildMonthlyReportPdf(report);
    expect(result.blob.size).toBeGreaterThan(3_000);
    expect(await pdfPrefix(result.blob)).toBe("%PDF-");
  });
});
