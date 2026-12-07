import { createServerFn } from "@tanstack/react-start";
import { requireSupabaseAuth } from "@/integrations/supabase/auth-middleware";
import {
  decodeLatin1,
  parseDetail,
  parseDividends,
  parseFacts,
  parseFnet,
  type DividendEvent,
  type FactItem,
  type FiiDetail,
  type MarketRow,
} from "./fundamentus";
import { createRateLimiter } from "./rate-limit";

const FUNDAMENTUS = "https://www.fundamentus.com.br";
const FNET = "https://fnet.bmfbovespa.com.br/fnet/publico/pesquisarGerenciadorDocumentosDados";
const HEADERS = {
  "User-Agent": "Mozilla/5.0 (compatible; TrackFii/1.0)",
  Accept: "text/html,application/json",
};
const MARKET_TTL_MS = 30 * 60 * 1000;
const TICKER_RE = /^[A-Z]{4}\d{1,2}[A-Z]?$/;

/** A user can trigger a Fundamentus refresh at most this often; cached reads are always served. */
const marketRefreshLimiter = createRateLimiter({ windowMs: 10 * 60 * 1000, max: 10 });
/** Detail/dividends/facts each fetch Fundamentus/B3 directly, so they share a per-user budget. */
const externalLookupLimiter = createRateLimiter({ windowMs: 10 * 60 * 1000, max: 120 });

async function fetchLatin1(url: string): Promise<string> {
  const res = await fetch(url, { headers: HEADERS });
  if (!res.ok) throw new Error(`${url} → ${res.status}`);
  return decodeLatin1(new Uint8Array(await res.arrayBuffer()));
}

function cleanTicker(raw: unknown): string {
  const t = String(raw ?? "")
    .trim()
    .toUpperCase();
  if (!TICKER_RE.test(t)) throw new Error("Ticker inválido");
  return t;
}

export interface MarketResult {
  rows: MarketRow[];
  updatedAt: string | null;
  stale: boolean;
}

type DbRow = {
  ticker: string;
  segment: string | null;
  price: number | null;
  ffo_yield: number | null;
  dy_12m: number | null;
  pvp: number | null;
  market_value: number | null;
  liquidity: number | null;
  properties: number | null;
  cap_rate: number | null;
  vacancy: number | null;
  updated_at: string;
};

const n = (v: unknown) => (v == null ? null : Number(v));
function fromDb(r: DbRow): MarketRow {
  return {
    ticker: r.ticker,
    segment: r.segment,
    price: n(r.price),
    ffoYield: n(r.ffo_yield),
    dy: n(r.dy_12m),
    pvp: n(r.pvp),
    marketValue: n(r.market_value),
    liquidity: n(r.liquidity),
    properties: n(r.properties),
    capRate: n(r.cap_rate),
    vacancy: n(r.vacancy),
  };
}

/** All listed FIIs with indicators. Cached in the shared market table and refreshed from Fundamentus at most every 30 minutes. */
export const getMarket = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .handler(async ({ context }): Promise<MarketResult> => {
    const { data, error } = await context.supabase.from("fii_market").select("*");
    if (error) console.error("fii_market read failed", error);
    const cached = (data ?? []) as DbRow[];
    const newest = cached.reduce<string | null>(
      (m, r) => (!m || r.updated_at > m ? r.updated_at : m),
      null,
    );
    const fresh = newest != null && Date.now() - new Date(newest).getTime() < MARKET_TTL_MS;
    if (fresh) return { rows: cached.map(fromDb), updatedAt: newest, stale: false };
    if (!marketRefreshLimiter.take(context.userId)) {
      return { rows: cached.map(fromDb), updatedAt: newest, stale: true };
    }

    try {
      // Market data is shared, read-only for users; only the server writes it.
      const { refreshMarket } = await import("./market.server");
      const r = await refreshMarket();
      return { rows: r.rows, updatedAt: r.updatedAt, stale: false };
    } catch (e) {
      console.error("Market refresh failed", e);
      return { rows: cached.map(fromDb), updatedAt: newest, stale: true };
    }
  });

