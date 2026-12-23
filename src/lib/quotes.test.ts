import { describe, expect, it } from "vitest";
import {
  b3Quote,
  b3TimestampToIso,
  brapiQuote,
  normalizeApiToken,
  quoteCacheMs,
  yahooQuote,
} from "./quotes";

describe("API token cleanup", () => {
  it("trims spaces and strips quotes pasted around the key", () => {
    expect(normalizeApiToken('  "abc123"  ')).toBe("abc123");
    expect(normalizeApiToken("'abc123'")).toBe("abc123");
    expect(normalizeApiToken("abc123")).toBe("abc123");
  });
  it("treats blank and missing keys as not configured", () => {
    expect(normalizeApiToken(null)).toBeNull();
    expect(normalizeApiToken(undefined)).toBeNull();
    expect(normalizeApiToken("   ")).toBeNull();
    expect(normalizeApiToken('""')).toBeNull();
  });
});

describe("quote cache window", () => {
  it("keeps the official B3 quote for 45 seconds while B3 is open", () => {
    // Wed 12:00 BRT: just under the 60 s client refresh so each refresh fetches a new price.
    expect(quoteCacheMs(new Date("2026-12-02T15:00:00Z"), "b3")).toBe(45_000);
    expect(quoteCacheMs(new Date("2026-12-02T15:00:00Z"))).toBe(45_000);
  });
  it("keeps delayed fallbacks for 5 minutes while B3 is open", () => {
    const open = new Date("2026-12-02T15:00:00Z");
    expect(quoteCacheMs(open, "yahoo")).toBe(5 * 60_000);
    expect(quoteCacheMs(open, "brapi")).toBe(5 * 60_000);
    expect(quoteCacheMs(open, "close")).toBe(5 * 60_000);
  });
  it("keeps quotes for 30 minutes outside trading hours", () => {
    expect(quoteCacheMs(new Date("2026-12-02T23:00:00Z"))).toBe(30 * 60_000); // Wed 20:00 BRT
    expect(quoteCacheMs(new Date("2026-12-05T15:00:00Z"), "b3")).toBe(30 * 60_000); // Saturday
  });
});

describe("B3 official quote parsing", () => {
  const payload = (overrides: Record<string, unknown> = {}) => ({
    BizSts: { cd: "OK" },
    Msg: { dtTm: "2026-12-23 14:25:06" },
    Trad: [
      {
        scty: {
          SctyQtn: { curPrc: 148.36, prcFlcn: 0.9869988 },
          mkt: { nm: "Vista" },
          symb: "HGLG11",
          desc: "FII HGLG PAXCI",
        },
        ttlQty: 8951,
      },
    ],
    ...overrides,
  });

  it("converts the B3 São Paulo timestamp to ISO UTC", () => {
    expect(b3TimestampToIso("2026-12-23 14:25:06")).toBe("2026-12-23T17:25:06.000Z");
    expect(b3TimestampToIso("")).toBeNull();
    expect(b3TimestampToIso(undefined)).toBeNull();
    expect(b3TimestampToIso("not-a-date")).toBeNull();
  });

  it("reads price, change, name, time and source", () => {
    const q = b3Quote(payload());
    expect(q).toEqual({
      price: 148.36,
      changePercent: 0.9869988,
      name: "FII HGLG PAXCI",
      updatedAt: "2026-12-23T17:25:06.000Z",
      source: "b3",
    });
  });

  it("prefers the Vista market when the ticker has more than one trade line", () => {
    const q = b3Quote(
      payload({
        Trad: [
          {
            scty: {
              SctyQtn: { curPrc: 99, prcFlcn: 0 },
              mkt: { nm: "BMF" },
              desc: "OTHER",
            },
          },
          {
            scty: {
              SctyQtn: { curPrc: 148.36, prcFlcn: 0.98 },
              mkt: { nm: "Vista" },
              desc: "FII HGLG PAXCI",
            },
          },
        ],
      }),
    );
    expect(q?.price).toBe(148.36);
    expect(q?.name).toBe("FII HGLG PAXCI");
  });

  it("returns null for unknown tickers, errors or a missing/zero price", () => {
    expect(b3Quote(null)).toBeNull();
    expect(b3Quote(payload({ BizSts: { cd: "ERROR" } }))).toBeNull();
    expect(
      b3Quote(payload({ Trad: [{ scty: { SctyQtn: { curPrc: 0 }, mkt: { nm: "Vista" } } }] })),
    ).toBeNull();
    expect(b3Quote(payload({ Trad: [] }))).toBeNull();
  });
});

describe("Yahoo Finance quote parsing", () => {
  const payload = (meta: Record<string, unknown>) => ({ chart: { result: [{ meta }] } });

  it("reads price, change, name and time", () => {
    const q = yahooQuote(
      payload({
        regularMarketPrice: 143.51,
        regularMarketChangePercent: -1.658,
        regularMarketTime: 1796159040,
        longName: "Cshg Logistica FII",
      }),
    );
    expect(q).toMatchObject({
      price: 143.51,
      changePercent: -1.658,
      name: "Cshg Logistica FII",
      source: "yahoo",
    });
    expect(q?.updatedAt).toBe(new Date(1796159040 * 1000).toISOString());
  });

  it("derives the change from the previous close when the feed omits the percentage", () => {
    const q = yahooQuote(
      payload({ regularMarketPrice: 110, chartPreviousClose: 100, shortName: "FII X" }),
    );
    expect(q?.changePercent).toBeCloseTo(10);
    expect(q?.name).toBe("FII X");
  });

  it("returns null when the payload has no usable price", () => {
    expect(yahooQuote(null)).toBeNull();
    expect(yahooQuote({ chart: { result: [] } })).toBeNull();
    expect(yahooQuote(payload({ regularMarketPrice: 0 }))).toBeNull();
  });
});

describe("brapi quote parsing", () => {
  it("reads the flat results payload", () => {
    const q = brapiQuote({
      results: [
        {
          symbol: "HGLG11",
          regularMarketPrice: 143.51,
          regularMarketChangePercent: -1.65,
          longName: "Patria Log FII",
          regularMarketTime: "2026-12-01T21:30:30.000Z",
        },
      ],
    });
    expect(q).toMatchObject({
      price: 143.51,
      changePercent: -1.65,
      name: "Patria Log FII",
      source: "brapi",
    });
  });
  it("returns null when the ticker has no quote", () => {
    expect(brapiQuote({ results: [] })).toBeNull();
    expect(brapiQuote({ error: true })).toBeNull();
  });
});
