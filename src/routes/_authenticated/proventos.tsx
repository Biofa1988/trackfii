import { useMemo } from "react";
import { createFileRoute } from "@tanstack/react-router";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { useServerFn } from "@tanstack/react-start";
import { Coins, Plus, RefreshCw, Trash2 } from "lucide-react";
import { toast } from "sonner";
import { supabase } from "@/integrations/supabase/client";
import { usePortfolio } from "@/hooks/use-portfolio";
import { useIncomeSummary } from "@/hooks/use-income";
import { getRecentDividends } from "@/lib/market.functions";
import {
  assetsQuery,
  currentUserId,
  dividendsQuery,
  settingsQuery,
  transactionsQuery,
} from "@/lib/queries";
import { monthLabel, paidDividendsToSync, round2, type TxKind } from "@/lib/fii";
import { formatBRL, formatDate, formatPct, todayISO } from "@/lib/format";
import { Button } from "@/components/ui/button";
import { EmptyState, PageHeader, Stat } from "@/components/app/ui";
import { DividendBars } from "@/components/app/charts";
import { DividendDialog } from "@/components/app/DividendDialog";
import { UpcomingDividends } from "@/components/app/UpcomingDividends";

export const Route = createFileRoute("/_authenticated/proventos")({
  head: () => ({
    meta: [
      { title: "Proventos — TrackFii" },
      { name: "description", content: "Histórico e projeção dos dividendos dos seus FIIs." },
      { property: "og:title", content: "Proventos — TrackFii" },
      { property: "og:description", content: "Histórico e projeção dos dividendos dos seus FIIs." },
    ],
  }),
  loader: ({ context }) =>
    Promise.all([
      context.queryClient.ensureQueryData(transactionsQuery),
      context.queryClient.ensureQueryData(assetsQuery),
      context.queryClient.ensureQueryData(dividendsQuery),
      context.queryClient.ensureQueryData(settingsQuery),
    ]),
  component: Proventos,
});

