import { createFileRoute, Link } from "@tanstack/react-router";
import { queryOptions, useSuspenseQuery } from "@tanstack/react-query";
import { ArrowLeft, Bell, ExternalLink, FileText, Plus, Sparkles } from "lucide-react";
import { getFiiDetail } from "@/lib/market.functions";
import { evaluateRadarScore, isB3Open, monthLabel } from "@/lib/fii";
import {
  formatBRL,
  formatCompactBRL,
  formatDate,
  formatDateTime,
  formatDateTimeBR,
  formatDecimal,
  formatNumber,
  formatPctValue,
} from "@/lib/format";
import { quoteTrust } from "@/lib/quote-trust";
import { useQuotes } from "@/hooks/use-portfolio";
import { useMarket } from "@/hooks/use-market";
import { useScoreWeights } from "@/hooks/use-score-weights";
import { Button } from "@/components/ui/button";
import { ScoreBadge } from "@/components/app/market";
import { PriceBadge } from "@/components/app/ui";
import { PriceCeilingCard } from "@/components/app/price-ceiling";
import { DividendBars } from "@/components/app/charts";
import { ScoreBreakdown } from "@/components/app/score-breakdown";
import { TransactionDialog } from "@/components/app/TransactionDialog";

const detailQuery = (ticker: string) =>
  queryOptions({
    queryKey: ["fii", ticker],
    queryFn: () => getFiiDetail({ data: { ticker } }),
    staleTime: 15 * 60 * 1000,
  });

export const Route = createFileRoute("/_authenticated/fii/$ticker")({
  params: {
    parse: (p) => ({ ticker: p.ticker.toUpperCase() }),
    stringify: (p) => ({ ticker: p.ticker }),
  },
  head: ({ params }) => ({
    meta: [
      { title: `${params.ticker} — indicadores e dividendos | TrackFii` },
      {
        name: "description",
        content: `Cotação, dividend yield, P/VP, vacância, proventos e fatos relevantes do ${params.ticker}.`,
      },
      { property: "og:title", content: `${params.ticker} — TrackFii` },
      {
        property: "og:description",
        content: `Cotação, dividend yield, P/VP, vacância, proventos e fatos relevantes do ${params.ticker}.`,
      },
    ],
  }),
  loader: ({ context, params }) => context.queryClient.ensureQueryData(detailQuery(params.ticker)),
  errorComponent: ({ error }) => (
    <div className="surface p-6 text-sm" role="alert">
      Não foi possível carregar este FII. {error instanceof Error ? error.message : ""}
      <div className="mt-4">
        <Link to="/mercado" className="text-primary">
          Voltar ao ranking
        </Link>
      </div>
    </div>
  ),
  component: FiiPage,
});

