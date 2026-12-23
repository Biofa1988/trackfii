import { createServerFn } from "@tanstack/react-start";
import { requireSupabaseAuth } from "@/integrations/supabase/auth-middleware";
import {
  b3Quote,
  brapiQuote,
  normalizeApiToken,
  quoteCacheMs,
  yahooQuote,
  type Quote,
  type QuotesResult,
} from "./quotes";
import { createRateLimiter } from "./rate-limit";

export type { Quote, QuotesResult, QuoteSource } from "./quotes";

const B3_URL = "https://cotacao.b3.com.br/mds/api/v1/instrumentQuotation";
const BRAPI_URL = "https://brapi.dev/api/quote";
const YAHOO_URL = "https://query1.finance.yahoo.com/v8/finance/chart";
const HEADERS = {
  "User-Agent": "Mozilla/5.0 (compatible; TrackFii/1.0)",
  Accept: "application/json",
};
const TIMEOUT_MS = 8000;

/** Per-ticker cache shared by every user of the worker, so one page view does not cost one API request. */
const cache = new Map<string, { at: number; quote: Quote }>();
/** brapi free plan has a small monthly quota and 1 concurrent request; when it refuses we stop asking for a while. */
const BRAPI_BLOCK_MS = 30 * 60 * 1000;
let brapiBlockedUntil = 0;
let brapiBlockReason: string | null = null;

/** Stops one client from forcing external quote requests in a loop; cached quotes are still served. */
const quotesLimiter = createRateLimiter({ windowMs: 10 * 60 * 1000, max: 60 });

function blockBrapi(reason: string) {
  brapiBlockedUntil = Date.now() + BRAPI_BLOCK_MS;
  brapiBlockReason = reason;
}

async function fetchJson(
  url: string,
  init?: RequestInit,
): Promise<{ ok: boolean; status: number; json: unknown; retryAfter: number | null }> {
  const res = await fetch(url, {
    ...init,
    headers: { ...HEADERS, ...(init?.headers ?? {}) },
    signal: AbortSignal.timeout(TIMEOUT_MS),
  });
  const text = await res.text();
  let json: unknown = null;
  try {
    json = text ? JSON.parse(text) : null;
  } catch {
    json = null;
  }
  const retryAfterHeader = res.headers.get("retry-after");
  const retryAfter = retryAfterHeader ? Number(retryAfterHeader) : null;
  return {
    ok: res.ok,
    status: res.status,
    json,
    retryAfter: Number.isFinite(retryAfter) ? retryAfter : null,
  };
}

/**
 * Quotes for the portfolio and alert tickers.
 *
 * The official B3 quote endpoint answers first (free, no token, real-time during the trading session);
 * Yahoo Finance (free, ~15 min delay, no quota) is the fallback for tickers B3 cannot answer, then brapi
 * with the BRAPI_TOKEN/BRAPI_API_KEY secret, and the last close cached in `fii_market` (Fundamentus) is
 * the last resort. This keeps the portfolio priced even when a provider is missing, refused or out of
 * quota — the old flow returned nothing and the UI silently fell back to the average price.
 */
