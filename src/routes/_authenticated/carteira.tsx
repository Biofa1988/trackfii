import { createFileRoute } from "@tanstack/react-router";
import { useMutation, useQueryClient } from "@tanstack/react-query";
import { useServerFn } from "@tanstack/react-start";
import { Download, FileSpreadsheet, Pencil, Plus, Tags, Trash2, Wallet } from "lucide-react";
import { toast } from "sonner";
import { supabase } from "@/integrations/supabase/client";
import { usePortfolio } from "@/hooks/use-portfolio";
import {
  buildB3TradesCsv,
  buildPositionsCsv,
  ceilingStatus,
  normalizeSegment,
  priceCeiling,
  type TxKind,
} from "@/lib/fii";
import { planSegmentFixes, segmentFromMarket } from "@/lib/b3-import";
import { useTargetYield } from "@/hooks/use-target-yield";
import { getMarket } from "@/lib/market.functions";
import {
  assetsQuery,
  currentUserId,
  dividendsQuery,
  settingsQuery,
  transactionsQuery,
} from "@/lib/queries";
import { formatBRL, formatDate, formatNumber, formatSignedPct, todayISO } from "@/lib/format";
import { Button } from "@/components/ui/button";
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuTrigger,
} from "@/components/ui/dropdown-menu";
import { Tabs, TabsContent, TabsList, TabsTrigger } from "@/components/ui/tabs";
import { EmptyState, PageHeader, PriceBadge, QuotesStatus } from "@/components/app/ui";
import { TransactionDialog } from "@/components/app/TransactionDialog";
import { AssetDialog } from "@/components/app/AssetDialog";
import { ImportB3Dialog } from "@/components/app/ImportB3Dialog";
import { CeilingBadge, TargetYieldControl } from "@/components/app/price-ceiling";
import { ContributionSimulator } from "@/components/app/ContributionSimulator";

function downloadCsv(filename: string, content: string) {
  const blob = new Blob([content], { type: "text/csv;charset=utf-8;" });
  const url = URL.createObjectURL(blob);
  const link = document.createElement("a");
  link.href = url;
  link.download = filename;
  document.body.appendChild(link);
  link.click();
  document.body.removeChild(link);
  setTimeout(() => URL.revokeObjectURL(url), 1000);
}

export const Route = createFileRoute("/_authenticated/carteira")({
  head: () => ({
    meta: [
      { title: "Carteira — TrackFii" },
      {
        name: "description",
        content: "Suas posições em FIIs com preço médio, cotação e rentabilidade.",
      },
      { property: "og:title", content: "Carteira — TrackFii" },
      {
        property: "og:description",
        content: "Suas posições em FIIs com preço médio, cotação e rentabilidade.",
      },
    ],
  }),
  loader: ({ context }) =>
    Promise.all([
      context.queryClient.ensureQueryData(transactionsQuery),
      context.queryClient.ensureQueryData(assetsQuery),
      context.queryClient.ensureQueryData(dividendsQuery),
      context.queryClient.ensureQueryData(settingsQuery),
    ]),
  component: Carteira,
});

