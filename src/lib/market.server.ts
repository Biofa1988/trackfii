// Server-only helpers: load with `await import("./market.server")` inside server function handlers.
import { supabaseAdmin } from "@/integrations/supabase/client.server";
import {
  decodeLatin1,
  parseDividends,
  parseFacts,
  parseMarketTable,
  type DividendEvent,
  type FactItem,
  type MarketRow,
} from "./fundamentus";

export const FUNDAMENTUS = "https://www.fundamentus.com.br";
export const HEADERS = { "User-Agent": "Mozilla/5.0 (compatible; TrackFii/1.0)", Accept: "text/html,application/json" };

export async function fetchLatin1(url: string): Promise<string> {
  const res = await fetch(url, { headers: HEADERS });
  if (!res.ok) throw new Error(`${url} → ${res.status}`);
  return decodeLatin1(new Uint8Array(await res.arrayBuffer()));
}

const dividendCache = new Map<string, { at: number; events: DividendEvent[] }>();
const DIVIDEND_TTL_MS = 30 * 60 * 1000;

/**
 * Public dividend history per fund (Fundamentus), cached for 30 minutes.
 * Shared by the "proventos a receber" query and the assistant's income estimate, so both read the
 * same source the Carteira/Resumo screens use.
 */
export async function fetchFundDividends(tickers: string[]): Promise<{ ticker: string; events: DividendEvent[] }[]> {
  const now = Date.now();
  const results = await Promise.allSettled(
    tickers.map(async (t) => {
      const hit = dividendCache.get(t);
      if (hit && now - hit.at < DIVIDEND_TTL_MS) return { ticker: t, events: hit.events };
      const events = parseDividends(await fetchLatin1(`${FUNDAMENTUS}/fii_proventos.php?papel=${t}&tipo=2`)).slice(0, 24);
      dividendCache.set(t, { at: now, events });
      return { ticker: t, events };
    }),
  );
  const failed = results.filter((r) => r.status === "rejected").length;
  if (failed > 0) console.error("dividend fetch failed for", failed, "of", tickers.length, "tickers");
  return results.flatMap((r) => (r.status === "fulfilled" ? [r.value] : []));
}

const factsCache = new Map<string, { at: number; items: FactItem[] }>();
const FACTS_TTL_MS = 30 * 60 * 1000;

/**
 * Recent material facts per fund (Fundamentus), cached for 30 minutes per ticker.
 * Used by TrackFii AI so it can reference recent fund announcements without hammering Fundamentus.
 */
export async function fetchFundFacts(
  tickers: string[],
  perTickerLimit = 4,
): Promise<FactItem[]> {
  const now = Date.now();
  const unique = Array.from(new Set(tickers)).slice(0, 8);
  const results = await Promise.allSettled(
    unique.map(async (t) => {
      const hit = factsCache.get(t);
      if (hit && now - hit.at < FACTS_TTL_MS) return hit.items.slice(0, perTickerLimit);
      const items = parseFacts(
        await fetchLatin1(`${FUNDAMENTUS}/fii_fatos_relevantes.php?papel=${t}`),
        t,
      ).slice(0, 10);
      factsCache.set(t, { at: now, items });
      return items.slice(0, perTickerLimit);
    }),
  );
  const failed = results.filter((r) => r.status === "rejected").length;
  if (failed > 0) console.error("facts fetch failed for", failed, "of", unique.length, "tickers");
  return results
    .flatMap((r) => (r.status === "fulfilled" ? r.value : []))
    .sort((a, b) => b.date.localeCompare(a.date));
}

/** Records a data refresh outcome for the admin panel. Never throws. */
export async function logSync(source: string, ok: boolean, rows: number | null, message: string | null) {
  try {
    const { error } = await supabaseAdmin.from("sync_log").insert({ source, ok, rows, message: message?.slice(0, 500) ?? null });
    if (error) console.error("sync_log insert failed", error);
  } catch (e) {
    console.error("sync_log insert failed", e);
  }
}

/** Scrapes the Fundamentus FII table and upserts it into the shared market table. Throws on failure (after logging it). */
export async function refreshMarket(): Promise<{ rows: MarketRow[]; updatedAt: string }> {
  try {
    const rows = parseMarketTable(await fetchLatin1(`${FUNDAMENTUS}/fii_resultado.php`));
    if (rows.length < 50) throw new Error(`Tabela de mercado incompleta (${rows.length} linhas)`);
    const now = new Date().toISOString();
    const { error } = await supabaseAdmin.from("fii_market").upsert(
      rows.map((r) => ({
        ticker: r.ticker,
        segment: r.segment,
        price: r.price,
        ffo_yield: r.ffoYield,
        dy_12m: r.dy,
        pvp: r.pvp,
        market_value: r.marketValue,
        liquidity: r.liquidity,
        properties: r.properties == null ? null : Math.round(r.properties),
        cap_rate: r.capRate,
        vacancy: r.vacancy,
        updated_at: now,
      })),
    );
    if (error) throw new Error(`Falha ao salvar: ${error.message}`);
    await logSync("Indicadores (Fundamentus)", true, rows.length, null);
    return { rows, updatedAt: now };
  } catch (e) {
    await logSync("Indicadores (Fundamentus)", false, null, e instanceof Error ? e.message : String(e));
    throw e;
  }
}
