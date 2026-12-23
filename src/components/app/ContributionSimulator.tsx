import { useState } from "react";
import { Link } from "@tanstack/react-router";
import { Calculator, Coins, Target } from "lucide-react";
import { useIncomeSummary } from "@/hooks/use-income";
import type { usePortfolio } from "@/hooks/use-portfolio";
import { useTargetYield } from "@/hooks/use-target-yield";
import {
  capitalNeededForGoal,
  contributionWeights,
  goalProgress,
  monthlyContributionForGoal,
  monthsToGoal,
  planContribution,
  priceCeiling,
  type ContributionHolding,
  type ContributionMode,
} from "@/lib/fii";
import { formatBRL, formatNumber, formatPct } from "@/lib/format";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Progress } from "@/components/ui/progress";
import { EmptyState } from "@/components/app/ui";
import { TargetYieldControl } from "@/components/app/price-ceiling";

const MODE_OPTIONS: { value: ContributionMode; label: string; hint: string }[] = [
  {
    value: "proportional",
    label: "Manter proporção",
    hint: "Distribui o aporte mantendo o peso atual de cada fundo na carteira.",
  },
  {
    value: "equal",
    label: "Dividir igualmente",
    hint: "Reserva o mesmo valor para cada fundo e compra cotas inteiras com o que couber.",
  },
  {
    value: "ceiling",
    label: "Só até o preço teto",
    hint: "Inclui apenas fundos baratos ou na faixa do preço teto para o DY alvo, com mais peso para os mais distantes do teto.",
  },
];

/** "1 mês", "25 meses (2 anos e 1 mês)" — plain language for the goal projection. */
function monthsLabel(months: number): string {
  if (months < 12) return `${months} ${months === 1 ? "mês" : "meses"}`;
  const years = Math.floor(months / 12);
  const rest = months % 12;
  const long = `${years} ${years === 1 ? "ano" : "anos"}${rest > 0 ? ` e ${rest} ${rest === 1 ? "mês" : "meses"}` : ""}`;
  return `${months} meses (${long})`;
}

/**
 * Contribution simulator for the Carteira page: projects the income goal with the monthly
 * contribution and builds a whole-share purchase plan using the pure functions in `src/lib/fii.ts`.
 * Only simulates — never writes to the database.
 */