export const getQuotes = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .inputValidator((input: { tickers: string[] }) => ({
    tickers: Array.from(
      new Set(
        (Array.isArray(input?.tickers) ? input.tickers : [])
          .map((t) => String(t).trim().toUpperCase())
          .filter((t) => /^[A-Z]{4}\d{1,2}[A-Z]?$/.test(t)),
      ),
    ).slice(0, 40),
  }))
  .handler(async ({ data, context }): Promise<QuotesResult> => {
    const token = normalizeApiToken(process.env["BRAPI_TOKEN"] ?? process.env["BRAPI_API_KEY"]);
    const externalAllowed = quotesLimiter.take(context.userId);
    if (Date.now() >= brapiBlockedUntil) brapiBlockReason = null;
    const now = new Date();
    const quotes: Record<string, Quote> = {};
    const pending: string[] = [];

    for (const ticker of data.tickers) {
      const hit = cache.get(ticker);
      if (hit && now.getTime() - hit.at < quoteCacheMs(now, hit.quote.source))
        quotes[ticker] = hit.quote;
      else pending.push(ticker);
    }

    const remember = (ticker: string, quote: Quote) => {
      quotes[ticker] = quote;
      cache.set(ticker, { at: Date.now(), quote });
    };

    // 1) Official B3 quote: free, no token, updates during the session (no 15 min delay like Yahoo).
    let b3Failures = 0;
    if (externalAllowed) {
      for (let i = 0; i < pending.length; i += 5) {
        await Promise.all(
          pending.slice(i, i + 5).map(async (ticker) => {
            try {
              const r = await fetchJson(`${B3_URL}/${ticker}`);
              const quote = r.ok ? b3Quote(r.json) : null;
              if (quote) remember(ticker, quote);
              else b3Failures++;
            } catch (e) {
              console.error(`B3 quote failed for ${ticker}`, e);
              b3Failures++;
            }
          }),
        );
      }
    }

    // 2) Yahoo Finance for whatever B3 could not answer (free, no quota, ~15 min delay).
    const afterB3 = pending.filter((t) => !quotes[t]);
    let yahooFailures = 0;
    let yahooUsed = 0;
    if (externalAllowed && afterB3.length > 0) {
      for (let i = 0; i < afterB3.length; i += 5) {
        await Promise.all(
          afterB3.slice(i, i + 5).map(async (ticker) => {
            try {
              const r = await fetchJson(`${YAHOO_URL}/${ticker}.SA?range=1d&interval=1m`);
              const quote = r.ok ? yahooQuote(r.json) : null;
              if (quote) {
                remember(ticker, quote);
                yahooUsed++;
              } else {
                yahooFailures++;
              }
            } catch (e) {
              console.error(`Yahoo quote failed for ${ticker}`, e);
              yahooFailures++;
            }
          }),
        );
      }
    }

    // 3) brapi for whatever B3 and Yahoo could not answer, while the key keeps working.
    const afterYahoo = pending.filter((t) => !quotes[t]);
    let brapiUsed = 0;
    if (externalAllowed && token && afterYahoo.length > 0 && Date.now() >= brapiBlockedUntil) {
      for (const ticker of afterYahoo) {
        if (Date.now() < brapiBlockedUntil) break;
        try {
          // Free plan: one ticker per request and one request at a time, so this stays sequential.
          const r = await fetchJson(`${BRAPI_URL}/${ticker}`, {
            headers: { Authorization: `Bearer ${token}` },
          });
          if (r.status === 401) {
            blockBrapi("401");
            console.error("brapi refused the token [401]: check BRAPI_TOKEN in Secrets");
            break;
          }
          if (r.status === 403) {
            blockBrapi("403");
            console.error("brapi plan does not allow quotes [403]");
            break;
          }
          if (r.status === 429) {
            blockBrapi("429");
            console.error(`brapi rate limit [429]: retry-after ${r.retryAfter ?? "?"}s`);
            break;
          }
          const quote = r.ok ? brapiQuote(r.json) : null;
          if (quote) {
            remember(ticker, quote);
            brapiUsed++;
          } else {
            console.error(`brapi returned no quote for ${ticker} [${r.status}]`);
          }
        } catch (e) {
          console.error(`brapi request failed for ${ticker}`, e);
        }
      }
    }

    // 4) Last resort: the last close already cached from Fundamentus (one row per fund, ~1 day old at most).
    const afterBrapi = pending.filter((t) => !quotes[t]);
    if (afterBrapi.length > 0) {
      const { data: rows, error } = await context.supabase
        .from("fii_market")
        .select("ticker, price, updated_at")
        .in("ticker", afterBrapi);
      if (error) console.error("fii_market read failed", error);
      for (const row of rows ?? []) {
        const price = row.price == null ? null : Number(row.price);
        if (price != null && price > 0 && !quotes[row.ticker]) {
          remember(row.ticker, {
            price,
            changePercent: null,
            name: null,
            updatedAt: row.updated_at,
            source: "close",
          });
        }
      }
    }

    const unresolved = data.tickers.filter((t) => !quotes[t]);
    const closeOnly = data.tickers.filter((t) => quotes[t]?.source === "close").length;

    let warning: string | null = null;
    if (brapiBlockReason === "429")
      warning = "limite de requisições da brapi atingido — cotações via B3 e Yahoo Finance.";
    else if (brapiBlockReason === "401")
      warning = "a chave da brapi foi recusada (401) — cotações via B3 e Yahoo Finance.";
    else if (brapiBlockReason === "403")
      warning = "o plano da brapi não libera cotações — usando B3 e Yahoo Finance.";
    else if (b3Failures > 0 && yahooUsed > 0 && brapiUsed > 0)
      warning =
        "B3 indisponível para alguns fundos — usando Yahoo Finance (atraso de ~15 min) e brapi.";
    else if (b3Failures > 0 && yahooUsed > 0)
      warning = "B3 indisponível para alguns fundos — usando Yahoo Finance (atraso de ~15 min).";
    else if (b3Failures > 0 && brapiUsed > 0)
      warning = "B3 indisponível para alguns fundos — usando brapi.";
    else if (b3Failures > 0 && yahooFailures > 0 && !token)
      warning = "B3 e Yahoo Finance indisponíveis e brapi não configurada (BRAPI_TOKEN).";

    return {
      configured: token != null,
      quotes,
      errors: unresolved.map((t) => `${t}: sem cotação`),
      warning:
        closeOnly === 0
          ? warning
          : `${warning ? `${warning} ` : ""}${closeOnly} fundo(s) usando o último fechamento.`,
    };
  });
