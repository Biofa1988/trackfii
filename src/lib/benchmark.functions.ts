import { createServerFn } from "@tanstack/react-start";
import { requireSupabaseAuth } from "@/integrations/supabase/auth-middleware";
import {
  buildComparison,
  lastMonths,
  parseB3IndexYear,
  parseYahooMonthlySeries,
  type BenchmarkPoint,
  type MonthSeries,
} from "./benchmark";
import { portfolioHistory, type PortfolioHistoryPoint } from "./dashboard";
import { computePositions, type TxInput, type TxKind } from "./fii";

export interface BenchmarkResult {
  points: BenchmarkPoint[];
  included: string[];
  excluded: string[];
  error: string | null;
  /** Monthly portfolio value from the real closes, for the patrimony evolution chart. */
  history: PortfolioHistoryPoint[];
  /** Why the value series is unavailable, when it is. */
  historyError: string | null;
}

const UA = { "User-Agent": "Mozilla/5.0 (compatible; TrackFii/1.0)", Accept: "application/json" };

async function fetchJson(url: string): Promise<unknown> {
  const res = await fetch(url, { headers: UA });
  if (!res.ok) throw new Error(`${new URL(url).host} → ${res.status}`);
  return res.json();
}

/** B3 official IFIX daily values for one year (month closes). */
async function ifixYear(year: number): Promise<MonthSeries> {
  const payload = btoa(JSON.stringify({ language: "pt-br", index: "IFIX", year: String(year) }));
  return parseB3IndexYear(
    await fetchJson(
      `https://sistemaswebb3-listados.b3.com.br/indexStatisticsProxy/IndexCall/GetPortfolioDay/${payload}`,
    ),
    year,
  );
}

/** Current holdings vs IFIX over the last 12 months, both as total return (dividends included). */
export const getBenchmark = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .handler(async ({ context }): Promise<BenchmarkResult> => {
    const { data: txs, error } = await context.supabase
      .from("transactions")
      .select("ticker, kind, quantity, price, fees, trade_date");
    if (error) throw new Error("Não foi possível ler sua carteira.");
    const txInputs: TxInput[] = (txs ?? []).map((t) => ({
      ticker: t.ticker,
      kind: t.kind as TxKind,
      quantity: Number(t.quantity),
      price: Number(t.price),
      fees: Number(t.fees),
      trade_date: t.trade_date,
    }));
    const candidates = computePositions(txInputs)
      .filter((p) => p.quantity > 0)
      .slice(0, 30)
      .filter((p) => /^[A-Z]{4}[0-9]{1,2}[A-Z]?$/.test(p.ticker))
      .map((p) => ({ ticker: p.ticker, quantity: p.quantity }));

    // Only symbols present in our B3 fund catalogue may become outbound Yahoo paths.
    let holdings: { ticker: string; quantity: number }[] = [];
    if (candidates.length > 0) {
      const { data: knownFunds, error: marketError } = await context.supabase
        .from("fii_market")
        .select("ticker")
        .in("ticker", candidates.map((p) => p.ticker));
      if (marketError) throw new Error("Não foi possível validar os fundos da carteira.");
      const knownTickers = new Set((knownFunds ?? []).map((f) => f.ticker));
      holdings = candidates.filter((p) => knownTickers.has(p.ticker));
    }

    const months = lastMonths(new Date());
    const years = Array.from(new Set(months.map((m) => Number(m.slice(0, 4)))));
    const { logSync } = await import("./market.server");

    let ifix: MonthSeries = new Map();
    let ifixError: string | null = null;
    try {
      const parts = await Promise.all(years.map(ifixYear));
      ifix = new Map(parts.flatMap((p) => [...p]));
      if (!months.every((m) => ifix.has(m))) throw new Error("IFIX incompleto");
    } catch (e) {
      ifixError = e instanceof Error ? e.message : String(e);
      await logSync("IFIX (B3)", false, null, ifixError);
    }

    const prices: Record<string, MonthSeries> = {};
    /** Raw closes per ticker, used for the market value (the adjusted series is for total return). */
    const closes: Record<string, Record<string, number>> = {};
    const failed: string[] = [];
    // Small batches keep the price source from rate limiting us.
    for (let i = 0; i < holdings.length; i += 5) {
      await Promise.all(
        holdings.slice(i, i + 5).map(async (h) => {
          try {
            const series = parseYahooMonthlySeries(
              await fetchJson(
                `https://query1.finance.yahoo.com/v8/finance/chart/${h.ticker}.SA?range=2y&interval=1mo`,
              ),
            );
            prices[h.ticker] = series.adjusted.size > 0 ? series.adjusted : series.close;
            closes[h.ticker] = Object.fromEntries(series.close);
          } catch (e) {
            failed.push(`${h.ticker}: ${e instanceof Error ? e.message : String(e)}`);
          }
        }),
      );
    }
    if (failed.length)
      await logSync(
        "Histórico de cotações",
        false,
        holdings.length - failed.length,
        failed.join("; "),
      );

    const r = buildComparison(months, holdings, prices, ifix);
    const history = portfolioHistory(months, txInputs, closes);
    const historyError =
      history.some((p) => p.marketValue != null) || holdings.length === 0
        ? null
        : "Histórico de cotações indisponível agora.";
    return {
      ...r,
      error: ifixError
        ? "O IFIX não está disponível agora."
        : holdings.length && !r.included.length
          ? "Histórico de cotações indisponível agora."
          : null,
      history,
      historyError,
    };
  });