export function ContributionSimulator({
  portfolio: p,
}: {
  portfolio: ReturnType<typeof usePortfolio>;
}) {
  const income = useIncomeSummary(p);
  const targetYield = useTargetYield();
  const [amountText, setAmountText] = useState("1000");
  const [mode, setMode] = useState<ContributionMode>("proportional");

  if (p.positions.length === 0) {
    return (
      <EmptyState
        icon={<Calculator className="size-6" />}
        title="Nada para simular ainda"
        text="Adicione uma posição na Carteira para projetar sua meta de renda e distribuir o próximo aporte."
      />
    );
  }

  const parsed = Number(amountText.replace(",", "."));
  const amount = Number.isFinite(parsed) && parsed > 0 ? parsed : 0;
  const patrimony = p.totals.patrimony;
  const goal = p.goal;
  const monthlyIncome = income.monthlyIncome;
  const gap = Math.max(0, goal - monthlyIncome);
  const progress = goalProgress(monthlyIncome, goal);
  const needed = capitalNeededForGoal(goal, monthlyIncome, patrimony);
  const monthlyYield = patrimony > 0 ? monthlyIncome / patrimony : 0;
  const months = monthsToGoal(monthlyIncome, goal, monthlyYield, amount);
  const fiveYear = monthlyContributionForGoal(monthlyIncome, goal, monthlyYield, 60);

  // The fund's public payments drive the dividend per share; registered dividends are the
  // fallback when the fund has no history yet (same rule as the Carteira cards and ceiling).
  const rows = p.positions.map((x) => {
    const dividendPerShare12m =
      x.fundDividendPerShare12m > 0
        ? x.fundDividendPerShare12m
        : x.quantity > 0
          ? x.dividends12m / x.quantity
          : 0;
    const holding: ContributionHolding = {
      ticker: x.ticker,
      marketValue: x.marketValue,
      price: x.price,
      ceiling: priceCeiling(dividendPerShare12m, targetYield),
    };
    return { x, dividendPerShare12m, holding };
  });
  const dividendByTicker = new Map(rows.map((r) => [r.x.ticker, r.dividendPerShare12m]));
  const byTicker = new Map(rows.map((r) => [r.x.ticker, r.x]));
  const weights = contributionWeights(
    rows.map((r) => r.holding),
    mode,
  );
  const plan = planContribution(
    amount,
    weights.map((w) => ({
      ticker: w.ticker,
      weight: w.weight,
      price: w.price,
      dividendPerShare12m: dividendByTicker.get(w.ticker) ?? 0,
    })),
  );

  const activeMode = MODE_OPTIONS.find((m) => m.value === mode) ?? MODE_OPTIONS[0]!;
  const cheapestPrice = weights.length > 0 ? Math.min(...weights.map((w) => w.price)) : 0;
  const excluded = p.positions.length - weights.length;
  const newPatrimony = patrimony + plan.spent;
  const addedYield = plan.spent > 0 ? (plan.monthlyIncome * 12) / plan.spent : 0;

  let horizonText: string;
  if (!(goal > 0)) {
    horizonText = "Defina sua meta de renda em Metas e alertas para projetar o prazo.";
  } else if (monthlyIncome >= goal) {
    horizonText = "Sua renda mensal estimada já atingiu a meta.";
  } else if (!(amount > 0)) {
    horizonText = "Informe um valor de aporte para estimar em quanto tempo a meta é atingida.";
  } else if (months == null) {
    horizonText =
      monthlyYield > 0
        ? "Com esse aporte, a meta levaria mais de 50 anos."
        : "Ainda não há renda estimada na carteira para projetar o prazo.";
  } else {
    horizonText = `Com ${formatBRL(amount)} por mês, a meta seria atingida em cerca de ${monthsLabel(months)}.`;
  }

  let planMessage: string | null = null;
  if (!(amount > 0)) {
    planMessage = "Informe um valor de aporte maior que zero para montar o plano.";
  } else if (weights.length === 0) {
    planMessage = `Nenhum fundo da carteira está no preço teto ou até 10% acima dele com o DY alvo de ${targetYield}% a.a. Ajuste o DY alvo ou escolha outra estratégia.`;
  } else if (plan.allocations.length === 0) {
    planMessage = `Com ${formatBRL(amount)} não dá para comprar uma cota inteira dos fundos escolhidos (a cota mais barata custa ${formatBRL(cheapestPrice)}).`;
  }

  return (
    <div className="grid gap-4">
      <section className="surface-highlight p-5 md:p-7">
        <div className="flex flex-wrap items-start justify-between gap-4">
          <div>
            <h2 className="flex items-center gap-2 text-lg font-semibold">
              <Calculator className="size-5 text-primary" /> Simulador de aporte
            </h2>
            <p className="mt-1 max-w-xl text-sm text-muted-foreground">
              Projete sua meta de renda e veja como distribuir o próximo aporte em cotas inteiras.
              Simulação estimada, não é recomendação de investimento.
            </p>
          </div>
          <div className="w-full sm:w-48">
            <Label htmlFor="sim-amount">Valor do aporte (R$)</Label>
            <Input
              id="sim-amount"
              className="mt-2"
              inputMode="decimal"
              placeholder="1000"
              value={amountText}
              onChange={(e) => setAmountText(e.target.value)}
            />
          </div>
        </div>

        <div className="mt-5 border-t border-border pt-4">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <h3 className="flex items-center gap-2 text-sm font-semibold">
              <Target className="size-4 text-primary" /> Meta de renda
            </h3>
            <Link to="/metas" className="text-xs font-semibold text-primary hover:underline">
              Ajustar meta
            </Link>
          </div>

          <dl className="mt-3 grid grid-cols-3 gap-3">
            <div>
              <dt className="text-[11px] font-medium uppercase tracking-wider text-muted-foreground">
                Renda estimada
              </dt>
              <dd className="num mt-1 text-base font-semibold sm:text-lg">
                {formatBRL(monthlyIncome)}
                <span className="text-xs font-normal text-muted-foreground">/mês</span>
              </dd>
            </div>
            <div>
              <dt className="text-[11px] font-medium uppercase tracking-wider text-muted-foreground">
                Meta mensal
              </dt>
              <dd className="num mt-1 text-base font-semibold sm:text-lg">
                {formatBRL(goal)}
                <span className="text-xs font-normal text-muted-foreground">/mês</span>
              </dd>
            </div>
            <div>
              <dt className="text-[11px] font-medium uppercase tracking-wider text-muted-foreground">
                Falta por mês
              </dt>
              <dd
                className={`num mt-1 text-base font-semibold sm:text-lg ${gap > 0 ? "text-warning" : "text-gain"}`}
              >
                {gap > 0 ? formatBRL(gap) : "Meta atingida"}
              </dd>
            </div>
          </dl>

          <Progress
            value={progress * 100}
            className="mt-3 h-2.5"
            aria-label="Progresso da meta de renda"
          />
          <div className="mt-2 flex flex-wrap items-center justify-between gap-x-4 gap-y-1 text-[11px] text-muted-foreground">
            <span>
              {formatPct(progress)} da meta
              {needed != null &&
                needed > 0 &&
                ` · faltam cerca de ${formatBRL(needed)} investidos no rendimento atual`}
            </span>
            <span>
              {income.source === "fund"
                ? "Proventos pagos pelos fundos nos últimos 12 meses sobre a posição atual"
                : "Proventos que você registrou na carteira"}
              {income.loading ? " · atualizando…" : ""}
            </span>
          </div>

          <p className="mt-4 text-sm text-muted-foreground">
            {horizonText}
            {months != null && months > 0 && monthlyYield > 0 && (
              <span>
                {" "}
                Projeção sem reinvestir os proventos, com rendimento mensal de{" "}
                <span className="num font-medium text-foreground">
                  {formatPct(monthlyYield)}
                </span>{" "}
                (o atual da carteira).
              </span>
            )}
          </p>
          {fiveYear != null && gap > 0 && fiveYear > 0 && (
            <p className="mt-2 flex flex-wrap items-center gap-x-2 gap-y-1 text-xs text-muted-foreground">
              Para chegar em 5 anos, o aporte mensal seria de{" "}
              <span className="num font-semibold text-foreground">{formatBRL(fiveYear)}</span>.
              <button
                type="button"
                className="font-semibold text-primary hover:underline"
                onClick={() => setAmountText(fiveYear.toFixed(2).replace(".", ","))}
              >
                Usar este valor
              </button>
            </p>
          )}
        </div>
      </section>

      <section className="surface p-5">
        <div className="flex flex-wrap items-start justify-between gap-3">
          <div>
            <h3 className="flex items-center gap-2 text-sm font-semibold">
              <Coins className="size-4 text-primary" /> Plano de compras
            </h3>
            <p className="mt-1 max-w-xl text-xs text-muted-foreground">
              Como investir {formatBRL(amount)} em cotas inteiras com os fundos que você já tem,
              usando as cotações atuais.
            </p>
          </div>
          <TargetYieldControl />
        </div>

        <div
          role="group"
          aria-label="Estratégia de distribuição do aporte"
          className="mt-4 flex flex-wrap gap-1 rounded-full border border-border bg-background/50 p-1"
        >
          {MODE_OPTIONS.map((m) => (
            <button
              key={m.value}
              type="button"
              aria-pressed={mode === m.value}
              onClick={() => setMode(m.value)}
              className={`rounded-full px-3 py-1.5 text-xs font-semibold transition-colors ${
                mode === m.value
                  ? "bg-primary/15 text-primary"
                  : "text-muted-foreground hover:text-foreground"
              }`}
            >
              {m.label}
            </button>
          ))}
        </div>
        <p className="mt-2 text-xs text-muted-foreground">{activeMode.hint}</p>

        {planMessage ? (
          <p className="mt-4 rounded-lg border border-border bg-background/40 p-3 text-sm text-muted-foreground">
            {planMessage}
          </p>
        ) : (
          <>
            <ul className="mt-4 divide-y divide-border rounded-xl border border-border">
              {plan.allocations.map((a) => {
                const pos = byTicker.get(a.ticker);
                if (!pos) return null;
                const before = patrimony > 0 ? pos.marketValue / patrimony : 0;
                const after = newPatrimony > 0 ? (pos.marketValue + a.cost) / newPatrimony : 0;
                return (
                  <li
                    key={a.ticker}
                    className="grid gap-2 px-4 py-3 sm:grid-cols-[1fr_auto_auto] sm:items-center sm:gap-4"
                  >
                    <div className="min-w-0">
                      <p className="font-semibold">
                        {a.ticker}{" "}
                        <span className="truncate text-xs font-normal text-muted-foreground">
                          {pos.name ?? pos.segment}
                        </span>
                      </p>
                      <p className="mt-0.5 text-xs text-muted-foreground">
                        Peso {formatPct(before)} →{" "}
                        <span className="font-semibold text-foreground">{formatPct(after)}</span>
                      </p>
                    </div>
                    <div className="num text-sm sm:text-right">
                      <p className="font-semibold">
                        {formatNumber(a.quantity)} {a.quantity === 1 ? "cota" : "cotas"} ×{" "}
                        {formatBRL(a.price)}
                      </p>
                      <p className="text-xs text-muted-foreground">{formatBRL(a.cost)}</p>
                    </div>
                    <div className="num text-sm sm:w-36 sm:text-right">
                      <p className="font-semibold text-gain">+{formatBRL(a.monthlyIncome)}/mês</p>
                      <p className="text-xs text-muted-foreground">renda estimada</p>
                    </div>
                  </li>
                );
              })}
            </ul>

            <dl className="mt-4 grid gap-3 sm:grid-cols-3">
              <div className="rounded-xl border border-border bg-background/40 p-3">
                <dt className="text-[11px] font-medium uppercase tracking-wider text-muted-foreground">
                  Total investido
                </dt>
                <dd className="num mt-1 text-base font-semibold">{formatBRL(plan.spent)}</dd>
                <p className="mt-0.5 text-[11px] text-muted-foreground">
                  {plan.leftover > 0
                    ? `Sobra ${formatBRL(plan.leftover)} sem cota inteira`
                    : "Todo o valor virou cotas"}
                </p>
              </div>
              <div className="rounded-xl border border-border bg-background/40 p-3">
                <dt className="text-[11px] font-medium uppercase tracking-wider text-muted-foreground">
                  Renda adicional
                </dt>
                <dd className="num mt-1 text-base font-semibold text-gain">
                  +{formatBRL(plan.monthlyIncome)}/mês
                </dd>
                <p className="num mt-0.5 text-[11px] text-muted-foreground">
                  de {formatBRL(monthlyIncome)} para {formatBRL(monthlyIncome + plan.monthlyIncome)}
                  /mês
                </p>
              </div>
              <div className="rounded-xl border border-border bg-background/40 p-3">
                <dt className="text-[11px] font-medium uppercase tracking-wider text-muted-foreground">
                  Yield do aporte
                </dt>
                <dd className="num mt-1 text-base font-semibold">{formatPct(addedYield)}</dd>
                <p className="mt-0.5 text-[11px] text-muted-foreground">
                  proventos 12m sobre o valor investido
                </p>
              </div>
            </dl>

            {mode === "ceiling" && excluded > 0 && (
              <p className="mt-3 text-xs text-muted-foreground">
                {excluded} {excluded === 1 ? "fundo ficou" : "fundos ficaram"} fora do plano por
                estar acima do preço teto (ou sem proventos para calcular o teto).
              </p>
            )}
          </>
        )}

        <p className="mt-4 text-[11px] text-muted-foreground">
          Aportes simulados com preços de cota inteira; custos de corretagem e emolumentos não são
          considerados. A renda adicional usa os proventos dos últimos 12 meses por cota e não
          garante pagamentos futuros.
        </p>
      </section>
    </div>
  );
}