export interface FiiDetailResult {
  detail: FiiDetail | null;
  dividends: DividendEvent[];
  facts: FactItem[];
  error: string | null;
}

/** One fund: indicators, dividend history and material facts. */
export const getFiiDetail = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .inputValidator((input: { ticker: string }) => ({ ticker: cleanTicker(input?.ticker) }))
  .handler(async ({ data, context }): Promise<FiiDetailResult> => {
    const t = data.ticker;
    if (!externalLookupLimiter.take(context.userId)) {
      return {
        detail: null,
        dividends: [],
        facts: [],
        error: "Muitas consultas em sequência. Aguarde alguns minutos e tente de novo.",
      };
    }
    const [det, div, fac] = await Promise.allSettled([
      fetchLatin1(`${FUNDAMENTUS}/detalhes.php?papel=${t}`),
      fetchLatin1(`${FUNDAMENTUS}/fii_proventos.php?papel=${t}&tipo=2`),
      fetchLatin1(`${FUNDAMENTUS}/fii_fatos_relevantes.php?papel=${t}`),
    ]);
    const detail = det.status === "fulfilled" ? parseDetail(t, det.value) : null;
    if (det.status === "rejected") console.error("detail fetch failed", det.reason);
    const found = detail && (detail.price != null || detail.name != null);
    return {
      detail: found ? detail : null,
      dividends: div.status === "fulfilled" ? parseDividends(div.value).slice(0, 60) : [],
      facts: fac.status === "fulfilled" ? parseFacts(fac.value, t).slice(0, 30) : [],
      error:
        det.status === "rejected"
          ? "Não foi possível carregar os dados agora."
          : found
            ? null
            : "FII não encontrado.",
    };
  });

export interface RecentDividend extends DividendEvent {
  ticker: string;
}

/**
 * Recent dividend history (announced and paid) for the user's funds. Feeds "proventos a receber":
 * anything announced with a future payment date shows up, and when a fund has not announced yet the
 * client projects the next payment from this history. Cached per ticker for 30 minutes.
 */
export const getRecentDividends = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .inputValidator((input: { tickers: string[] }) => ({
    tickers: Array.from(
      new Set(
        (input?.tickers ?? []).map((t) => String(t).toUpperCase()).filter((t) => TICKER_RE.test(t)),
      ),
    ).slice(0, 20),
  }))
  .handler(
    async ({ data, context }): Promise<{ items: RecentDividend[]; error: string | null }> => {
      if (data.tickers.length === 0) return { items: [], error: null };
      if (!externalLookupLimiter.take(context.userId)) {
        return { items: [], error: "Muitas consultas em sequência. Aguarde alguns minutos." };
      }
      const { fetchFundDividends } = await import("./market.server");
      const results = await fetchFundDividends(data.tickers);
      const items = results.flatMap((r) => r.events.map((e) => ({ ...e, ticker: r.ticker })));
      return {
        items,
        error: results.length === 0 ? "Não foi possível carregar os proventos agora." : null,
      };
    },
  );

/** Latest material facts across all FIIs (B3 Fundos.NET), optional keyword on the trading name. */
export const getMarketFacts = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .inputValidator((input: { page?: number; keyword?: string }) => ({
    page: Math.max(0, Math.min(50, Math.floor(Number(input?.page) || 0))),
    keyword: String(input?.keyword ?? "")
      .replace(/[^\p{L}\p{N} ]/gu, "")
      .trim()
      .slice(0, 40),
  }))
  .handler(
    async ({
      data,
      context,
    }): Promise<{ items: FactItem[]; total: number; error: string | null }> => {
      if (!externalLookupLimiter.take(context.userId)) {
        return {
          items: [],
          total: 0,
          error: "Muitas consultas em sequência. Aguarde alguns minutos.",
        };
      }
      const size = 20;
      const params = new URLSearchParams({
        d: "1",
        s: String(data.page * size),
        l: String(size),
        "o[0][dataEntrega]": "desc",
        tipoFundo: "1",
        idCategoriaDocumento: "1",
        isSession: "false",
      });
      if (data.keyword) params.set("palavraChave", data.keyword);
      try {
        const res = await fetch(`${FNET}?${params}`, {
          headers: { ...HEADERS, "X-Requested-With": "XMLHttpRequest" },
        });
        if (!res.ok) throw new Error(`fnet ${res.status}`);
        const json = (await res.json()) as { data?: never[]; recordsTotal?: number };
        return { items: parseFnet(json), total: Number(json.recordsTotal ?? 0), error: null };
      } catch (e) {
        console.error("fnet fetch failed", e);
        return {
          items: [],
          total: 0,
          error: "A B3 não respondeu agora. Tente de novo em instantes.",
        };
      }
    },
  );

