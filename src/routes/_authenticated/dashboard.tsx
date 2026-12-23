import { useState } from "react";
import { createFileRoute, Link } from "@tanstack/react-router";
import { useSuspenseQuery } from "@tanstack/react-query";
import { BellRing, Coins, Landmark, Percent, Plus, TrendingUp, Wallet } from "lucide-react";
import { useAlertEvents } from "@/hooks/use-ticker-events";
import { useDashboardMetrics } from "@/hooks/use-dashboard-metrics";
import { useIncomeSummary } from "@/hooks/use-income";
import type { MonthlyReportInput } from "@/lib/monthly-report";
import {
  alertsQuery,
  assetsQuery,
  dividendsQuery,
  settingsQuery,
  transactionsQuery,
} from "@/lib/queries";
import { goalProgress } from "@/lib/fii";
import { describeAlert, useAlertEvaluator } from "@/hooks/use-alert-eval";
import { formatBRL, formatPct, formatSignedPct } from "@/lib/format";
import { periodLabel, type DashboardPeriod } from "@/lib/dashboard";
import { Button } from "@/components/ui/button";
import { Progress } from "@/components/ui/progress";
import { EmptyState, PriceBadge, QuotesStatus } from "@/components/app/ui";
import { AllocationDonut, DividendBars } from "@/components/app/charts";
import { BenchmarkSection } from "@/components/app/BenchmarkSection";
import { UpcomingDividends } from "@/components/app/UpcomingDividends";
import { TransactionDialog } from "@/components/app/TransactionDialog";
import { KpiGrid } from "@/components/app/dashboard/KpiGrid";
import { PeriodFilter } from "@/components/app/dashboard/PeriodFilter";
import { PatrimonyChart } from "@/components/app/dashboard/PatrimonyChart";
import { MonthlyReportButton } from "@/components/app/MonthlyReportButton";

export const Route = createFileRoute("/_authenticated/dashboard")({
  head: () => ({
    meta: [
      { title: "Resumo — TrackFii" },
      {
        name: "description",
        content: "Patrimônio, rentabilidade e renda passiva da sua carteira de FIIs.",
      },
      { property: "og:title", content: "Resumo — TrackFii" },
      {
        property: "og:description",
        content: "Patrimônio, rentabilidade e renda passiva da sua carteira de FIIs.",
      },
    ],
  }),
  loader: ({ context }) =>
    Promise.all([
      context.queryClient.ensureQueryData(transactionsQuery),
      context.queryClient.ensureQueryData(assetsQuery),
      context.queryClient.ensureQueryData(dividendsQuery),
      context.queryClient.ensureQueryData(settingsQuery),
      context.queryClient.ensureQueryData(alertsQuery),
    ]),
  component: Dashboard,
});