function FiiPage() {
  const { ticker } = Route.useParams();
  const { data } = useSuspenseQuery(detailQuery(ticker));
  const quotes = useQuotes([ticker]);
  const live = quotes.data?.quotes[ticker];
  const market = useMarket();
  const row = market.byTicker.get(ticker);
  const d = data.detail;
  const weights = useScoreWeights();

  if (!d) {
    return (
      <div className="surface p-6">
        <p className="font-semibold">{data.error ?? "FII não encontrado."}</p>
        <Link to="/mercado" className="mt-3 inline-block text-sm text-primary">
          Voltar ao ranking
        </Link>
      </div>
    );
  }

  const price = live?.price ?? d.price;
  const change = live?.changePercent ?? d.changeDay;
  const trust = live
    ? quoteTrust({
        source: live.source,
        updatedAt: live.updatedAt,
        stale: live.stale,
        marketOpen: isB3Open(new Date()),
      })
    : null;
  const facts = {
    dy: d.dy,
    liquidity: row?.liquidity ?? d.avgVolume2m,
    pvp: d.pvp,
    ffoYield: d.ffoYield,
    vacancy: d.vacancy,
    properties: d.properties,
    capRate: d.capRate,
    marketValue: d.marketValue,
  };
  const score = evaluateRadarScore(facts, weights);

  // Dividends per share, last 12 payments in chronological order.
  const last12 = data.dividends.slice(0, 12).reverse();
  const chart = last12.map((x) => ({
    label: x.payDate ? monthLabel(x.payDate.slice(0, 7)) : "—",
    total: x.value,
  }));
  const lastDiv = data.dividends[0];
  const today = new Date().toISOString().slice(0, 10);
  const nextPay = data.dividends.find((x) => x.payDate && x.payDate >= today);

  return (
    <div className="grid gap-6">
      <Link
        to="/mercado"
        className="inline-flex items-center gap-1 text-sm text-muted-foreground hover:text-foreground"
      >
        <ArrowLeft className="size-4" /> Ranking
      </Link>

      <section className="surface-highlight p-5 md:p-7">
        <div className="flex flex-wrap items-start justify-between gap-4">
          <div className="min-w-0">
            <h1 className="text-3xl font-semibold">{ticker}</h1>
            <p className="mt-1 text-sm text-muted-foreground">{d.name}</p>
            <p className="mt-1 text-xs text-muted-foreground">
              {[d.segment, d.mandate, d.management && `Gestão ${d.management.toLowerCase()}`]
                .filter(Boolean)
                .join(" · ")}
            </p>
          </div>
          <ScoreBadge score={score.score} label={score.label} size="lg" coverage={score.coverage} />
        </div>
        <div className="mt-5 flex flex-wrap items-end gap-x-4 gap-y-1">
          <span className="num text-4xl font-semibold">
            {price != null ? formatBRL(price) : "—"}
          </span>
          {change != null && (
            <span
              className={`num text-sm font-semibold ${change >= 0 ? "text-gain" : "text-loss"}`}
            >
              {change >= 0 ? "▲" : "▼"} {formatPctValue(Math.abs(change))} hoje
            </span>
          )}
          <span className="inline-flex flex-wrap items-center gap-1.5 text-xs text-muted-foreground">
            {trust ? (
              <>
                <PriceBadge trust={trust} />
                <span>
                  {trust.updatedAt
                    ? `${formatDateTimeBR(trust.updatedAt)} (Brasília)`
                    : trust.provider}
                </span>
              </>
            ) : d.lastQuoteDate ? (
              `Fechamento de ${formatDate(d.lastQuoteDate)}`
            ) : (
              ""
            )}
          </span>
        </div>
        <div className="mt-5 flex flex-wrap gap-2">
          <TransactionDialog
            existingTickers={[ticker]}
            defaultTicker={ticker}
            trigger={
              <Button variant="hero">
                <Plus /> Adicionar à carteira
              </Button>
            }
          />
          <Button variant="soft" asChild>
            <Link to="/metas">
              <Bell /> Criar alerta
            </Link>
          </Button>
          <Button variant="ghost" asChild>
            <Link to="/assistente" search={{ q: `Analise o ${ticker}` }}>
              <Sparkles /> Perguntar à IA
            </Link>
          </Button>
        </div>
      </section>

      <PriceCeilingCard price={price} dividendPerShare12m={d.dividendPerShare12m} />

      <section className="surface p-5">
        <h2 className="font-semibold">Composição do score TrackFii</h2>
        <p className="mt-1 text-xs text-muted-foreground">
          Score calculado com pesos configuráveis no Radar. Não é recomendação de compra ou venda.
        </p>
        <div className="mt-4">
          <ScoreBreakdown result={score} />
        </div>
      </section>

      <section className="grid grid-cols-2 gap-3 sm:grid-cols-3 lg:grid-cols-4">
        <Metric label="Dividend Yield 12m" value={formatPctValue(d.dy)} tone="gain" />
        <Metric
          label="P/VP"
          value={formatDecimal(d.pvp)}
          hint={
            d.bookValuePerShare != null ? `VP/cota ${formatBRL(d.bookValuePerShare)}` : undefined
          }
        />
        <Metric label="Liquidez diária" value={formatCompactBRL(row?.liquidity ?? d.avgVolume2m)} />
        <Metric
          label="Vacância média"
          value={(d.properties ?? 0) > 0 ? formatPctValue(d.vacancy, 1) : "—"}
          hint={d.properties ? `${formatNumber(d.properties)} imóveis` : "Sem imóveis físicos"}
        />
        <Metric label="Patrimônio líquido" value={formatCompactBRL(d.netEquity)} />
        <Metric label="Valor de mercado" value={formatCompactBRL(d.marketValue)} />
        <Metric label="Nº de cotas" value={d.shares != null ? formatNumber(d.shares) : "—"} />
        <Metric
          label="Dividendos/cota 12m"
          value={d.dividendPerShare12m != null ? formatBRL(d.dividendPerShare12m) : "—"}
        />
        <Metric
          label="Último provento"
          value={lastDiv ? formatBRL(lastDiv.value) : "—"}
          hint={lastDiv?.payDate ? `pago em ${formatDate(lastDiv.payDate)}` : undefined}
        />
        <Metric
          label="Próximo pagamento"
          value={nextPay?.payDate ? formatDate(nextPay.payDate) : "—"}
          hint={nextPay ? `${formatBRL(nextPay.value)}/cota` : "ainda não anunciado"}
        />
        <Metric label="FFO Yield" value={formatPctValue(d.ffoYield)} />
        <Metric
          label="Mín · Máx 52 sem."
          value={
            d.min52w != null && d.max52w != null
              ? `${formatDecimal(d.min52w)} · ${formatDecimal(d.max52w)}`
              : "—"
          }
        />
      </section>

      <section className="surface p-5">
        <h2 className="font-semibold">Proventos por cota</h2>
        {chart.length === 0 ? (
          <p className="mt-3 text-sm text-muted-foreground">Sem histórico de proventos.</p>
        ) : (
          <>
            <div className="mt-3">
              <DividendBars data={chart} perShare />
            </div>
            <ul className="mt-3 divide-y divide-border text-sm">
              {data.dividends.slice(0, 12).map((x, i) => (
                <li key={i} className="flex items-center justify-between py-2">
                  <span className="text-muted-foreground">
                    Data com {x.comDate ? formatDate(x.comDate) : "—"} · pago{" "}
                    {x.payDate ? formatDate(x.payDate) : "—"}
                  </span>
                  <span className="num font-semibold text-gain">{formatBRL(x.value)}</span>
                </li>
              ))}
            </ul>
          </>
        )}
      </section>

      <section className="surface p-5">
        <h2 className="font-semibold">Fatos relevantes e comunicados</h2>
        {data.facts.length === 0 ? (
          <p className="mt-3 text-sm text-muted-foreground">Nenhum documento encontrado.</p>
        ) : (
          <ul className="mt-3 divide-y divide-border text-sm">
            {data.facts.slice(0, 15).map((f) => (
              <li key={f.id}>
                <a
                  href={f.url}
                  target="_blank"
                  rel="noreferrer"
                  className="flex items-center justify-between gap-3 py-2.5 hover:text-primary"
                >
                  <span className="flex items-center gap-2">
                    <FileText className="size-4 text-primary" /> {f.kind}
                  </span>
                  <span className="num flex items-center gap-1 text-xs text-muted-foreground">
                    {formatDateTime(f.date)} <ExternalLink className="size-3" />
                  </span>
                </a>
              </li>
            ))}
          </ul>
        )}
      </section>

      <p className="text-xs text-muted-foreground">
        Indicadores: Fundamentus · Documentos: B3 Fundos.NET · Cotação: Yahoo Finance e brapi (B3).
        Não é recomendação de investimento.
      </p>
    </div>
  );
}

function Metric({
  label,
  value,
  hint,
  tone,
}: {
  label: string;
  value: string;
  hint?: string | undefined;
  tone?: "gain" | undefined;
}) {
  return (
    <div className="surface min-w-0 p-4">
      <p className="text-[11px] font-medium uppercase tracking-wider text-muted-foreground">
        {label}
      </p>
      <p
        className={`num mt-1.5 truncate text-lg font-semibold ${tone === "gain" ? "text-gain" : ""}`}
      >
        {value}
      </p>
      {hint && <p className="mt-0.5 truncate text-[11px] text-muted-foreground">{hint}</p>}
    </div>
  );
}