/** Material facts for the user's funds (one Fundamentus page per fund). */
export const getPortfolioFacts = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .inputValidator((input: { tickers: string[] }) => ({
    tickers: Array.from(
      new Set(
        (input?.tickers ?? []).map((t) => String(t).toUpperCase()).filter((t) => TICKER_RE.test(t)),
      ),
    ).slice(0, 20),
  }))
  .handler(async ({ data, context }): Promise<{ items: FactItem[] }> => {
    if (!externalLookupLimiter.take(context.userId)) return { items: [] };
    const results = await Promise.allSettled(
      data.tickers.map(async (t) =>
        parseFacts(await fetchLatin1(`${FUNDAMENTUS}/fii_fatos_relevantes.php?papel=${t}`), t),
      ),
    );
    const items = results.flatMap((r) => (r.status === "fulfilled" ? r.value.slice(0, 10) : []));
    items.sort((a, b) => b.date.localeCompare(a.date));
    return { items: items.slice(0, 40) };
  });

export interface TickerEvents {
  dividend: {
    key: string;
    date: string;
    value: number;
    comDate: string | null;
    payDate: string | null;
  } | null;
  fact: { key: string; date: string; kind: string; url: string } | null;
}

/** Latest announced dividend and latest material fact per fund, for "novo provento" / "novo fato relevante" alerts. */
export const getTickerEvents = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .inputValidator((input: { tickers: string[] }) => ({
    tickers: Array.from(
      new Set(
        (input?.tickers ?? []).map((t) => String(t).toUpperCase()).filter((t) => TICKER_RE.test(t)),
      ),
    ).slice(0, 20),
  }))
  .handler(async ({ data, context }): Promise<Record<string, TickerEvents>> => {
    if (data.tickers.length === 0) return {};
    if (!externalLookupLimiter.take(context.userId)) return {};
    const out: Record<string, TickerEvents> = {};
    await Promise.all(
      data.tickers.map(async (t) => {
        const [div, fac] = await Promise.allSettled([
          fetchLatin1(`${FUNDAMENTUS}/fii_proventos.php?papel=${t}&tipo=2`),
          fetchLatin1(`${FUNDAMENTUS}/fii_fatos_relevantes.php?papel=${t}`),
        ]);
        const divs = div.status === "fulfilled" ? parseDividends(div.value) : [];
        const latestDiv = divs
          .map((d) => ({ ...d, date: d.comDate ?? d.payDate ?? "" }))
          .filter((d) => d.date)
          .sort((a, b) => b.date.localeCompare(a.date))[0];
        const facts = fac.status === "fulfilled" ? parseFacts(fac.value, t) : [];
        const latestFact = [...facts].sort((a, b) => b.date.localeCompare(a.date))[0];
        out[t] = {
          dividend: latestDiv
            ? {
                key: `${latestDiv.date}|${latestDiv.value}`,
                date: latestDiv.date,
                value: latestDiv.value,
                comDate: latestDiv.comDate,
                payDate: latestDiv.payDate,
              }
            : null,
          fact: latestFact
            ? {
                key: latestFact.id,
                date: latestFact.date,
                kind: latestFact.kind,
                url: latestFact.url,
              }
            : null,
        };
      }),
    );
    return out;
  });
