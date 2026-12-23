// Pure helpers for the quote pipeline: token cleanup, cache window and response parsing.
// No I/O here — see quotes.functions.ts for the providers, covered by quotes.test.ts.

import { isB3Open } from "./fii";

export type QuoteSource = "b3" | "brapi" | "yahoo" | "close";

export interface Quote {
  price: number;
  changePercent: number | null;
  name: string | null;
  updatedAt: string | null;
  /** Which feed answered: official B3 quote, brapi (token), Yahoo Finance (free) or the last close from Fundamentus. */
  source: QuoteSource;
  /** True when this is an older quote kept while the refresh failed. */
  stale?: boolean;
}

export interface QuotesResult {
  configured: boolean;
  quotes: Record<string, Quote>;
  errors: string[];
  /** Provider problem worth showing to the user (brapi refused, Yahoo down, only closes available). */
  warning: string | null;
}

/** Keys pasted in the dashboard often arrive wrapped in quotes or with spaces around them. */
export function normalizeApiToken(raw: string | null | undefined): string | null {
  if (raw == null) return null;
  const token = raw
    .trim()
    .replace(/^["'`]+|["'`]+$/g, "")
    .trim();
  return token === "" ? null : token;
}

/**
 * Server cache window per ticker. The official B3 quote updates during the trading session, so it is
 * cached for 45 s while B3 is open (just under the 60 s client refresh, so each refresh actually
 * fetches). Delayed fallbacks (Yahoo/brapi/close) publish every 15–30 min and keep a 5 min window
 * while B3 is open; outside trading hours the last close is kept for 30 minutes.
 */
export function quoteCacheMs(now: Date, source: QuoteSource = "b3"): number {
  if (!isB3Open(now)) return 30 * 60_000;
  return source === "b3" ? 45_000 : 5 * 60_000;
}

/** B3 returns its time in São Paulo local time without offset ("2026-12-23 14:25:07") → ISO UTC. */
export function b3TimestampToIso(raw: string | null | undefined): string | null {
  const m = /^(\d{4})-(\d{2})-(\d{2})[ T](\d{2}):(\d{2}):(\d{2})/.exec(String(raw ?? "").trim());
  if (!m) return null;
  const time = Date.parse(`${m[1]}-${m[2]}-${m[3]}T${m[4]}:${m[5]}:${m[6]}-03:00`);
  return Number.isFinite(time) ? new Date(time).toISOString() : null;
}

interface B3Payload {
  BizSts?: { cd?: string };
  Msg?: { dtTm?: string };
  Trad?: Array<{
    scty?: {
      SctyQtn?: { curPrc?: number; prcFlcn?: number };
      mkt?: { nm?: string };
      symb?: string;
      desc?: string;
    };
  }>;
}

/**
 * Official B3 quote payload (`cotacao.b3.com.br/mds/api/v1/instrumentQuotation/{TICKER}`) → quote.
 * Prefers the "Vista" market when the ticker has more than one trade line; returns null for
 * unknown tickers (`BizSts.cd !== "OK"`) or a missing/zero price so the next provider can answer.
 */
export function b3Quote(json: unknown): Quote | null {
  const data = json as B3Payload | null;
  if (!data || data.BizSts?.cd !== "OK") return null;
  const trades = Array.isArray(data.Trad) ? data.Trad : [];
  const valid = trades.filter((t) => {
    const price = t.scty?.SctyQtn?.curPrc;
    return typeof price === "number" && price > 0;
  });
  const row = valid.find((t) => t.scty?.mkt?.nm === "Vista") ?? valid[0];
  const q = row?.scty?.SctyQtn;
  if (!q || typeof q.curPrc !== "number" || !(q.curPrc > 0)) return null;
  const name = row?.scty?.desc?.replace(/\s+/g, " ").trim();
  return {
    price: q.curPrc,
    changePercent: typeof q.prcFlcn === "number" ? q.prcFlcn : null,
    name: name ? name : null,
    updatedAt: b3TimestampToIso(data.Msg?.dtTm),
    source: "b3",
  };
}

interface YahooMeta {
  regularMarketPrice?: number;
  regularMarketChangePercent?: number;
  regularMarketTime?: number;
  chartPreviousClose?: number;
  previousClose?: number;
  longName?: string;
  shortName?: string;
}

/** Yahoo Finance chart payload (`/v8/finance/chart/{TICKER}.SA?range=1d`) → quote. */
export function yahooQuote(json: unknown): Quote | null {
  const meta = (json as { chart?: { result?: Array<{ meta?: YahooMeta }> } })?.chart?.result?.[0]
    ?.meta;
  if (!meta || typeof meta.regularMarketPrice !== "number" || !(meta.regularMarketPrice > 0))
    return null;
  const previous =
    typeof meta.chartPreviousClose === "number" ? meta.chartPreviousClose : meta.previousClose;
  const changePercent =
    typeof meta.regularMarketChangePercent === "number"
      ? meta.regularMarketChangePercent
      : typeof previous === "number" && previous > 0
        ? ((meta.regularMarketPrice - previous) / previous) * 100
        : null;
  return {
    price: meta.regularMarketPrice,
    changePercent,
    name: meta.longName ?? meta.shortName ?? null,
    updatedAt:
      typeof meta.regularMarketTime === "number"
        ? new Date(meta.regularMarketTime * 1000).toISOString()
        : null,
    source: "yahoo",
  };
}

interface BrapiRow {
  regularMarketPrice?: number;
  regularMarketChangePercent?: number;
  shortName?: string;
  longName?: string;
  regularMarketTime?: string;
}

/** brapi `/api/quote/{TICKER}` payload → quote. */
export function brapiQuote(json: unknown): Quote | null {
  const row = (json as { results?: BrapiRow[] })?.results?.[0];
  if (!row || typeof row.regularMarketPrice !== "number" || !(row.regularMarketPrice > 0))
    return null;
  return {
    price: row.regularMarketPrice,
    changePercent:
      typeof row.regularMarketChangePercent === "number" ? row.regularMarketChangePercent : null,
    name: row.longName ?? row.shortName ?? null,
    updatedAt: row.regularMarketTime ?? null,
    source: "brapi",
  };
}