function Carteira() {
  const p = usePortfolio();
  const qc = useQueryClient();
  const targetYield = useTargetYield();
  const tickers = Array.from(
    new Set([...p.positions.map((x) => x.ticker), ...p.assets.map((a) => a.ticker)]),
  );

  const del = useMutation({
    mutationFn: async (id: string) => {
      const { error } = await supabase.from("transactions").delete().eq("id", id);
      if (error) throw error;
    },
    onSuccess: () => {
      toast.success("Operação removida");
      qc.invalidateQueries({ queryKey: ["transactions"] });
    },
    onError: (e: Error) => toast.error(e.message),
  });

  const addBtn = (
    <Button variant="hero">
      <Plus /> Operação
    </Button>
  );
  const canExport = p.positions.length > 0 || p.transactions.length > 0;
  const missingTypes = p.positions.filter((x) => x.segment === "Outros").length;
  /** Assets stored with labels from the older category list, e.g. "Shoppings" instead of "Tijolo – Shopping". */
  const legacyTypes = p.assets.filter((a) => normalizeSegment(a.segment) !== a.segment).length;
  const typesToFix = missingTypes + legacyTypes;
  const existingTrades = p.transactions.map((t) => ({
    ticker: t.ticker,
    kind: t.kind as TxKind,
    quantity: Number(t.quantity),
    price: Number(t.price),
    fees: Number(t.fees),
    trade_date: t.trade_date,
  }));
  const importBtn = (
    <Button variant="soft">
      <FileSpreadsheet /> Importar B3
    </Button>
  );

  const fetchMarket = useServerFn(getMarket);
  /**
   * Brings the user's assets to the standard categories, without a file: legacy labels are rewritten
   * and funds still "Outros" take the type known from the market data.
   */
  const fixTypes = useMutation({
    mutationFn: async () => {
      const userId = await currentUserId();
      const market = await fetchMarket();
      const desired = Object.fromEntries(
        market.rows.map((r) => [r.ticker.toUpperCase(), segmentFromMarket(r.segment) ?? "Outros"]),
      );
      const { data: rows, error } = await supabase
        .from("assets")
        .select("ticker, segment")
        .eq("user_id", userId);
      if (error) throw error;
      const fixes = planSegmentFixes(rows ?? [], desired);
      for (const fix of fixes) {
        const { error: updateError } = await supabase
          .from("assets")
          .update({ segment: fix.segment })
          .eq("user_id", userId)
          .eq("ticker", fix.ticker);
        if (updateError) throw updateError;
      }
      const updated = new Set(fixes.map((f) => f.ticker));
      const pending = (rows ?? []).filter(
        (r) => normalizeSegment(r.segment) === "Outros" && !updated.has(r.ticker.toUpperCase()),
      ).length;
      return { fixed: fixes.length, pending };
    },
    onSuccess: ({ fixed, pending }) => {
      if (fixed === 0) {
        toast.info(
          "Não encontrei um tipo melhor para os fundos restantes. Ajuste manualmente no lápis do fundo.",
        );
      } else {
        toast.success(
          `${fixed} fundo(s) com o tipo ajustado${pending > 0 ? ` · ${pending} sem tipo` : ""}`,
        );
      }
      qc.invalidateQueries({ queryKey: ["assets"] });
    },
    onError: (e: Error) => toast.error(e.message),
  });

  function handleExportPositions() {
    if (p.positions.length === 0) return;
    downloadCsv(`trackfii-posicoes-${todayISO()}.csv`, buildPositionsCsv(p.positions));
    toast.success("Posições exportadas em CSV");
  }

  function handleExportTrades() {
    if (p.transactions.length === 0) return;
    const txs = p.transactions.map((t) => ({
      ticker: t.ticker,
      kind: t.kind as TxKind,
      quantity: Number(t.quantity),
      price: Number(t.price),
      fees: Number(t.fees),
      trade_date: t.trade_date,
    }));
    downloadCsv(`trackfii-negociacoes-b3-${todayISO()}.csv`, buildB3TradesCsv(txs));
    toast.success("Negociações (padrão B3) exportadas em CSV");
  }

  return (
    <div>
      <PageHeader
        title="Carteira"
        subtitle={`${p.positions.length} fundo(s) · ${formatBRL(p.totals.patrimony)}`}
        action={
          <div className="flex flex-wrap items-center gap-2">
            {typesToFix > 0 && (
              <Button
                variant="ghost"
                onClick={() => fixTypes.mutate()}
                disabled={fixTypes.isPending}
              >
                <Tags />{" "}
                {fixTypes.isPending ? "Identificando…" : `Identificar tipos (${typesToFix})`}
              </Button>
            )}
            <ImportB3Dialog
              trigger={importBtn}
              positions={p.positions}
              transactions={existingTrades}
            />
            <DropdownMenu>
              <DropdownMenuTrigger asChild>
                <Button variant="soft" disabled={!canExport}>
                  <Download /> Exportar CSV
                </Button>
              </DropdownMenuTrigger>
              <DropdownMenuContent align="end">
                <DropdownMenuItem
                  disabled={p.positions.length === 0}
                  onSelect={handleExportPositions}
                >
                  Posições (FIIs, qtd e preço médio)
                </DropdownMenuItem>
                <DropdownMenuItem
                  disabled={p.transactions.length === 0}
                  onSelect={handleExportTrades}
                >
                  Negociações (padrão B3)
                </DropdownMenuItem>
              </DropdownMenuContent>
            </DropdownMenu>
            <TransactionDialog
              existingTickers={tickers}
              transactions={existingTrades}
              trigger={addBtn}
            />
          </div>
        }
      />
      <QuotesStatus
        hasPositions={p.positions.length > 0}
        marketOpen={p.quotesState.marketOpen}
        sources={p.quotesState.sources}
        warning={p.quotesState.warning}
        loading={p.quotesState.loading}
        errors={p.quotesState.errors}
        updatedAt={p.quotesState.updatedAt}
        onRefresh={() => p.quotesState.refetch()}
      />

      <Tabs defaultValue="posicoes">
        <TabsList className="mb-4">
          <TabsTrigger value="posicoes">Posições</TabsTrigger>
          <TabsTrigger value="operacoes">Operações</TabsTrigger>
          <TabsTrigger value="simulador">Simulador</TabsTrigger>
        </TabsList>

        <TabsContent value="posicoes">
          {p.positions.length === 0 ? (
            <EmptyState
              icon={<Wallet className="size-6" />}
              title="Nenhuma posição ainda"
              text="Adicione uma compra para começar a acompanhar seus FIIs."
              action={
                <div className="flex flex-wrap justify-center gap-2">
                  <ImportB3Dialog
                    trigger={
                      <Button variant="soft">
                        <FileSpreadsheet /> Importar da B3
                      </Button>
                    }
                    positions={p.positions}
                    transactions={existingTrades}
                  />
                  <TransactionDialog
                    existingTickers={tickers}
                    transactions={existingTrades}
                    trigger={addBtn}
                  />
                </div>
              }
            />
          ) : (
            <>
              <div className="mb-3 flex flex-wrap items-center justify-between gap-2">
                <p className="text-xs text-muted-foreground">
                  Preço teto com os proventos dos últimos 12 meses por cota. Os proventos vêm dos
                  pagamentos do fundo; sem histórico, usamos os que você registrou.
                </p>
                <TargetYieldControl />
              </div>
              <div className="grid grid-cols-1 gap-3 md:grid-cols-2">
                {p.positions.map((x) => {
                  // The fund's public payments drive both numbers; registered dividends are the fallback when
                  // the fund has no history yet.
                  const dividendPerShare =
                    x.fundDividendPerShare12m > 0
                      ? x.fundDividendPerShare12m
                      : x.quantity > 0
                        ? x.dividends12m / x.quantity
                        : 0;
                  const income12m = x.fundDividends12m > 0 ? x.fundDividends12m : x.dividends12m;
                  const ceiling = priceCeiling(dividendPerShare, targetYield);
                  const status = ceilingStatus(x.price, ceiling);
                  return (
                    <article key={x.ticker} className="surface min-w-0 p-4 animate-rise">
                      <div className="flex items-start justify-between gap-3">
                        <div className="min-w-0">
                          <h3 className="flex items-center gap-2 text-lg font-semibold">
                            {x.ticker} <PriceBadge trust={x.priceTrust} source={x.priceSource} />
                          </h3>
                          <p className="truncate text-xs text-muted-foreground">
                            {x.name ?? x.segment}
                          </p>
                        </div>
                        <div className="text-right">
                          <p className="num text-lg font-semibold">{formatBRL(x.marketValue)}</p>
                          <p className={`num text-xs ${x.gain >= 0 ? "text-gain" : "text-loss"}`}>
                            {formatBRL(x.gain)} ({formatSignedPct(x.gainPct)})
                          </p>
                        </div>
                      </div>
                      <dl className="mt-4 grid grid-cols-2 gap-2 text-xs">
                        <div>
                          <dt className="text-muted-foreground">Cotas</dt>
                          <dd className="num mt-0.5 text-sm font-medium">
                            {formatNumber(x.quantity)}
                          </dd>
                        </div>
                        <div>
                          <dt className="text-muted-foreground">Preço médio</dt>
                          <dd className="num mt-0.5 text-sm font-medium">
                            {formatBRL(x.avgPrice)}
                          </dd>
                        </div>
                        <div>
                          <dt className="text-muted-foreground">Cotação</dt>
                          <dd className="num mt-0.5 text-sm font-medium">
                            {formatBRL(x.price)}
                            {x.changePercent != null && (
                              <span
                                className={`ml-1 text-[10px] ${x.changePercent >= 0 ? "text-gain" : "text-loss"}`}
                              >
                                {x.changePercent >= 0 ? "▲" : "▼"}
                                {Math.abs(x.changePercent).toFixed(2)}%
                              </span>
                            )}
                          </dd>
                        </div>
                        <div>
                          <dt className="text-muted-foreground">Preço teto ({targetYield}%)</dt>
                          <dd className="num mt-0.5 flex flex-wrap items-center gap-1.5 text-sm font-medium">
                            {ceiling != null ? formatBRL(ceiling) : "—"}{" "}
                            <CeilingBadge status={status} />
                          </dd>
                        </div>
                      </dl>
                      <div className="mt-4 flex items-end justify-between gap-3 border-t border-border pt-3">
                        <div className="text-xs text-muted-foreground">
                          <p
                            title={
                              x.fundDividends12m > 0
                                ? "Pagos pelo fundo nos últimos 12 meses, com a quantidade atual da carteira"
                                : "Proventos que você registrou"
                            }
                          >
                            Proventos 12m:{" "}
                            <span className="num font-medium text-gain">
                              {formatBRL(income12m)}
                            </span>
                          </p>
                          <p className="mt-0.5" title="Valorização da cota + proventos recebidos">
                            Retorno total:{" "}
                            <span
                              className={`num font-medium ${x.totalGain >= 0 ? "text-gain" : "text-loss"}`}
                            >
                              {formatBRL(x.totalGain)} ({formatSignedPct(x.totalGainPct)})
                            </span>
                          </p>
                        </div>
                        <div className="flex gap-1">
                          <AssetDialog
                            ticker={x.ticker}
                            segment={x.segment}
                            manualPrice={x.manualPrice}
                            trigger={
                              <Button variant="ghost" size="icon" aria-label={`Editar ${x.ticker}`}>
                                <Pencil />
                              </Button>
                            }
                          />
                          <TransactionDialog
                            existingTickers={tickers}
                            transactions={existingTrades}
                            defaultTicker={x.ticker}
                            trigger={
                              <Button variant="soft" size="sm">
                                <Plus /> Operação
                              </Button>
                            }
                          />
                        </div>
                      </div>
                    </article>
                  );
                })}
              </div>
            </>
          )}
        </TabsContent>

        <TabsContent value="operacoes">
          {p.transactions.length === 0 ? (
            <p className="text-sm text-muted-foreground">Nenhuma operação registrada.</p>
          ) : (
            <ul className="surface divide-y divide-border">
              {p.transactions.map((t) => (
                <li key={t.id} className="flex items-center justify-between gap-3 px-4 py-3">
                  <div>
                    <p className="font-semibold">
                      <span
                        className={`mr-2 rounded px-1.5 py-0.5 text-[10px] font-bold uppercase ${t.kind === "buy" ? "bg-gain/15 text-gain" : "bg-loss/15 text-loss"}`}
                      >
                        {t.kind === "buy" ? "Compra" : "Venda"}
                      </span>
                      {t.ticker}
                    </p>
                    <p className="num mt-1 text-xs text-muted-foreground">
                      {formatDate(t.trade_date)} · {formatNumber(Number(t.quantity))} ×{" "}
                      {formatBRL(Number(t.price))}
                    </p>
                  </div>
                  <div className="flex items-center gap-2">
                    <span className="num text-sm font-medium">
                      {formatBRL(Number(t.quantity) * Number(t.price) + Number(t.fees))}
                    </span>
                    <Button
                      variant="ghost"
                      size="icon"
                      aria-label="Remover operação"
                      onClick={() => confirm("Remover esta operação?") && del.mutate(t.id)}
                    >
                      <Trash2 />
                    </Button>
                  </div>
                </li>
              ))}
            </ul>
          )}
        </TabsContent>

        <TabsContent value="simulador">
          <ContributionSimulator portfolio={p} />
        </TabsContent>
      </Tabs>
    </div>
  );
}
