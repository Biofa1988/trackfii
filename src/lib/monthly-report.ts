// Executive monthly report data. Pure functions with tests in monthly-report.test.ts: the dashboard,
// the PDF renderer and the UI all consume the same numbers, so the PDF never invents values.
// The PDF itself is generated in the browser (monthly-report-pdf.ts) and never uploaded.

import { brtMonthKey } from "./benchmark";
import {
  dividendYield,
  periodReturn,
  type PeriodReturn,
  type PortfolioHistoryPoint,
} from "./dashboard";
import {
  capitalNeededForGoal,
  goalProgress,
  monthLabel,
  round2,
} from "./fii";
import {
  formatBRL,
  formatDate,
  formatDateTimeBR,
  formatNumber,
  formatPctValue,
  formatSignedPct,
} from "./format";

export type ReportPriceSource = "live" | "delayed" | "manual" | "cost" | string;

export interface ReportPositionInput {
  ticker: string;
  segment: string;
  quantity: number;
  avgPrice: number;
  price: number;
  priceSource: ReportPriceSource;
  marketValue: number;
  invested: number;
  gain: number;
  gainPct: number;
  dividends12m: number;
  fundDividends12m: number;
  totalGain: number;
  totalGainPct: number;
}

export interface ReportTransactionInput {
  ticker: string;
  kind: string;
  quantity: number;
  price: number;
  fees: number;
  trade_date: string;
}

export interface ReportDividendInput {
  ticker: string;
  amount: number;
  pay_date: string;
}

export interface ReportAlertInput {
  ticker: string;
  kind: string;
  active: boolean;
}

export interface TriggeredAlertInput {
  ticker: string;
  description: string;
  current?: string | null | undefined;
}

export interface ReportQuoteSources {
  b3?: number | undefined;
  yahoo?: number | undefined;
  brapi?: number | undefined;
  close?: number | undefined;
}

export interface ReportQuotesInput {
  marketOpen?: boolean | undefined;
  updatedAt?: number | null | undefined;
  warning?: string | null | undefined;
  errors?: string[] | undefined;
  sources?: ReportQuoteSources | undefined;
}

export interface ReportIncomeSeriesPoint {
  month: string;
  label: string;
  total: number;
}

export interface ReportIncomeInput {
  monthlyIncome: number;
  income12m: number;
  yieldOnCost: number;
  source: "fund" | "registered";
  months: ReportIncomeSeriesPoint[];
  loading?: boolean | undefined;
  hasData?: boolean | undefined;
}

export interface ReportTotalsInput {
  patrimony: number;
  invested: number;
  gain: number;
  gainPct: number;
  income12m: number;
  monthlyIncome: number;
  yieldOnCost: number;
  dividendsReceived: number;
  totalGain: number;
  totalGainPct: number;
}

export interface MonthlyReportInput {
  generatedAt: string;
  /** "YYYY-MM"; defaults to the current month in Brasília time. */
  referenceMonth?: string | undefined;
  goal: number;
  positions: ReportPositionInput[];
  totals: ReportTotalsInput;
  income: ReportIncomeInput;
  history: PortfolioHistoryPoint[];
  transactions: ReportTransactionInput[];
  dividends: ReportDividendInput[];
  alerts?: ReportAlertInput[] | undefined;
  triggeredAlerts?: TriggeredAlertInput[] | undefined;
  quotes?: ReportQuotesInput | undefined;
}

export interface ReportMonthReturn {
  fromMonth: string;
  fromLabel: string;
  toMonth: string;
  toLabel: string;
  start: number;
  end: number;
  change: number;
  pct: number | null;
}

export interface ReportHistoryPoint extends PortfolioHistoryPoint {
  label: string;
}

export interface ReportMovement {
  date: string;
  ticker: string;
  kind: "buy" | "sell";
  quantity: number;
  price: number;
  fees: number;
  /** Buy: quantity * price + fees. Sell: quantity * price - fees. */
  total: number;
}

export interface ReportSegmentConcentration {
  segment: string;
  value: number;
  pct: number;
  funds: number;
}

export type RiskLevel = "high" | "medium" | "info";