function Proventos() {
  const p = usePortfolio();
  const qc = useQueryClient();
  const income = useIncomeSummary(p);
  const fetchDividends = useServerFn(getRecentDividends);
  const months = income.months;
  const holdings = p.positions.map((x) => ({ ticker: x.ticker, quantity: x.quantity }));
  const tickers = p.positions.map((x) => x.ticker);
  const tickerKey = [...tickers].sort().join(",");

  const recentQuery = useQuery({
    queryKey: ["recent-dividends", tickerKey],
    queryFn: () => fetchDividends({ data: { tickers } }),
    enabled: tickers.length > 0,
    staleTime: 30 * 60 * 1000,
    refetchOnWindowFocus: false,
  });

  const txInputs = useMemo(
    () =>
      p.transactions.map((t) => ({
        ticker: t.ticker,
        kind: t.kind as TxKind,
        quantity: Number(t.quantity),
        price: Number(t.price),
        fees: Number(t.fees),
        trade_date: t.trade_date,
      })),
    [p.transactions],
  );

  const pendingSync = useMemo(
    () => paidDividendsToSync(recentQuery.data?.items ?? [], txInputs, p.divInputs, todayISO(), 12),
    [recentQuery.data, txInputs, p.divInputs],
  );
  const pendingTotal = round2(pendingSync.reduce((s, d) => s + d.amount, 0));

  const syncPaid = useMutation({
    mutationFn: async () => {
      let items = pendingSync;
      if (items.length === 0 && tickers.length > 0) {
        const refreshed = await recentQuery.refetch();
        items = paidDividendsToSync(
          refreshed.data?.items ?? [],
          txInputs,
          p.divInputs,
          todayISO(),
          12,
        );
      }
      if (items.length === 0) return 0;
      const userId = await currentUserId();
      const rows = items.map((d) => ({
        user_id: userId,
        ticker: d.ticker,
        amount: d.amount,
        pay_date: d.pay_date,
      }));
      const { error } = await supabase.from("dividends").insert(rows);
      if (error) throw error;
      return rows.length;
    },
    onSuccess: (count) => {
      if (count > 0) {
        toast.success(`${count} provento(s) pago(s) sincronizado(s)`);
        qc.invalidateQueries({ queryKey: ["dividends"] });
      } else {
        toast.info(
          "Nenhum novo provento pago encontrado para as cotas que você tinha na data com.",
        );
      }
    },
    onError: (e: Error) => toast.error(e.message),
  });

  const del = useMutation({
    mutationFn: async (id: string) => {
      const { error } = await supabase.from("dividends").delete().eq("id", id);
      if (error) throw error;
    },
    onSuccess: () => {
      toast.success("Provento removido");
      qc.invalidateQueries({ queryKey: ["dividends"] });
    },
    onError: (e: Error) => toast.error(e.message),
  });

  const grouped = p.dividends.reduce<Record<string, typeof p.dividends>>((acc, d) => {
    const k = d.pay_date.slice(0, 7);
    (acc[k] ??= []).push(d);
    return acc;
  }, {});

  const addBtn = (
    <Button variant="hero">
      <Plus /> Provento
    </Button>
  );

  return (
    <div className="grid gap-6">
      <PageHeader
        title="Proventos"
        subtitle="Rendimentos recebidos dos seus fundos"
        action={
          <div className="flex flex-wrap items-center gap-2">
            {tickers.length > 0 && (
              <Button
                variant="soft"
                onClick={() => syncPaid.mutate()}
                disabled={syncPaid.isPending || recentQuery.isFetching}
              >
                <RefreshCw
                  className={syncPaid.isPending || recentQuery.isFetching ? "animate-spin" : ""}
                />
                {pendingSync.length > 0
                  ? `Sincronizar (${pendingSync.length})`
                  : "Sincronizar pagos"}
              </Button>
            )}
            <DividendDialog holdings={holdings} trigger={addBtn} />
          </div>
        }
      />

      <section className="grid grid-cols-2 gap-3 lg:grid-cols-4">
        <Stat label="Últimos 12 meses" value={formatBRL(income.income12m)} />
        <Stat
          label="Renda mensal estimada"
          value={formatBRL(income.monthlyIncome)}
          hint="média dos últimos 3 meses"
        />
        <Stat label="Projeção 12 meses" value={formatBRL(income.monthlyIncome * 12)} />
        <Stat label="Yield on cost" value={formatPct(income.yieldOnCost)} />
      </section>

      <UpcomingDividends portfolio={p} />

      <section className="surface p-5">
        <h2 className="text-lg font-semibold">Últimos 12 meses</h2>
        <p className="mb-4 mt-1 text-xs text-muted-foreground">
          {income.source === "fund"
            ? "Proventos pagos pelos fundos, multiplicados pela sua posição atual."
            : "Proventos que você registrou. Importe a carteira da B3 ou registre fundos para usar os valores pagos."}
        </p>
        <DividendBars data={months} />
      </section>

      {pendingSync.length > 0 && (
        <div className="flex flex-wrap items-center justify-between gap-3 rounded-xl border border-primary/30 bg-primary/10 p-4 text-sm">
          <div>
            <p className="font-semibold">
              {pendingSync.length} provento(s) pago(s) pronto(s) para atualizar
            </p>
            <p className="text-xs text-muted-foreground">
              Total de <span className="num font-medium text-gain">{formatBRL(pendingTotal)}</span>{" "}
              encontrado no histórico público dos seus fundos (considerando as cotas na data com).
            </p>
          </div>
          <Button
            variant="hero"
            size="sm"
            onClick={() => syncPaid.mutate()}
            disabled={syncPaid.isPending}
          >
            <RefreshCw className={syncPaid.isPending ? "animate-spin" : ""} /> Atualizar recebidos
          </Button>
        </div>
      )}

      {p.dividends.length > 0 && (
        <section className="surface p-5">
          <h2 className="text-lg font-semibold">Proventos registrados</h2>
          <p className="mt-1 text-xs text-muted-foreground">
            Lançamentos manuais e sincronizados, como os valores que caíram na sua conta.
          </p>
        </section>
      )}

      {p.dividends.length === 0 ? (
        <EmptyState
          icon={<Coins className="size-6" />}
          title="Nenhum provento registrado"
          text="Registre manualmente ou clique em Sincronizar pagos para importar os rendimentos já pagos pelos seus FIIs."
          action={
            <div className="flex flex-wrap justify-center gap-2">
              {tickers.length > 0 && (
                <Button
                  variant="soft"
                  onClick={() => syncPaid.mutate()}
                  disabled={syncPaid.isPending}
                >
                  <RefreshCw className={syncPaid.isPending ? "animate-spin" : ""} /> Sincronizar
                  pagos
                </Button>
              )}
              <DividendDialog holdings={holdings} trigger={addBtn} />
            </div>
          }
        />
      ) : (
        <div className="grid gap-4">
          {Object.entries(grouped).map(([month, items]) => (
            <section key={month} className="surface overflow-hidden">
              <header className="flex items-center justify-between bg-muted/40 px-4 py-2.5">
                <h3 className="text-sm font-semibold capitalize">{monthLabel(month)}</h3>
                <span className="num text-sm font-semibold text-gain">
                  {formatBRL(items.reduce((s, d) => s + Number(d.amount), 0))}
                </span>
              </header>
              <ul className="divide-y divide-border">
                {items.map((d) => (
                  <li key={d.id} className="flex items-center justify-between gap-3 px-4 py-3">
                    <div>
                      <p className="font-semibold">{d.ticker}</p>
                      <p className="num text-xs text-muted-foreground">{formatDate(d.pay_date)}</p>
                    </div>
                    <div className="flex items-center gap-2">
                      <span className="num text-sm font-medium">{formatBRL(Number(d.amount))}</span>
                      <Button
                        variant="ghost"
                        size="icon"
                        aria-label="Remover provento"
                        onClick={() => confirm("Remover este provento?") && del.mutate(d.id)}
                      >
                        <Trash2 />
                      </Button>
                    </div>
                  </li>
                ))}
              </ul>
            </section>
          ))}
        </div>
      )}
    </div>
  );
}
