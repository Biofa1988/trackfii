import { describe, expect, it } from "vitest";
import { isValidDateISO, validateDividend, validateTrade } from "./validation";
import type { TxInput } from "./fii";

const buy = (over: Partial<TxInput> = {}): TxInput => ({
  ticker: "HGLG11",
  kind: "buy",
  quantity: 100,
  price: 10,
  fees: 0,
  trade_date: "2026-01-10",
  ...over,
});

const trade = (over: Partial<Parameters<typeof validateTrade>[0]> = {}) => ({
  ticker: "HGLG11",
  kind: "buy" as const,
  quantity: 10,
  price: 10,
  fees: 0,
  trade_date: "2026-02-01",
  ...over,
});

describe("isValidDateISO", () => {
  it("accepts real dates, including leap days", () => {
    expect(isValidDateISO("2026-12-03")).toBe(true);
    expect(isValidDateISO("2024-02-29")).toBe(true);
  });

  it("rejects impossible or malformed dates", () => {
    expect(isValidDateISO("2026-02-31")).toBe(false);
    expect(isValidDateISO("2026-13-01")).toBe(false);
    expect(isValidDateISO("03/12/2026")).toBe(false);
    expect(isValidDateISO("")).toBe(false);
  });
});

describe("validateTrade", () => {
  it("accepts a normal buy", () => {
    expect(validateTrade(trade(), { today: "2026-03-01" }).ok).toBe(true);
  });

  it("rejects invalid ticker, quantity, price and fees", () => {
    const result = validateTrade(trade({ ticker: "XX", quantity: 0, price: -1, fees: -0.5 }), {
      today: "2026-03-01",
    });
    expect(result.ok).toBe(false);
    expect(result.errors).toHaveLength(4);
  });

  it("rejects future dates", () => {
    const result = validateTrade(trade({ trade_date: "2026-03-02" }), { today: "2026-03-01" });
    expect(result.ok).toBe(false);
    expect(result.errors.join(" ")).toContain("futura");
  });

  it("rejects an impossible calendar date", () => {
    expect(validateTrade(trade({ trade_date: "2026-02-31" }), { today: "2026-03-01" }).ok).toBe(
      false,
    );
  });

  it("allows a sell backed by the position on that date", () => {
    const result = validateTrade(trade({ kind: "sell", quantity: 60, trade_date: "2026-02-01" }), {
      today: "2026-03-01",
      history: [buy()],
    });
    expect(result.ok).toBe(true);
  });

  it("blocks a sell bigger than the position on that date", () => {
    const result = validateTrade(trade({ kind: "sell", quantity: 150, trade_date: "2026-02-01" }), {
      today: "2026-03-01",
      history: [buy()],
    });
    expect(result.ok).toBe(false);
    expect(result.errors.join(" ")).toContain("não é possível vender");
  });

  it("blocks a sell dated before the position existed", () => {
    const result = validateTrade(trade({ kind: "sell", quantity: 10, trade_date: "2025-12-01" }), {
      today: "2026-03-01",
      history: [buy()],
    });
    expect(result.ok).toBe(false);
    expect(result.errors.join(" ")).toContain("não tinha cotas");
  });

  it("skips the availability check when there is no history (B3 import)", () => {
    const result = validateTrade(trade({ kind: "sell", quantity: 999 }), { today: "2026-03-01" });
    expect(result.ok).toBe(true);
  });
});

describe("validateDividend", () => {
  it("accepts a positive amount with a future pay date", () => {
    expect(validateDividend({ ticker: "HGLG11", amount: 12.5, pay_date: "2026-12-20" }).ok).toBe(
      true,
    );
  });

  it("rejects zero, negative and invalid dates", () => {
    expect(validateDividend({ ticker: "HGLG11", amount: 0, pay_date: "2026-12-20" }).ok).toBe(
      false,
    );
    expect(validateDividend({ ticker: "HGLG11", amount: -1, pay_date: "2026-12-20" }).ok).toBe(
      false,
    );
    expect(validateDividend({ ticker: "HGLG11", amount: 10, pay_date: "2026-02-31" }).ok).toBe(
      false,
    );
  });

  it("rejects an invalid ticker", () => {
    expect(validateDividend({ ticker: "XX", amount: 10, pay_date: "2026-12-20" }).ok).toBe(false);
  });
});