function Dashboard() {
  const [period, setPeriod] = useState<DashboardPeriod>(12);
  const m = useDashboardMetrics(period);
  const { p, income } = m;
  const { totals, positions } = p;
  // The report always covers 12 months, regardless of the chart filter selected on the dashboard.
  const reportIncome = useIncomeSummary(p, 12);

  const { data: alerts } = useSuspenseQuery(alertsQuery);
  const evaluate = useAlertEvaluator(p, useAlertEvents(alerts));
  const triggered = alerts.filter((a) => evaluate(a).hit);

  const reportInput: MonthlyReportInput = {
    generatedAt: new Date().toISOString(),
    goal: p.goal,
    positions: positions.map((x) => ({
      ticker: x.ticker,
      segment: x.segment,
      quantity: x.quantity,
      avgPrice: x.avgPrice,
      price: x.price,
      priceSource: x.priceSource,
      marketValue: x.marketValue,
      invested: x.invested,
      gain: x.gain,
      gainPct: x.gainPct,
      dividends12m: x.dividends12m,
      fundDividends12m: x.fundDividends12m,
      totalGain: x.totalGain,
      totalGainPct: x.totalGainPct,
    })),
    totals: {
      patrimony: totals.patrimony,
      invested: totals.invested,
      gain: totals.gain,
      gainPct: totals.gainPct,
      income12m: reportIncome.income12m,
      monthlyIncome: reportIncome.monthlyIncome,
      yieldOnCost: reportIncome.yieldOnCost,
      dividendsReceived: totals.dividendsReceived,
      totalGain: totals.totalGain,
      totalGainPct: totals.totalGainPct,
    },
    income: {
      monthlyIncome: reportIncome.monthlyIncome,
      income12m: reportIncome.income12m,
      yieldOnCost: reportIncome.yieldOnCost,
      source: reportIncome.source,
      months: reportIncome.months,
      loading: reportIncome.loading,
      hasData: reportIncome.hasData,
    },
    history: m.bench.data?.history ?? [],
    transactions: p.transactions.map((t) => ({
      ticker: t.ticker,
      kind: t.kind,
      quantity: Number(t.quantity),
      price: Number(t.price),
      fees: Number(t.fees),
      trade_date: t.trade_date,
    })),
    dividends: p.dividends.map((d) => ({
      ticker: d.ticker,
      amount: Number(d.amount),
      pay_date: d.pay_date,
    })),
    alerts: alerts.map((a) => ({ ticker: a.ticker, kind: a.kind, active: a.active })),
    triggeredAlerts: triggered.map((a) => ({
      ticker: a.ticker,
      description: describeAlert(a),
      current: evaluate(a).current,
    })),
    quotes: {
      marketOpen: p.quotesState.marketOpen,
      updatedAt: p.quotesState.updatedAt,
      warning: p.quotesState.warning,
      errors: p.quotesState.errors,
      sources: p.quotesState.sources,
    },
  };

  const bySegment = Object.values(
    positions.reduce<Record<string, { name: string; value: number }>>((acc, x) => {
      const entry = (acc[x.segment] ??= { name: x.segment, value: 0 });
      entry.value += x.marketValue;
      return acc;
    }, {}),
  ).sort((a, b) => b.value - a.value);

  const progress = goalProgress(income.monthlyIncome, p.goal);
  const lastHistory = m.history.at(-1);
  const missingFunds = lastHistory ? Math.max(0, lastHistory.total - lastHistory.covered) : 0;
  const ret = m.periodReturn;

  if (positions.length === 0) {
    return (
      <div className="animate-rise">
        <h1 className="mb-6 text-2xl font-semibold md:text-3xl">Resumo</h1>
        <EmptyState
          icon={<Wallet className="size-6" />}
          title="Sua carteira está vazia"
          text="Registre sua primeira compra de FII para ver patrimônio, rentabilidade e proventos aqui."
          action={
            <TransactionDialog
              existingTickers={[]}
              trigger={
                <Button variant="hero">
                  <Plus /> Adicionar primeira compra
                </Button>
              }
            />
          }
        />
      </div>
    );
  }

  return (
    <div className="grid gap-6">
      <section className="surface-highlight animate-rise p-5 md:p-7">
        <div className="flex flex-wrap items-start justify-between gap-4">
          <div className="min-w-0">
            <p className="text-xs font-medium uppercase tracking-wider text-muted-foreground">
              Patrimônio atual
            </p>
            <p className="num mt-2 text-3xl font-semibold leading-none sm:text-4xl md:text-5xl">
              {formatBRL(totals.patrimony)}
            </p>
            <div className="mt-3 flex flex-wrap items-center gap-x-4 gap-y-1 text-sm">
              <span className={totals.gain >= 0 ? "text-gain" : "text-loss"}>
                <span className="num font-semibold">{formatBRL(totals.gain)}</span> (
                {formatSignedPct(totals.gainPct)})
              </span>
              <span className="text-muted-foreground">Investido {formatBRL(totals.invested)}</span>
              <span className="text-muted-foreground">· {positions.length} fundos</span>
            </div>
            <p className="mt-2 text-xs text-muted-foreground">
              Com proventos recebidos:{" "}
              <span
                className={`num font-semibold ${totals.totalGain >= 0 ? "text-gain" : "text-loss"}`}
              >
                {formatBRL(totals.totalGain)} ({formatSignedPct(totals.totalGainPct)})
              </span>{" "}
              · {formatBRL(totals.dividendsReceived)} em proventos
            </p>
          </div>
          <div className="flex flex-wrap items-center gap-2">
            <MonthlyReportButton
              input={reportInput}
              disabled={m.historyLoading || reportIncome.loading}
            />
            <PeriodFilter value={period} onChange={setPeriod} />
          </div>
        </div>
      </section>

      <QuotesStatus
        hasPositions
        className=""
        marketOpen={p.quotesState.marketOpen}
        sources={p.quotesState.sources}
        warning={p.quotesState.warning}
        loading={p.quotesState.loading}
        errors={p.quotesState.errors}
        updatedAt={p.quotesState.updatedAt}
        onRefresh={() => p.quotesState.refetch()}
      />

      {triggered.length > 0 && (
        <Link
          to="/metas"
          className="flex items-start gap-3 rounded-xl border border-primary/40 bg-primary/10 p-4 text-sm"
        >
          <BellRing className="mt-0.5 size-4 shrink-0 text-primary" />
          <span>
            <strong>{triggered.length} alerta(s) atingido(s):</strong>{" "}
            {triggered.map((a) => `${a.ticker} ${describeAlert(a)}`).join(" · ")}
          </span>
        </Link>
      )}

      <KpiGrid
        items={[
          {
            label: "Patrimônio investido",
            value: formatBRL(totals.invested),
            hint: `custo das ${positions.length} posições atuais`,
            icon: <Landmark className="size-4" />,
          },
          {
            label: "Patrimônio atual",
            value: formatBRL(totals.patrimony),
            hint: "valor de mercado das posições",
            icon: <Wallet className="size-4" />,
          },
          {
            label: "Rentabilidade total",
            value: `${formatBRL(totals.totalGain)} · ${formatSignedPct(totals.totalGainPct)}`,
            hint: "inclui proventos recebidos",
            tone: totals.totalGain >= 0 ? "gain" : "loss",
            icon: <TrendingUp className="size-4" />,
          },
          {
            label: "Dividend yield 12m",
            value: formatPct(m.dy12m),
            hint: `yield on cost ${formatPct(income.yieldOnCost)}`,
            icon: <Percent className="size-4" />,
          },
          {
            label: "Renda mensal estimada",
            value: formatBRL(income.monthlyIncome),
            hint:
              income.source === "fund"
                ? "média dos últimos 3 meses pagos"
                : "média dos 3 meses registrados",
            icon: <Coins className="size-4" />,
          },
        ]}
      />

      <UpcomingDividends portfolio={p} compact />

      <div className="grid gap-6 lg:grid-cols-5">
        <section className="surface min-w-0 p-5 lg:col-span-3">
          <div className="mb-4 flex flex-wrap items-start justify-between gap-2">
            <div>
              <h2 className="text-lg font-semibold">Evolução patrimonial</h2>
              <p className="mt-1 text-xs text-muted-foreground">
                Fechamentos mensais reais e custo investido · {periodLabel(period)}
              </p>
            </div>
            <div className="text-right">
              {ret.pct != null ? (
                <>
                  <p
                    className={`num text-sm font-semibold ${(ret.change ?? 0) >= 0 ? "text-gain" : "text-loss"}`}
                  >
                    {formatBRL(ret.change ?? 0)} ({formatSignedPct(ret.pct)})
                  </p>
                  <p className="text-[10px] uppercase tracking-wider text-muted-foreground">
                    valorização no período
                  </p>
                </>
              ) : (
                <p className="text-[10px] uppercase tracking-wider text-muted-foreground">
                  sem histórico no período
                </p>
              )}
            </div>
          </div>
          <PatrimonyChart data={m.history} loading={m.historyLoading} error={m.historyError} />
          {missingFunds > 0 && (
            <p className="mt-2 text-xs text-muted-foreground">
              {missingFunds} fundo(s) sem cotação mensal no período — fora da linha de valor de
              mercado, sem valores estimados.
            </p>
          )}
        </section>

        <section className="surface min-w-0 p-5 lg:col-span-2">
          <div className="mb-4 flex flex-wrap items-start justify-between gap-2">
            <div>
              <h2 className="text-lg font-semibold">Proventos recebidos</h2>
              <p className="mt-1 text-xs text-muted-foreground">Últimos {periodLabel(period)}</p>
            </div>
            <div className="text-right">
              <p className="num text-sm font-semibold text-gain">
                {formatBRL(income.incomePeriod)}
              </p>
              <p className="text-[10px] uppercase tracking-wider text-muted-foreground">
                no período
              </p>
            </div>
          </div>
          {income.loading ? (
            <div className="h-[220px] animate-pulse rounded-xl bg-muted/50" />
          ) : (
            <DividendBars data={income.months} />
          )}
          <p className="mt-2 text-xs text-muted-foreground">
            {income.source === "fund"
              ? "Proventos pagos pelos fundos, aplicados à quantidade atual da carteira."
              : "Proventos registrados por você."}
          </p>
          {income.error && <p className="mt-1 text-xs text-muted-foreground">{income.error}</p>}
          {!income.loading && !income.hasData && (
            <p className="mt-1 text-xs text-muted-foreground">
              Ainda não encontrei o histórico público desses fundos.
            </p>
          )}
        </section>
      </div>

      <div className="grid gap-6 lg:grid-cols-5">
        <section className="surface min-w-0 p-5 lg:col-span-2">
          <h2 className="mb-4 text-lg font-semibold">Por segmento</h2>
          <AllocationDonut data={bySegment} />
        </section>

        <section className="surface min-w-0 p-5 lg:col-span-3">
          <div className="mb-3 flex items-center justify-between">
            <h2 className="text-lg font-semibold">Maiores posições</h2>
            <Link to="/carteira" className="text-sm text-primary hover:underline">
              Ver carteira
            </Link>
          </div>
          <ul className="divide-y divide-border">
            {positions.slice(0, 5).map((x) => (
              <li key={x.ticker} className="flex items-center justify-between gap-3 py-3">
                <div className="min-w-0">
                  <p className="flex items-center gap-2 font-semibold">
                    {x.ticker} <PriceBadge trust={x.priceTrust} source={x.priceSource} />
                  </p>
                  <p className="truncate text-xs text-muted-foreground">{x.segment}</p>
                </div>
                <div className="text-right">
                  <p className="num font-semibold">{formatBRL(x.marketValue)}</p>
                  <p
                    className={`num text-xs ${x.totalGain >= 0 ? "text-gain" : "text-loss"}`}
                    title="Inclui proventos recebidos"
                  >
                    {formatSignedPct(x.totalGainPct)}
                  </p>
                </div>
              </li>
            ))}
          </ul>
        </section>
      </div>

      <section className="surface p-5">
        <div className="flex items-center justify-between">
          <h2 className="text-lg font-semibold">Meta de renda passiva</h2>
          <Link to="/metas" className="text-sm text-primary hover:underline">
            Ajustar
          </Link>
        </div>
        <div className="mt-4 flex items-end justify-between gap-3 text-sm">
          <span className="num text-2xl font-semibold">{formatPct(progress)}</span>
          <span className="text-right text-muted-foreground">
            {formatBRL(income.monthlyIncome)} de {formatBRL(p.goal)}/mês
          </span>
        </div>
        <Progress value={progress * 100} className="mt-3 h-2.5" />
      </section>

      <BenchmarkSection hasPositions={positions.length > 0} />
    </div>
  );
}