export interface ReportRiskFlag {
  level: RiskLevel;
  message: string;
}

export interface ReportGoalEvolutionPoint {
  month: string;
  label: string;
  income: number;
  progressPct: number;
}

export interface ReportGoalTrend {
  currentAvg: number;
  previousAvg: number;
  changePct: number | null;
}

export interface MonthlyReport {
  referenceMonth: string;
  monthLabel: string;
  monthShortLabel: string;
  generatedAtISO: string;
  generatedAtLabel: string;
  filename: string;
  patrimony: {
    value: number;
    invested: number;
    unrealizedGain: number;
    unrealizedPct: number;
    totalReturn: number;
    totalReturnPct: number;
    dividendsReceived: number;
    positionsCount: number;
    monthChange: number | null;
    monthChangePct: number | null;
  };
  performance: {
    monthReturn: ReportMonthReturn | null;
    trailing12m: PeriodReturn;
    dy12m: number;
    yieldOnCost: number;
    history: ReportHistoryPoint[];
  };
  dividends: {
    monthTotal: number;
    registeredMonthCount: number;
    registeredMonthTotal: number;
    last12mTotal: number;
    monthlyAverage3m: number;
    yieldOnCost: number;
    source: "fund" | "registered";
    sourceLabel: string;
    series: ReportIncomeSeriesPoint[];
  };
  movements: {
    month: string;
    items: ReportMovement[];
    buys: ReportMovement[];
    sells: ReportMovement[];
    buysTotal: number;
    sellsTotal: number;
    netContributions: number;
    count: number;
  };
  risks: {
    concentration: ReportSegmentConcentration[];
    topSegment: ReportSegmentConcentration | null;
    topPosition: { ticker: string; value: number; pct: number } | null;
    flags: ReportRiskFlag[];
    triggeredAlerts: TriggeredAlertInput[];
    activeAlertsCount: number;
    priceQuality: {
      realtime: number;
      delayed: number;
      manual: number;
      cost: number;
    };
    quotesWarning: string | null;
    quotesErrors: string[];
  };
  goal: {
    target: number;
    estimatedMonthlyIncome: number;
    progressPct: number;
    met: boolean;
    gapPerMonth: number;
    capitalNeeded: number | null;
    evolution: ReportGoalEvolutionPoint[];
    trend: ReportGoalTrend | null;
  };
  positions: ReportPositionInput[];
  highlights: string[];
  notes: string[];
}

const MONTHS_FULL = [
  "janeiro",
  "fevereiro",
  "março",
  "abril",
  "maio",
  "junho",
  "julho",
  "agosto",
  "setembro",
  "outubro",
  "novembro",
  "dezembro",
];

export function fullMonthLabel(key: string): string {
  const [y, m] = key.split("-");
  return `${MONTHS_FULL[Number(m) - 1] ?? m}/${y ?? ""}`;
}

export function reportFileName(referenceMonth: string): string {
  return `trackfii-relatorio-mensal-${referenceMonth}.pdf`;
}

function safeNumber(value: number | null | undefined): number {
  return value != null && Number.isFinite(value) ? value : 0;
}

function pctOf(part: number, total: number): number {
  return total > 0 && Number.isFinite(part) ? (part / total) * 100 : 0;
}

function avg(values: number[]): number {
  if (values.length === 0) return 0;
  return round2(values.reduce((sum, v) => sum + v, 0) / values.length);
}

function normaliseReferenceMonth(value: string | undefined, generatedAt: string): string {
  if (value && /^\d{4}-(0[1-9]|1[0-2])$/.test(value)) return value;
  return brtMonthKey(new Date(generatedAt));
}

function movementTotal(kind: "buy" | "sell", quantity: number, price: number, fees: number): number {
  const gross = quantity * price;
  return round2(kind === "buy" ? gross + fees : gross - fees);
}

