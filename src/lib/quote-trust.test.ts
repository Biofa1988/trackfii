import { describe, expect, it } from "vitest";
import { quoteAgeMinutes, quoteTrust, REALTIME_MAX_AGE_MIN } from "./quote-trust";

const NOW = new Date("2026-12-03T15:00:00-03:00");
const minutesAgo = (minutes: number) => new Date(NOW.getTime() - minutes * 60_000).toISOString();

describe("quoteAgeMinutes", () => {
  it("computes the age of the provider timestamp", () => {
    expect(quoteAgeMinutes(minutesAgo(10), NOW)).toBe(10);
  });

  it("returns null for missing or invalid timestamps", () => {
    expect(quoteAgeMinutes(null, NOW)).toBeNull();
    expect(quoteAgeMinutes("not-a-date", NOW)).toBeNull();
  });

  it("never returns a negative age for a future timestamp", () => {
    expect(quoteAgeMinutes(minutesAgo(-5), NOW)).toBe(0);
  });
});

describe("quoteTrust", () => {
  it("treats a recent official B3 quote as real-time while B3 is open", () => {
    const trust = quoteTrust({
      source: "b3",
      updatedAt: minutesAgo(1),
      marketOpen: true,
      now: NOW,
    });
    expect(trust.status).toBe("realtime");
    expect(trust.provider).toBe("B3");
    expect(trust.label).toBe("B3 · tempo real");
    expect(trust.isDelayed).toBe(false);
  });

  it("labels the B3 quote as a closing price after B3 closes", () => {
    const trust = quoteTrust({
      source: "b3",
      updatedAt: minutesAgo(5),
      marketOpen: false,
      now: NOW,
    });
    expect(trust.status).toBe("close");
    expect(trust.label).toBe("B3 · fechamento");
    expect(trust.isDelayed).toBe(true);
  });

  it("labels an old B3 quote as delayed while B3 is open", () => {
    const old = quoteTrust({
      source: "b3",
      updatedAt: minutesAgo(REALTIME_MAX_AGE_MIN + 1),
      marketOpen: true,
      now: NOW,
    });
    const missing = quoteTrust({
      source: "b3",
      updatedAt: null,
      marketOpen: true,
      now: NOW,
    });
    expect(old.status).toBe("delayed");
    expect(old.label).toBe("B3 · atrasada");
    expect(missing.status).toBe("delayed");
  });

  it("never calls Yahoo real-time, even with a fresh timestamp", () => {
    const trust = quoteTrust({
      source: "yahoo",
      updatedAt: minutesAgo(1),
      marketOpen: true,
      now: NOW,
    });
    expect(trust.status).toBe("delayed");
    expect(trust.label).toBe("Yahoo · atrasada");
    expect(trust.provider).toBe("Yahoo Finance");
    expect(trust.isDelayed).toBe(true);
    expect(trust.note).toContain("15 minutos");
  });

  it("treats a recent brapi quote as real-time while B3 is open", () => {
    const trust = quoteTrust({
      source: "brapi",
      updatedAt: minutesAgo(REALTIME_MAX_AGE_MIN),
      marketOpen: true,
      now: NOW,
    });
    expect(trust.status).toBe("realtime");
    expect(trust.label).toBe("brapi · tempo real");
    expect(trust.isDelayed).toBe(false);
  });

  it("does not call brapi real-time when B3 is closed", () => {
    const trust = quoteTrust({
      source: "brapi",
      updatedAt: minutesAgo(1),
      marketOpen: false,
      now: NOW,
    });
    expect(trust.status).toBe("delayed");
    expect(trust.isDelayed).toBe(true);
  });

  it("does not call brapi real-time when the timestamp is old or missing", () => {
    const old = quoteTrust({
      source: "brapi",
      updatedAt: minutesAgo(REALTIME_MAX_AGE_MIN + 1),
      marketOpen: true,
      now: NOW,
    });
    const missing = quoteTrust({
      source: "brapi",
      updatedAt: null,
      marketOpen: true,
      now: NOW,
    });
    expect(old.status).toBe("delayed");
    expect(missing.status).toBe("delayed");
  });

  it("marks the Fundamentus close as a closing price, not an intraday quote", () => {
    const trust = quoteTrust({
      source: "close",
      updatedAt: minutesAgo(30),
      marketOpen: true,
      now: NOW,
    });
    expect(trust.status).toBe("close");
    expect(trust.label).toBe("Fundamentus · fechamento");
    expect(trust.isDelayed).toBe(true);
  });

  it("marks a failed refresh as stale and says so", () => {
    const trust = quoteTrust({
      source: "yahoo",
      updatedAt: minutesAgo(20),
      stale: true,
      marketOpen: true,
      now: NOW,
    });
    expect(trust.status).toBe("stale");
    expect(trust.label).toBe("Yahoo · sem atualização");
    expect(trust.note).toContain("falhou");
  });

  it("does not present manual prices or average cost as market quotes", () => {
    const manual = quoteTrust({ source: "manual", updatedAt: null, marketOpen: true, now: NOW });
    const cost = quoteTrust({ source: "cost", updatedAt: null, marketOpen: true, now: NOW });
    expect(manual.status).toBe("manual");
    expect(manual.isDelayed).toBe(true);
    expect(cost.status).toBe("cost");
    expect(cost.label).toBe("Preço médio");
  });
});