export function buildMonthlyReport(input: MonthlyReportInput): MonthlyReport {
  const referenceMonth = normaliseReferenceMonth(input.referenceMonth, input.generatedAt);
  const currentMonth = brtMonthKey(new Date(input.generatedAt));
  const generatedAtLabel = formatDateTimeBR(input.generatedAt);
  const positions = input.positions
    .map((position) => ({
      ...position,
      quantity: safeNumber(position.quantity),
      avgPrice: safeNumber(position.avgPrice),
      price: safeNumber(position.price),
      marketValue: safeNumber(position.marketValue),
      invested: safeNumber(position.invested),
      gain: safeNumber(position.gain),
      gainPct: safeNumber(position.gainPct),
      dividends12m: safeNumber(position.dividends12m),
      fundDividends12m: safeNumber(position.fundDividends12m),
      totalGain: safeNumber(position.totalGain),
      totalGainPct: safeNumber(position.totalGainPct),
    }))
    .sort((a, b) => b.marketValue - a.marketValue);

  const totals = input.totals;
  const patrimony = safeNumber(totals.patrimony);

  // Monthly history: only real closes, filtered up to the reference month. For the current month a
  // snapshot is used only when the history has no point yet, and only for the comparison/chart.
  const rawHistory = input.history
    .filter((point) => point.month <= referenceMonth)
    .slice()
    .sort((a, b) => a.month.localeCompare(b.month));
  const hasReferenceHistory = rawHistory.some(
    (point) => point.month === referenceMonth && point.marketValue != null,
  );
  const useCurrentSnapshot =
    referenceMonth === currentMonth && !hasReferenceHistory && patrimony > 0;
  const history: ReportHistoryPoint[] = rawHistory
    .filter((point) => !(useCurrentSnapshot && point.month === referenceMonth))
    .map((point) => ({
      ...point,
      label: monthLabel(point.month),
    }));
  if (useCurrentSnapshot) {
    history.push({
      month: referenceMonth,
      marketValue: round2(patrimony),
      invested: round2(safeNumber(totals.invested)),
      covered: positions.length,
      total: positions.length,
      label: monthLabel(referenceMonth),
    });
  }
  const chartHistory = history.slice(-12);

  const referencePoint = chartHistory.find((point) => point.month === referenceMonth);
  const previousPoint = chartHistory
    .filter((point) => point.month < referenceMonth && point.marketValue != null)
    .at(-1);
  let monthReturn: ReportMonthReturn | null = null;
  if (
    referencePoint &&
    referencePoint.marketValue != null &&
    previousPoint?.marketValue != null
  ) {
    const start = previousPoint.marketValue;
    const end = referencePoint.marketValue;
    const change = round2(end - start);
    monthReturn = {
      fromMonth: previousPoint.month,
      fromLabel: monthLabel(previousPoint.month),
      toMonth: referencePoint.month,
      toLabel: monthLabel(referencePoint.month),
      start,
      end,
      change,
      pct: start > 0 ? change / start : null,
    };
  }

  const trailing12m = periodReturn(chartHistory);
  const income = input.income;
  const dy12m = dividendYield(safeNumber(income.income12m), patrimony);
  const yieldOnCost = safeNumber(income.yieldOnCost);

  // Dividends: the summary series is the single source shared with Resumo/Metas/Proventos.
  const incomeSeries: ReportIncomeSeriesPoint[] = income.months.map((point) => ({
    month: point.month,
    label: point.label,
    total: round2(safeNumber(point.total)),
  }));
  const monthDividend = incomeSeries.find((point) => point.month === referenceMonth);
  const registeredMonth = input.dividends.filter(
    (dividend) => String(dividend.pay_date).slice(0, 7) === referenceMonth,
  );
  const registeredMonthTotal = round2(
    registeredMonth.reduce((sum, dividend) => sum + safeNumber(Number(dividend.amount)), 0),
  );
  const dividends = {
    monthTotal: monthDividend?.total ?? 0,
    registeredMonthCount: registeredMonth.length,
    registeredMonthTotal,
    last12mTotal: round2(safeNumber(income.income12m)),
    monthlyAverage3m: round2(safeNumber(income.monthlyIncome)),
    yieldOnCost,
    source: income.source,
    sourceLabel:
      income.source === "fund"
        ? "Proventos pagos pelos fundos, aplicados à posição atual"
        : "Proventos registrados manualmente",
    series: incomeSeries,
  };

  // Movements in the reference month.
  const monthTransactions = input.transactions
    .filter((tx) => String(tx.trade_date).slice(0, 7) === referenceMonth)
    .map((tx): ReportMovement => {
      const kind: "buy" | "sell" = tx.kind === "sell" ? "sell" : "buy";
      const quantity = safeNumber(Number(tx.quantity));
      const price = safeNumber(Number(tx.price));
      const fees = safeNumber(Number(tx.fees));
      return {
        date: String(tx.trade_date).slice(0, 10),
        ticker: String(tx.ticker).toUpperCase(),
        kind,
        quantity,
        price,
        fees,
        total: movementTotal(kind, quantity, price, fees),
      };
    })
    .sort((a, b) => a.date.localeCompare(b.date) || a.ticker.localeCompare(b.ticker));
  const buys = monthTransactions.filter((movement) => movement.kind === "buy");
  const sells = monthTransactions.filter((movement) => movement.kind === "sell");
  const buysTotal = round2(buys.reduce((sum, movement) => sum + movement.total, 0));
  const sellsTotal = round2(sells.reduce((sum, movement) => sum + movement.total, 0));
  const movements = {
    month: referenceMonth,
    items: monthTransactions,
    buys,
    sells,
    buysTotal,
    sellsTotal,
    netContributions: round2(buysTotal - sellsTotal),
    count: monthTransactions.length,
  };

  // Risks and concentration from the current snapshot. Values never invent missing data.
  const segments = new Map<string, ReportSegmentConcentration>();
  for (const position of positions) {
    const segment = position.segment || "Outros";
    const entry = segments.get(segment) ?? {
      segment,
      value: 0,
      pct: 0,
      funds: 0,
    };
    entry.value = round2(entry.value + position.marketValue);
    entry.funds += 1;
    segments.set(segment, entry);
  }
  const concentration = Array.from(segments.values())
    .map((entry) => ({ ...entry, pct: pctOf(entry.value, patrimony) }))
    .sort((a, b) => b.value - a.value);
  const topSegment = concentration[0] ?? null;
  const topPositionEntry = positions[0];
  const topPosition = topPositionEntry
    ? {
        ticker: topPositionEntry.ticker,
        value: round2(topPositionEntry.marketValue),
        pct: pctOf(topPositionEntry.marketValue, patrimony),
      }
    : null;

  const priceQuality = { realtime: 0, delayed: 0, manual: 0, cost: 0 };
  for (const position of positions) {
    if (position.priceSource === "live") priceQuality.realtime += 1;
    else if (position.priceSource === "delayed") priceQuality.delayed += 1;
    else if (position.priceSource === "manual") priceQuality.manual += 1;
    else if (position.priceSource === "cost") priceQuality.cost += 1;
  }
  const triggeredAlerts = input.triggeredAlerts ?? [];
  const activeAlertsCount = (input.alerts ?? []).filter((alert) => alert.active).length;
  const quotesWarning = input.quotes?.warning ?? null;
  const quotesErrors = input.quotes?.errors ?? [];

  const flags: ReportRiskFlag[] = [];
  if (topSegment && topSegment.pct >= 40) {
    flags.push({
      level: "high",
      message: `Concentração elevada em ${topSegment.segment}: ${formatPctValue(topSegment.pct, 1)} do patrimônio (referência de 40%).`,
    });
  } else if (topSegment && topSegment.pct >= 30) {
    flags.push({
      level: "medium",
      message: `Concentração moderada em ${topSegment.segment}: ${formatPctValue(topSegment.pct, 1)} do patrimônio.`,
    });
  }
  if (topPosition && topPosition.pct >= 20) {
    flags.push({
      level: "medium",
      message: `Maior posição em ${topPosition.ticker}: ${formatPctValue(topPosition.pct, 1)} do patrimônio (${formatBRL(topPosition.value)}).`,
    });
  }
  if (positions.length > 0 && positions.length <= 2) {
    flags.push({
      level: "medium",
      message: `Carteira com poucos fundos (${positions.length}); a diversificação é limitada.`,
    });
  }
  if (priceQuality.manual + priceQuality.cost > 0) {
    flags.push({
      level: "medium",
      message: `${priceQuality.manual + priceQuality.cost} posição(ões) sem cotação de mercado (preço manual ou custo médio).`,
    });
  }
  if (priceQuality.delayed > 0) {
    flags.push({
      level: "info",
      message: `${priceQuality.delayed} posição(ões) com cotação atrasada (fonte gratuita com defasagem).`,
    });
  }
  if (triggeredAlerts.length > 0) {
    flags.push({
      level: "medium",
      message: `${triggeredAlerts.length} alerta(s) disparado(s) no momento da geração.`,
    });
  }
  if (quotesErrors.length > 0) {
    flags.push({
      level: "info",
      message: `Falha ao atualizar a cotação de ${quotesErrors.length} fundo(s) na última consulta.`,
    });
  }

  const risks = {
    concentration,
    topSegment,
    topPosition,
    flags,
    triggeredAlerts,
    activeAlertsCount,
    priceQuality,
    quotesWarning,
    quotesErrors,
  };

  // Goal: current goal applied to the income series. There is no goal history table, so the
  // evolution shows estimated income as a percentage of the current goal, never a fake past goal.
  const goalTarget = safeNumber(input.goal);
  const estimatedMonthlyIncome = safeNumber(income.monthlyIncome);
  const progressPct = goalTarget > 0 ? goalProgress(estimatedMonthlyIncome, goalTarget) * 100 : 0;
  const completeMonths = incomeSeries.slice(-4, -1).map((point) => point.total);
  const previousMonths = incomeSeries.slice(-7, -4).map((point) => point.total);
  const currentAvg = avg(completeMonths);
  const previousAvg = avg(previousMonths);
  const trend =
    completeMonths.length > 0
      ? {
          currentAvg,
          previousAvg,
          changePct: previousAvg > 0 ? ((currentAvg - previousAvg) / previousAvg) * 100 : null,
        }
      : null;
  const goal = {
    target: goalTarget,
    estimatedMonthlyIncome,
    progressPct: round2(progressPct),
    met: goalTarget > 0 && estimatedMonthlyIncome >= goalTarget,
    gapPerMonth: round2(Math.max(0, goalTarget - estimatedMonthlyIncome)),
    capitalNeeded: capitalNeededForGoal(goalTarget, estimatedMonthlyIncome, patrimony),
    evolution: incomeSeries.slice(-6).map((point) => ({
      month: point.month,
      label: point.label,
      income: point.total,
      progressPct:
        goalTarget > 0 ? round2(Math.min(100, Math.max(0, (point.total / goalTarget) * 100))) : 0,
    })),
    trend,
  };

  // Observations and method notes for the PDF footer.
  const notes: string[] = [];
  notes.push(
    "Relatório gerado automaticamente com os dados da conta no momento indicado; a geração do PDF acontece no navegador e não envia dados para servidores externos.",
  );
  if (income.source === "registered") {
    notes.push(
      "A renda usa os proventos registrados manualmente porque ainda não há histórico público suficiente dos fundos.",
    );
  } else {
    notes.push(
      "Proventos usam o histórico público dos fundos aplicado à posição atual; pagamentos futuros são estimativas e não têm garantia.",
    );
  }
  if (priceQuality.manual + priceQuality.cost > 0) {
    notes.push("Posições sem cotação de mercado usam preço manual ou o custo médio cadastrado.");
  }
  if (income.loading) {
    notes.push(
      "O histórico de proventos ainda estava sendo carregado no momento da geração; valores podem estar incompletos.",
    );
  }
  notes.push(
    "Cotações, indicadores e proventos podem ter defasagem. Este relatório é informativo e não constitui recomendação de investimento; confirme decisões fiscais com um contador.",
  );

  const highlights: string[] = [];
  highlights.push(
    positions.length > 0
      ? `Patrimônio de ${formatBRL(patrimony)} em ${positions.length} ${positions.length === 1 ? "fundo" : "fundos"}, com custo investido de ${formatBRL(safeNumber(totals.invested))}.`
      : `Patrimônio atual de ${formatBRL(patrimony)}; nenhuma posição cadastrada.`,
  );
  if (positions.length > 0) {
    highlights.push(
      `Resultado não realizado de ${formatBRL(safeNumber(totals.gain))} (${formatSignedPct(safeNumber(totals.gainPct))}); retorno total com proventos de ${formatBRL(safeNumber(totals.totalGain))} (${formatSignedPct(safeNumber(totals.totalGainPct))}).`,
    );
  }
  if (monthReturn && monthReturn.pct != null) {
    highlights.push(
      `No mês (${monthLabel(referenceMonth)}), o patrimônio variou ${formatBRL(monthReturn.change)} (${formatSignedPct(monthReturn.pct)}) frente a ${monthReturn.fromLabel}, com base nos fechamentos mensais.`,
    );
  } else {
    highlights.push(
      "Ainda não há dois fechamentos mensais comparáveis para calcular a variação do mês.",
    );
  }
  highlights.push(
    `Proventos de ${formatBRL(dividends.monthTotal)} no mês e ${formatBRL(dividends.last12mTotal)} nos últimos 12 meses (média mensal estimada de ${formatBRL(dividends.monthlyAverage3m)}).`,
  );
  highlights.push(
    movements.count > 0
      ? `Movimentações no mês: ${buys.length} compra(s) e ${sells.length} venda(s), com aportes líquidos de ${formatBRL(movements.netContributions)}.`
      : "Nenhuma compra ou venda registrada no mês de referência.",
  );
  highlights.push(
    goalTarget > 0
      ? goal.met
        ? `Meta de renda de ${formatBRL(goalTarget)}/mês atingida pela renda estimada de ${formatBRL(estimatedMonthlyIncome)}.`
        : `Meta de renda: ${formatPctValue(progressPct, 1)} de ${formatBRL(goalTarget)}/mês; faltam ${formatBRL(goal.gapPerMonth)} por mês.`
      : "Nenhuma meta de renda mensal configurada.",
  );
  if (flags.length > 0) {
    highlights.push(`${flags.length} ponto(s) de atenção no bloco de riscos e concentração.`);
  }

  return {
    referenceMonth,
    monthLabel: fullMonthLabel(referenceMonth),
    monthShortLabel: monthLabel(referenceMonth),
    generatedAtISO: input.generatedAt,
    generatedAtLabel,
    filename: reportFileName(referenceMonth),
    patrimony: {
      value: round2(patrimony),
      invested: round2(safeNumber(totals.invested)),
      unrealizedGain: round2(safeNumber(totals.gain)),
      unrealizedPct: safeNumber(totals.gainPct),
      totalReturn: round2(safeNumber(totals.totalGain)),
      totalReturnPct: safeNumber(totals.totalGainPct),
      dividendsReceived: round2(safeNumber(totals.dividendsReceived)),
      positionsCount: positions.length,
      monthChange: monthReturn?.change ?? null,
      monthChangePct: monthReturn?.pct ?? null,
    },
    performance: {
      monthReturn,
      trailing12m,
      dy12m,
      yieldOnCost,
      history: chartHistory,
    },
    dividends,
    movements,
    risks,
    goal,
    positions,
    highlights,
    notes,
  };
}

/** Small helper used by the PDF renderer and tests to label the month range of the history. */
export function historyRangeLabel(points: ReportHistoryPoint[]): string {
  const valid = points.filter((point) => point.marketValue != null);
  if (valid.length === 0) return "sem histórico";
  const first = valid[0]!;
  const last = valid[valid.length - 1]!;
  return `${monthLabel(first.month)} a ${monthLabel(last.month)}`;
}

/** Formats a movement row for compact display, used by the PDF and the UI preview. */
export function describeMovement(movement: ReportMovement): string {
  return `${formatDate(movement.date)} — ${movement.ticker} — ${movement.kind === "buy" ? "Compra" : "Venda"} de ${formatNumber(movement.quantity)} cotas a ${formatBRL(movement.price)} (${formatBRL(movement.total)})`;
}
