// Pure portfolio math for FIIs — no I/O, covered by src/lib/fii.test.ts.

export type TxKind = "buy" | "sell";

export interface TxInput {
  ticker: string;
  kind: TxKind;
  quantity: number;
  price: number;
  fees: number;
  trade_date: string; // YYYY-MM-DD
}

export interface DividendInput {
  ticker: string;
  amount: number;
  pay_date: string; // YYYY-MM-DD
}

export interface Position {
  ticker: string;
  quantity: number;
  avgPrice: number;
  invested: number;
  realized: number;
}

/**
 * Standard fund categories (segment stored in `assets.segment`). The labels are the ones shown in
 * the asset dialog, the portfolio cards and the allocation chart; imports map market/B3 spellings
 * into them with `normalizeSegment`. "Outros" stays as the fallback for funds not yet classified.
 */
export const SEGMENTS = [
  "Papel – CRI / Recebíveis",
  "Tijolo – Logística",
  "Tijolo – Shopping",
  "Tijolo – Lajes Corporativas",
  "Tijolo – Varejo",
  "Tijolo – Residencial",
  "Tijolo – Hospitalar",
  "Tijolo – Educacional",
  "Tijolo – Hotéis",
  "Desenvolvimento Imobiliário",
  "Fundo de Fundos (FOF)",
  "Híbrido / Multiestratégia",
  "Fiagro – Agronegócio",
  "Fiagro – Terras Agrícolas",
  "Outros",
] as const;

export type Segment = (typeof SEGMENTS)[number];

/** Accent/punctuation-insensitive key so "Logística", "logistica" and "Tijolo – Logística" match. */
function segmentKey(raw: string): string {
  return raw
    .normalize("NFD")
    .replace(/[\u0300-\u036f]/g, "")
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, " ")
    .trim();
}

const SEGMENT_BY_KEY = new Map<string, Segment>(SEGMENTS.map((s) => [segmentKey(s), s]));

/** Market/B3/legacy spellings mapped to the standard labels. */
const SEGMENT_ALIASES: Record<string, Segment> = {
  // Papel
  papel: "Papel – CRI / Recebíveis",
  "papel cri": "Papel – CRI / Recebíveis",
  "papel recebiveis": "Papel – CRI / Recebíveis",
  recebiveis: "Papel – CRI / Recebíveis",
  "recebiveis imobiliarios": "Papel – CRI / Recebíveis",
  cri: "Papel – CRI / Recebíveis",
  "cri recebiveis": "Papel – CRI / Recebíveis",
  "credito imobiliario": "Papel – CRI / Recebíveis",
  // Tijolo
  logistica: "Tijolo – Logística",
  galpoes: "Tijolo – Logística",
  "galpoes logisticos": "Tijolo – Logística",
  shopping: "Tijolo – Shopping",
  shoppings: "Tijolo – Shopping",
  mall: "Tijolo – Shopping",
  malls: "Tijolo – Shopping",
  "lajes corporativas": "Tijolo – Lajes Corporativas",
  lajes: "Tijolo – Lajes Corporativas",
  corporativo: "Tijolo – Lajes Corporativas",
  escritorios: "Tijolo – Lajes Corporativas",
  varejo: "Tijolo – Varejo",
  "renda urbana": "Tijolo – Varejo",
  "renda de rua": "Tijolo – Varejo",
  residencial: "Tijolo – Residencial",
  hospitalar: "Tijolo – Hospitalar",
  hospital: "Tijolo – Hospitalar",
  saude: "Tijolo – Hospitalar",
  educacional: "Tijolo – Educacional",
  educacao: "Tijolo – Educacional",
  hoteis: "Tijolo – Hotéis",
  hotel: "Tijolo – Hotéis",
  "desenvolvimento imobiliario": "Desenvolvimento Imobiliário",
  desenvolvimento: "Desenvolvimento Imobiliário",
  incorporacao: "Desenvolvimento Imobiliário",
  // Outros tipos
  "fundo de fundos": "Fundo de Fundos (FOF)",
  "fundo de fundo": "Fundo de Fundos (FOF)",
  fof: "Fundo de Fundos (FOF)",
  hibrido: "Híbrido / Multiestratégia",
  multiestrategia: "Híbrido / Multiestratégia",
  misto: "Híbrido / Multiestratégia",
  agro: "Fiagro – Agronegócio",
  fiagro: "Fiagro – Agronegócio",
  agronegocio: "Fiagro – Agronegócio",
  agricola: "Fiagro – Agronegócio",
  "terras agricolas": "Fiagro – Terras Agrícolas",
  terras: "Fiagro – Terras Agrícolas",
  farmland: "Fiagro – Terras Agrícolas",
  outros: "Outros",
  outro: "Outros",
  "nao classificado": "Outros",
};

/** Maps any known spelling (market, B3, old app labels) to a standard segment; null when unknown. */
export function segmentFromText(raw: string | null | undefined): Segment | null {
  const key = segmentKey(String(raw ?? ""));
  if (!key) return null;
  return SEGMENT_BY_KEY.get(key) ?? SEGMENT_ALIASES[key] ?? null;
}

/** Standard segment for display/storage; unknown or empty labels become "Outros". */
export function normalizeSegment(raw: string | null | undefined): Segment {
  return segmentFromText(raw) ?? "Outros";
}

export function normalizeTicker(raw: string): string {
  return raw.trim().toUpperCase().replace(/\s+/g, "");
}

export function isValidTicker(t: string): boolean {
  return /^[A-Z]{4}\d{1,2}[A-Z]?$/.test(t);
}

/** Average-price positions; sells reduce cost at the current average and book realized P/L. */
export function computePositions(txs: TxInput[]): Position[] {
  const sorted = [...txs].sort((a, b) => a.trade_date.localeCompare(b.trade_date));
  const map = new Map<string, Position>();
  for (const tx of sorted) {
    const t = normalizeTicker(tx.ticker);
    const p = map.get(t) ?? { ticker: t, quantity: 0, avgPrice: 0, invested: 0, realized: 0 };
    const qty = Number(tx.quantity);
    const price = Number(tx.price);
    const fees = Number(tx.fees) || 0;
    if (tx.kind === "buy") {
      p.invested += qty * price + fees;
      p.quantity += qty;
    } else {
      const sellQty = Math.min(qty, p.quantity);
      const avg = p.quantity > 0 ? p.invested / p.quantity : 0;
      p.realized += sellQty * price - fees - sellQty * avg;
      p.invested -= sellQty * avg;
      p.quantity -= sellQty;
    }
    p.avgPrice = p.quantity > 0 ? p.invested / p.quantity : 0;
    if (p.quantity <= 1e-9) {
      p.quantity = 0;
      p.invested = 0;
      p.avgPrice = 0;
    }
    map.set(t, p);
  }
  return [...map.values()];
}

function monthKey(d: Date): string {
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, "0")}`;
}

const MONTHS_PT = [
  "jan",
  "fev",
  "mar",
  "abr",
  "mai",
  "jun",
  "jul",
  "ago",
  "set",
  "out",
  "nov",
  "dez",
];

export function monthLabel(key: string): string {
  const [y = "", m = "1"] = key.split("-");
  return `${MONTHS_PT[Number(m) - 1]}/${y.slice(2)}`;
}

/** Dividend totals for the last `months` calendar months, ending at `today`'s month. */
export function monthlyDividends(divs: DividendInput[], months: number, today: Date) {
  const keys: string[] = [];
  for (let i = months - 1; i >= 0; i--) {
    keys.push(monthKey(new Date(today.getFullYear(), today.getMonth() - i, 1)));
  }
  const totals = new Map(keys.map((k) => [k, 0]));
  for (const d of divs) {
    const k = d.pay_date.slice(0, 7);
    if (totals.has(k)) totals.set(k, (totals.get(k) ?? 0) + Number(d.amount));
  }
  return keys.map((k) => ({ month: k, label: monthLabel(k), total: round2(totals.get(k) ?? 0) }));
}

/** Estimated monthly passive income: average of the last 3 complete months (current month excluded). */
export function projectedMonthlyIncome(divs: DividendInput[], today: Date): number {
  const prev = new Date(today.getFullYear(), today.getMonth() - 1, 1);
  const last3 = monthlyDividends(divs, 3, prev);
  return round2(last3.reduce((s, m) => s + m.total, 0) / 3);
}

export function dividendsLast12m(divs: DividendInput[], today: Date): number {
  return round2(monthlyDividends(divs, 12, today).reduce((s, m) => s + m.total, 0));
}

export interface FundDividendInput {
  ticker: string;
  payDate: string | null; // YYYY-MM-DD
  value: number; // per share
}

/**
 * Monthly dividends (R$) that today's position would have received over the last `months` calendar
 * months, using the funds' public payment history. The current quantity is used on purpose: position
 * snapshots imported from the B3 have no historical trades, so a quantity-at-date rule would show zero.
 */
export function monthlyFundDividends(
  divs: FundDividendInput[],
  holdings: { ticker: string; quantity: number }[],
  months: number,
  today: Date,
): { month: string; label: string; total: number }[] {
  const keys: string[] = [];
  for (let i = months - 1; i >= 0; i--) {
    keys.push(monthKey(new Date(today.getFullYear(), today.getMonth() - i, 1)));
  }
  const totals = new Map(keys.map((k) => [k, 0]));
  const quantities = new Map(
    holdings.map((h) => [normalizeTicker(h.ticker), Number(h.quantity) || 0]),
  );
  for (const d of divs) {
    if (!d.payDate || !(Number(d.value) > 0)) continue;
    const key = d.payDate.slice(0, 7);
    if (!totals.has(key)) continue;
    const quantity = quantities.get(normalizeTicker(d.ticker)) ?? 0;
    if (quantity <= 0) continue;
    totals.set(key, (totals.get(key) ?? 0) + Number(d.value) * quantity);
  }
  return keys.map((k) => ({ month: k, label: monthLabel(k), total: round2(totals.get(k) ?? 0) }));
}

/**
 * Dividends per share (R$) that the fund paid in the last `months` calendar months, from its public
 * history. Independent of the position, so it also feeds the price ceiling.
 */
export function fundDividendsPerShare(
  ticker: string,
  divs: FundDividendInput[],
  months: number,
  today: Date,
): number {
  const t = normalizeTicker(ticker);
  const rows = divs.filter((d) => normalizeTicker(d.ticker) === t);
  return round2(
    monthlyFundDividends(rows, [{ ticker: t, quantity: 1 }], months, today).reduce(
      (s, m) => s + m.total,
      0,
    ),
  );
}

/** Dividend yield (%) that the last 12 months of dividends represent at a price. */
export function dividendYieldOnPrice(dividendPerShare12m: number, price: number): number | null {
  if (!(price > 0) || !(dividendPerShare12m > 0)) return null;
  return round2((dividendPerShare12m / price) * 100);
}

/**
 * Maximum price to pay for a fund to yield at least `targetYieldPct` a year,
 * using the dividends per share of the last 12 months. E.g. R$ 12/year at 8% → R$ 150.
 */
export function priceCeiling(
  dividendPerShare12m: number | null | undefined,
  targetYieldPct: number,
): number | null {
  if (dividendPerShare12m == null || !(dividendPerShare12m > 0) || !(targetYieldPct > 0))
    return null;
  return round2(dividendPerShare12m / (targetYieldPct / 100));
}

export type CeilingStatus = "barato" | "justo" | "caro";

/**
 * Compares a price with the ceiling: at or below it the fund pays the target yield ("barato"),
 * up to 10% above it is close enough ("justo"), above that it is "caro".
 */
export function ceilingStatus(
  price: number | null | undefined,
  ceiling: number | null | undefined,
  tolerance = 0.1,
): CeilingStatus | null {
  if (price == null || ceiling == null || !(price > 0) || !(ceiling > 0)) return null;
  if (price <= ceiling) return "barato";
  if (price <= ceiling * (1 + tolerance)) return "justo";
  return "caro";
}

export interface TotalReturn {
  gain: number;
  pct: number;
}

/** Money result including dividends already received (not just the price change). */
export function totalReturn(
  marketValue: number,
  dividendsReceived: number,
  invested: number,
): TotalReturn {
  const gain = round2(marketValue + dividendsReceived - invested);
  return { gain, pct: invested > 0 ? gain / invested : 0 };
}

export interface UpcomingDividendInput {
  ticker: string;
  comDate: string | null; // YYYY-MM-DD ("data com"), when the holder is entitled
  payDate: string | null; // YYYY-MM-DD
  value: number; // per share
}

export interface UpcomingDividend extends UpcomingDividendInput {
  quantity: number;
  amount: number;
}

/** Units of a fund held at the end of `date` (inclusive). A null date means the current position. */
export function quantityHeldAt(txs: TxInput[], ticker: string, date: string | null): number {
  const t = normalizeTicker(ticker);
  const rows = txs
    .filter((x) => normalizeTicker(x.ticker) === t)
    .sort((a, b) => a.trade_date.localeCompare(b.trade_date));
  let qty = 0;
  for (const x of rows) {
    if (date != null && x.trade_date > date) break;
    qty += x.kind === "buy" ? Number(x.quantity) : -Number(x.quantity);
  }
  return Math.max(0, qty);
}

/**
 * Dividends already announced but not yet paid for the user's funds, with the amount they will receive.
 * The quantity is the position on the "data com" (or the current one when the source omits it), so
 * buying after the data com does not inflate the amount.
 */
export function upcomingDividends(
  divs: UpcomingDividendInput[],
  txs: TxInput[],
  today: string, // YYYY-MM-DD
  maxPerTicker = 6,
): UpcomingDividend[] {
  const perTicker = new Map<string, number>();
  const out: UpcomingDividend[] = [];
  for (const d of divs) {
    if (!d.payDate || d.payDate < today || !(Number(d.value) > 0)) continue;
    const t = normalizeTicker(d.ticker);
    const seen = perTicker.get(t) ?? 0;
    if (seen >= maxPerTicker) continue;
    const quantity = quantityHeldAt(txs, t, d.comDate);
    if (quantity <= 0) continue;
    perTicker.set(t, seen + 1);
    out.push({ ...d, ticker: t, quantity, amount: round2(quantity * Number(d.value)) });
  }
  return out.sort((a, b) => (a.payDate ?? "").localeCompare(b.payDate ?? ""));
}

export function upcomingTotal(items: UpcomingDividend[]): number {
  return round2(items.reduce((s, d) => s + d.amount, 0));
}

export interface EstimatedDividend {
  ticker: string;
  comDate: string;
  payDate: string;
  value: number;
  quantity: number;
  amount: number;
  lastPayDate: string;
}

const DAY_MS = 86_400_000;

function isoDate(iso: string): number {
  const [y = 1970, m = 1, d = 1] = iso.slice(0, 10).split("-").map(Number);
  return Date.UTC(y, m - 1, d);
}

function addDaysISO(iso: string, days: number): string {
  return new Date(isoDate(iso) + days * DAY_MS).toISOString().slice(0, 10);
}

function daysBetween(from: string, to: string): number {
  return Math.round((isoDate(to) - isoDate(from)) / DAY_MS);
}

/**
 * Projection of the next payment for funds whose next dividend was not announced yet, based on the
 * fund's own history (last value and average interval between payments). Funds already covered by
 * an announced dividend are skipped, so the same payment is never counted twice.
 */
export function estimatedUpcomingDividends(
  history: UpcomingDividendInput[],
  txs: TxInput[],
  today: string, // YYYY-MM-DD
  announced: UpcomingDividend[] = [],
): EstimatedDividend[] {
  const covered = new Set(announced.map((d) => normalizeTicker(d.ticker)));
  const byTicker = new Map<string, UpcomingDividendInput[]>();
  for (const d of history) {
    if (!d.comDate || !d.payDate || !(Number(d.value) > 0)) continue;
    const t = normalizeTicker(d.ticker);
    const rows = byTicker.get(t);
    if (rows) rows.push({ ...d, ticker: t });
    else byTicker.set(t, [{ ...d, ticker: t }]);
  }

  const out: EstimatedDividend[] = [];
  for (const [t, rows] of byTicker) {
    if (covered.has(t)) continue;
    rows.sort((a, b) => (a.payDate ?? "").localeCompare(b.payDate ?? ""));
    const last = rows[rows.length - 1]!;
    const lastPayDate = last.payDate!;

    // Average interval of up to the last 4 payments, ignoring atypical gaps.
    const gaps: number[] = [];
    for (let i = Math.max(1, rows.length - 4); i < rows.length; i++) {
      const gap = daysBetween(rows[i - 1]!.payDate!, rows[i]!.payDate!);
      if (gap >= 20 && gap <= 45) gaps.push(gap);
    }
    const interval = gaps.length ? Math.round(gaps.reduce((s, g) => s + g, 0) / gaps.length) : 30;

    // Walk forward until the projected payment is in the future (handles a source that stopped updating).
    let payDate = lastPayDate;
    let comDate = last.comDate!;
    for (let steps = 0; payDate < today && steps < 3; steps++) {
      payDate = addDaysISO(payDate, interval);
      comDate = addDaysISO(comDate, interval);
    }
    if (payDate < today) continue;

    const quantity = quantityHeldAt(txs, t, comDate);
    if (quantity <= 0) continue;
    out.push({
      ticker: t,
      comDate,
      payDate,
      value: Number(last.value),
      quantity,
      amount: round2(quantity * Number(last.value)),
      lastPayDate,
    });
  }
  return out.sort((a, b) => a.payDate.localeCompare(b.payDate));
}

/** Fraction (0–1) of the monthly income goal reached. */
export function goalProgress(monthlyIncome: number, goal: number): number {
  if (goal <= 0) return 0;
  return Math.max(0, Math.min(1, monthlyIncome / goal));
}

/** Capital still needed to reach the goal at the portfolio's current monthly yield. */
export function capitalNeededForGoal(
  goal: number,
  monthlyIncome: number,
  patrimony: number,
): number | null {
  if (monthlyIncome <= 0 || patrimony <= 0) return null;
  const monthlyYield = monthlyIncome / patrimony;
  const needed = goal / monthlyYield - patrimony;
  return round2(Math.max(0, needed));
}

/**
 * Months to reach the monthly income goal contributing `monthlyContribution` every month at the
 * portfolio's current monthly yield (monthly income / patrimony), with dividends not reinvested.
 * Returns 0 when the goal is already met; null when inputs are invalid or it would take > 50 years.
 */
export function monthsToGoal(
  monthlyIncome: number,
  goal: number,
  monthlyYield: number,
  monthlyContribution: number,
): number | null {
  if (!(goal > 0)) return null;
  if (monthlyIncome >= goal) return 0;
  if (!(monthlyYield > 0) || !(monthlyContribution > 0)) return null;
  const months = Math.ceil((goal - monthlyIncome) / (monthlyYield * monthlyContribution));
  return Number.isFinite(months) && months <= 600 ? months : null;
}

/**
 * Monthly contribution needed to reach the income goal in `months` months at the current monthly
 * yield (dividends not reinvested). Returns 0 when the goal is already met; null when invalid.
 */
export function monthlyContributionForGoal(
  monthlyIncome: number,
  goal: number,
  monthlyYield: number,
  months: number,
): number | null {
  if (!(goal > 0) || !(months > 0)) return null;
  if (monthlyIncome >= goal) return 0;
  if (!(monthlyYield > 0)) return null;
  const needed = (goal - monthlyIncome) / (monthlyYield * months);
  return Number.isFinite(needed) && needed > 0 ? round2(needed) : null;
}

// ---------- Contribution simulator ----------

export type ContributionMode = "proportional" | "equal" | "ceiling";

export interface ContributionHolding {
  ticker: string;
  marketValue: number;
  price: number;
  /** Price ceiling for the target yield (12m dividends per share / target yield). */
  ceiling?: number | null;
}

export interface ContributionWeight {
  ticker: string;
  price: number;
  weight: number; // 0–1, sums to 1 among the chosen funds
}

/**
 * Target weights for the next contribution among the held funds:
 * - proportional: keeps each fund's current share of the portfolio (equal when there is no value);
 * - equal: splits the contribution evenly across the funds;
 * - ceiling: only funds at or within 10% above their price ceiling ("barato"/"justo" for the
 *   target yield), weighted by how far the ceiling sits above the price.
 * Funds without a positive price are skipped; returns [] when there is nothing eligible.
 */
export function contributionWeights(
  holdings: ContributionHolding[],
  mode: ContributionMode,
): ContributionWeight[] {
  const rows = holdings
    .map((h) => ({
      ticker: normalizeTicker(h.ticker),
      price: Number(h.price),
      marketValue: Math.max(0, Number(h.marketValue) || 0),
      ceiling: h.ceiling ?? null,
    }))
    .filter((h) => h.ticker && Number.isFinite(h.price) && h.price > 0);

  let raw: { ticker: string; price: number; raw: number }[];
  if (mode === "proportional") {
    const total = rows.reduce((s, h) => s + h.marketValue, 0);
    raw = rows.map((h) => ({
      ticker: h.ticker,
      price: h.price,
      raw: total > 0 ? h.marketValue : 1,
    }));
  } else if (mode === "equal") {
    raw = rows.map((h) => ({ ticker: h.ticker, price: h.price, raw: 1 }));
  } else {
    raw = rows.flatMap((h) => {
      const status = ceilingStatus(h.price, h.ceiling);
      if (!h.ceiling || status == null || status === "caro") return [];
      return [{ ticker: h.ticker, price: h.price, raw: h.ceiling / h.price }];
    });
  }

  const positive = raw.filter((r) => r.raw > 0);
  const total = positive.reduce((s, r) => s + r.raw, 0);
  if (!(total > 0)) return [];
  return positive
    .map((r) => ({ ticker: r.ticker, price: r.price, weight: r.raw / total }))
    .sort((a, b) => b.weight - a.weight || a.ticker.localeCompare(b.ticker));
}

export interface ContributionTarget {
  ticker: string;
  weight: number;
  price: number;
  /** Fund's dividends per share in the last 12 months, for the added income estimate. */
  dividendPerShare12m?: number;
}

export interface ContributionAllocation {
  ticker: string;
  quantity: number;
  price: number;
  cost: number;
  /** Estimated monthly income added by these shares (quantity × 12m dividends per share / 12). */
  monthlyIncome: number;
}

export interface ContributionPlan {
  amount: number;
  allocations: ContributionAllocation[];
  spent: number;
  leftover: number;
  /** Estimated monthly income added by the whole plan. */
  monthlyIncome: number;
}

/**
 * Allocates an amount across funds in whole shares, following the target weights.
 * Buying one share changes Σ|spent − target| by: −price while the share still fits under the
 * target budget, price − 2×room when it crosses the target, and +price once at/above it.
 * Each pass buys shares of the affordable fund with the smallest change (moving the plan closest
 * to the targets), in bulk while a whole share still fits the budget. `leftover` is cash that
 * cannot buy a whole share.
 */
export function planContribution(amount: number, targets: ContributionTarget[]): ContributionPlan {
  const budget = Number(amount);
  const rows = targets
    .map((t) => ({
      ticker: normalizeTicker(t.ticker),
      weight: Number(t.weight),
      price: Number(t.price),
      dividendPerShare12m: Math.max(0, Number(t.dividendPerShare12m) || 0),
    }))
    .filter(
      (t) =>
        t.ticker &&
        Number.isFinite(t.weight) &&
        t.weight > 0 &&
        Number.isFinite(t.price) &&
        t.price > 0,
    );
  const totalWeight = rows.reduce((s, t) => s + t.weight, 0);
  if (!(budget > 0) || rows.length === 0 || !(totalWeight > 0)) {
    return {
      amount: budget > 0 ? round2(budget) : 0,
      allocations: [],
      spent: 0,
      leftover: budget > 0 ? round2(budget) : 0,
      monthlyIncome: 0,
    };
  }

  const EPS = 1e-9;
  const items = rows.map((t) => ({
    ...t,
    target: (budget * t.weight) / totalWeight,
    allocated: 0,
    quantity: 0,
  }));
  let remaining = budget;

  for (let guard = 0; guard < items.length * 4 + 8; guard++) {
    let best: (typeof items)[number] | null = null;
    let bestDelta = Infinity;
    for (const t of items) {
      if (t.price > remaining + EPS) continue;
      const room = t.target - t.allocated;
      const delta = room <= EPS ? t.price : room >= t.price - EPS ? -t.price : t.price - 2 * room;
      const better =
        best == null ||
        delta < bestDelta - EPS ||
        (Math.abs(delta - bestDelta) <= EPS &&
          (t.weight > best.weight + EPS ||
            (Math.abs(t.weight - best.weight) <= EPS && t.ticker < best.ticker)));
      if (better) {
        best = t;
        bestDelta = delta;
      }
    }
    if (best == null) break;

    const affordable = Math.floor((remaining + EPS) / best.price);
    const room = best.target - best.allocated;
    const qty =
      room <= EPS
        ? affordable // already at/above target: leftover cash stays in this fund's whole shares
        : room >= best.price - EPS
          ? Math.min(Math.floor((room + EPS) / best.price), affordable)
          : 1;
    if (qty < 1) break;
    best.allocated += qty * best.price;
    remaining -= qty * best.price;
    best.quantity += qty;
  }

  const allocations = items
    .filter((t) => t.quantity > 0)
    .map((t) => ({
      ticker: t.ticker,
      quantity: t.quantity,
      price: round2(t.price),
      cost: round2(t.quantity * t.price),
      monthlyIncome: round2((t.quantity * t.dividendPerShare12m) / 12),
    }))
    .sort((a, b) => b.cost - a.cost || a.ticker.localeCompare(b.ticker));
  const spent = round2(allocations.reduce((s, a) => s + a.cost, 0));
  const monthlyIncome = round2(allocations.reduce((s, a) => s + a.monthlyIncome, 0));
  return {
    amount: round2(budget),
    allocations,
    spent,
    leftover: round2(Math.max(0, budget - spent)),
    monthlyIncome,
  };
}

export function isAlertTriggered(
  direction: "above" | "below",
  target: number,
  price: number | null | undefined,
): boolean {
  if (price == null || !Number.isFinite(price)) return false;
  return direction === "below" ? price <= target : price >= target;
}

export function round2(n: number): number {
  return Math.round(n * 100) / 100;
}

/** B3 trading window used for refresh cadence: weekdays 10:00–18:00 in Brasília time (UTC−3), holidays not considered. */
export function isB3Open(now: Date): boolean {
  const brt = new Date(now.getTime() - 3 * 60 * 60 * 1000);
  const day = brt.getUTCDay();
  if (day === 0 || day === 6) return false;
  const minutes = brt.getUTCHours() * 60 + brt.getUTCMinutes();
  return minutes >= 10 * 60 && minutes < 18 * 60;
}

/** Quote refresh interval: every minute while B3 is open, every 15 minutes otherwise. */
export function quoteRefreshMs(now: Date): number {
  return isB3Open(now) ? 60_000 : 15 * 60_000;
}

// ---------- Radar score ----------

export interface ScoreInput {
  dy?: number | null; // % 12 months
  liquidity?: number | null; // R$ per day
  pvp?: number | null;
  ffoYield?: number | null; // %
  vacancy?: number | null; // %
  properties?: number | null; // number of physical assets
  capRate?: number | null; // %
  marketValue?: number | null; // R$
  leverage?: number | null; // liabilities / assets (0-1+), when available
  dividendConsistency?: number | null; // 0-1, when available
  assetQuality?: number | null; // 0-1, when available
}

export type ScoreIndicatorKey =
  | "valuation"
  | "income"
  | "vacancy"
  | "liquidity"
  | "diversification"
  | "assetQuality"
  | "debtRisk";

export type ScoreDataStatus = "ok" | "missing" | "partial";

export interface ScoreWeightConfig {
  valuation: number;
  income: number;
  vacancy: number;
  liquidity: number;
  diversification: number;
  assetQuality: number;
  debtRisk: number;
}

export interface ScoreIndicatorResult {
  key: ScoreIndicatorKey;
  label: string;
  weight: number;
  score: number | null; // 0-100 for the indicator, null when missing
  contribution: number; // weighted points actually contributed
  status: ScoreDataStatus;
  source: string;
  justification: string;
  positives: string[];
  negatives: string[];
  missing: string[];
  metrics: Record<string, number | string | null>;
}

export interface RadarScoreResult {
  score: number; // 0-100
  label: ScoreLabel;
  coverage: number; // 0-1, weight share with data
  indicators: ScoreIndicatorResult[];
  positives: string[];
  negatives: string[];
  missing: string[];
}

export const DEFAULT_SCORE_WEIGHTS: ScoreWeightConfig = {
  valuation: 15,
  income: 25,
  vacancy: 10,
  liquidity: 15,
  diversification: 10,
  assetQuality: 15,
  debtRisk: 10,
};

export const SCORE_INDICATOR_META: Record<
  ScoreIndicatorKey,
  { label: string; source: string; defaultWeight: number }
> = {
  valuation: {
    label: "Valuation (P/VP)",
    source: "Fundamentus (indicadores diários)",
    defaultWeight: 15,
  },
  income: {
    label: "Dividend Yield e consistência",
    source: "Fundamentus (DY 12m, FFO Yield, histórico de proventos quando disponível)",
    defaultWeight: 25,
  },
  vacancy: {
    label: "Vacância",
    source: "Fundamentus (vacância física / quantidade de imóveis)",
    defaultWeight: 10,
  },
  liquidity: {
    label: "Liquidez",
    source: "Fundamentus (liquidez média diária)",
    defaultWeight: 15,
  },
  diversification: {
    label: "Diversificação",
    source: "Fundamentus (quantidade de imóveis, segmento e valor de mercado quando disponível)",
    defaultWeight: 10,
  },
  assetQuality: {
    label: "Qualidade dos ativos",
    source:
      "Fundamentus (imóveis, cap rate, segmento e consistência operacional quando disponível)",
    defaultWeight: 15,
  },
  debtRisk: {
    label: "Endividamento e riscos",
    source: "Fundamentus (ativos/passivos quando disponíveis; sem dado, não é inferido)",
    defaultWeight: 10,
  },
};

/** @deprecated Use DEFAULT_SCORE_WEIGHTS. Kept for compatibility. */
export const SCORE_WEIGHTS = {
  dy: 40,
  liquidity: 25,
  pvp: 20,
  coverage: 10,
  vacancy: 5,
} as const;

/** Legacy factor keys kept for compatibility with existing UI/tests. */
export interface LegacyScoreFactors {
  dy: number;
  liquidity: number;
  pvp: number;
  coverage: number;
  vacancy: number;
}

const clamp01 = (n: number) => Math.max(0, Math.min(1, n));

function normalizeWeights(weights: Partial<ScoreWeightConfig> | undefined): ScoreWeightConfig {
  const merged = { ...DEFAULT_SCORE_WEIGHTS, ...(weights ?? {}) };
  const entries = (Object.keys(DEFAULT_SCORE_WEIGHTS) as ScoreIndicatorKey[]).map(
    (k) => [k, Number(merged[k])] as const,
  );
  const sanitized = entries.map(([k, v]) => [k, Number.isFinite(v) && v > 0 ? v : 0] as const);
  const total = sanitized.reduce((s, [, v]) => s + v, 0);
  if (total <= 0) return { ...DEFAULT_SCORE_WEIGHTS };
  const out = {} as ScoreWeightConfig;
  for (const [k, v] of sanitized) out[k] = (v / total) * 100;
  return out;
}

function pct(n: number): string {
  return `${n.toLocaleString("pt-BR", { maximumFractionDigits: 2 })}%`;
}

function compactBRL(n: number): string {
  return n.toLocaleString("pt-BR", {
    style: "currency",
    currency: "BRL",
    notation: n >= 1_000_000 ? "compact" : "standard",
    maximumFractionDigits: n >= 1_000_000 ? 2 : 0,
  });
}

function indicatorResult(
  key: ScoreIndicatorKey,
  weight: number,
  score: number | null,
  status: ScoreDataStatus,
  justification: string,
  positives: string[] = [],
  negatives: string[] = [],
  missing: string[] = [],
  metrics: Record<string, number | string | null> = {},
): ScoreIndicatorResult {
  const meta = SCORE_INDICATOR_META[key];
  return {
    key,
    label: meta.label,
    weight,
    score,
    contribution: score == null ? 0 : (score / 100) * weight,
    status,
    source: meta.source,
    justification,
    positives,
    negatives,
    missing,
    metrics,
  };
}

function scoreValuation(f: ScoreInput, weight: number): ScoreIndicatorResult {
  const pvp = f.pvp;
  if (pvp == null || !(pvp > 0)) {
    return indicatorResult(
      "valuation",
      weight,
      null,
      "missing",
      "Avalia desconto/prêmio sobre o valor patrimonial (P/VP). Sem P/VP, o indicador não é pontuado.",
      [],
      [],
      ["P/VP não informado pela fonte."],
    );
  }
  const score = Math.round(clamp01((1.2 - pvp) / 0.4) * 100);
  const positives: string[] = [];
  const negatives: string[] = [];
  if (pvp <= 0.95)
    positives.push(
      `P/VP ${pvp.toFixed(2)} abaixo de 1,00 indica negociação com desconto patrimonial.`,
    );
  if (pvp > 1.1)
    negatives.push(`P/VP ${pvp.toFixed(2)} acima de 1,10 indica prêmio sobre o patrimônio.`);
  if (pvp < 0.5 || pvp > 2)
    negatives.push(
      "P/VP fora da faixa usual; pode indicar caso atípico ou risco de dado distorcido.",
    );
  return indicatorResult(
    "valuation",
    weight,
    score,
    "ok",
    "P/VP compara preço com valor patrimonial por cota. Faixa de referência: 0,80 (melhor) a 1,20 (pior) nesta régua; valores extremos exigem análise qualitativa.",
    positives,
    negatives,
    [],
    { pvp },
  );
}

function scoreIncome(f: ScoreInput, weight: number): ScoreIndicatorResult {
  const dy = f.dy;
  const coverage = f.dy != null && f.dy > 0 && f.ffoYield != null ? f.ffoYield / f.dy : null;
  const consistency = f.dividendConsistency;
  if (dy == null || !(dy > 0)) {
    return indicatorResult(
      "income",
      weight,
      null,
      "missing",
      "Avalia rendimento em dividendos e consistência. Sem DY 12m válido, o indicador não é pontuado.",
      [],
      [],
      ["DY 12m não informado ou zero."],
    );
  }
  const dyScore = clamp01((dy - 4) / 8);
  const coverageScore = coverage == null ? null : clamp01((coverage - 0.6) / 0.4);
  const consistencyScore = consistency == null ? null : clamp01(consistency);
  const parts: Array<[number, number]> = [[dyScore, 0.65]];
  if (coverageScore != null) parts.push([coverageScore, 0.2]);
  if (consistencyScore != null) parts.push([consistencyScore, 0.15]);
  const usedWeight = parts.reduce((s, [, w]) => s + w, 0);
  const score = Math.round((parts.reduce((s, [v, w]) => s + v * w, 0) / usedWeight) * 100);
  const positives: string[] = [];
  const negatives: string[] = [];
  const missing: string[] = [];
  if (dy >= 10 && dy <= 16) positives.push(`DY 12m de ${pct(dy)} está em patamar elevado.`);
  if (dy > 20)
    negatives.push(
      `DY 12m de ${pct(dy)} é atipicamente alto; pode refletir pagamento não recorrente ou queda de preço.`,
    );
  if (dy < 8) negatives.push(`DY 12m de ${pct(dy)} está abaixo da faixa-alvo desta régua.`);
  if (coverage != null) {
    if (coverage >= 1)
      positives.push(
        `Cobertura FFO/DY de ${coverage.toFixed(2)}x sugere geração de caixa compatível com os proventos.`,
      );
    else
      negatives.push(
        `Cobertura FFO/DY de ${coverage.toFixed(2)}x abaixo de 1,00 sugere atenção à sustentabilidade dos proventos.`,
      );
  } else {
    missing.push("FFO Yield não disponível para avaliar cobertura dos proventos.");
  }
  if (consistency != null) {
    if (consistency >= 0.7) positives.push("Histórico de proventos com boa consistência.");
    else if (consistency < 0.4) negatives.push("Histórico de proventos com baixa consistência.");
  } else {
    missing.push("Consistência histórica dos proventos não disponível na fonte agregada do radar.");
  }
  return indicatorResult(
    "income",
    weight,
    score,
    coverage == null || consistency == null ? "partial" : "ok",
    "Combina DY 12m, cobertura por FFO quando disponível e consistência histórica quando disponível. DY alto sem cobertura/consistência não é tratado como qualidade automática.",
    positives,
    negatives,
    missing,
    { dy, ffoYield: f.ffoYield ?? null, coverage, dividendConsistency: consistency ?? null },
  );
}

function scoreVacancy(f: ScoreInput, weight: number): ScoreIndicatorResult {
  const vacancy = f.vacancy;
  const properties = f.properties;
  if (vacancy == null) {
    if (properties != null && properties <= 0) {
      return indicatorResult(
        "vacancy",
        weight,
        75,
        "partial",
        "Fundo sem imóveis físicos declarados; vacância física não se aplica da mesma forma. Pontuação neutra-parcial.",
        ["Sem vacância física direta por não ter imóveis físicos declarados."],
        [],
        ["Vacância física não aplicável/ausente; avaliar risco do mandato pelo tipo de fundo."],
      );
    }
    return indicatorResult(
      "vacancy",
      weight,
      null,
      "missing",
      "Avalia vacância física. Sem dado de vacância, o indicador não é pontuado.",
      [],
      [],
      ["Vacância não informada pela fonte."],
    );
  }
  const score = Math.round(clamp01(1 - vacancy / 20) * 100);
  const positives: string[] = [];
  const negatives: string[] = [];
  if (vacancy <= 5) positives.push(`Vacância de ${pct(vacancy)} está controlada.`);
  if (vacancy >= 15)
    negatives.push(`Vacância de ${pct(vacancy)} é elevada e pode pressionar receita.`);
  return indicatorResult(
    "vacancy",
    weight,
    score,
    "ok",
    "Vacância física ponderada: 0% é melhor, 20% ou mais é pior nesta régua. Para fundos sem imóveis físicos, este indicador pode não capturar risco real.",
    positives,
    negatives,
    [],
    { vacancy, properties: properties ?? null },
  );
}

function scoreLiquidity(f: ScoreInput, weight: number): ScoreIndicatorResult {
  const liquidity = f.liquidity;
  if (liquidity == null || !(liquidity > 0)) {
    return indicatorResult(
      "liquidity",
      weight,
      null,
      "missing",
      "Avalia facilidade de negociação. Sem liquidez diária, o indicador não é pontuado.",
      [],
      [],
      ["Liquidez diária não informada."],
    );
  }
  const score = Math.round(
    clamp01((Math.log10(liquidity) - 5) / (Math.log10(5_000_000) - 5)) * 100,
  );
  const positives: string[] = [];
  const negatives: string[] = [];
  if (liquidity >= 1_000_000)
    positives.push(`Liquidez diária de ${compactBRL(liquidity)} favorece entrada e saída.`);
  if (liquidity < 300_000)
    negatives.push(
      `Liquidez diária de ${compactBRL(liquidity)} é baixa e pode aumentar spread/impacto.`,
    );
  return indicatorResult(
    "liquidity",
    weight,
    score,
    "ok",
    "Liquidez média diária em escala logarítmica: R$100 mil (pior referência) a R$5 milhões (melhor referência).",
    positives,
    negatives,
    [],
    { liquidity },
  );
}

function scoreDiversification(f: ScoreInput, weight: number): ScoreIndicatorResult {
  const properties = f.properties;
  const marketValue = f.marketValue;
  const missing: string[] = [];
  if (properties == null && marketValue == null) {
    missing.push("Quantidade de imóveis e porte não informados.");
    return indicatorResult(
      "diversification",
      weight,
      null,
      "missing",
      "Avalia diversificação por número de ativos/imóveis e porte. Sem dados, não é pontuado.",
      [],
      [],
      missing,
    );
  }
  const scoreParts: Array<[number, number]> = [];
  const positives: string[] = [];
  const negatives: string[] = [];
  if (properties != null) {
    const propScore = properties <= 0 ? 0.45 : clamp01(Math.log10(properties + 1) / Math.log10(21)); // 1 imóvel ~0, 20+ ~1
    scoreParts.push([propScore, 0.7]);
    if (properties >= 10)
      positives.push(`${properties} imóveis declarados sugerem maior diversificação física.`);
    if (properties > 0 && properties <= 2)
      negatives.push(`${properties} imóvel(ns) concentra risco em poucos ativos.`);
    if (properties <= 0)
      missing.push(
        "Fundo sem imóveis físicos declarados; diversificação depende da carteira, não disponível no radar.",
      );
  } else {
    missing.push("Quantidade de imóveis não informada.");
  }
  if (marketValue != null && marketValue > 0) {
    const sizeScore = clamp01(
      (Math.log10(marketValue) - Math.log10(100_000_000)) /
        (Math.log10(2_000_000_000) - Math.log10(100_000_000)),
    );
    scoreParts.push([sizeScore, 0.3]);
    if (marketValue >= 1_000_000_000)
      positives.push(`Porte de ${compactBRL(marketValue)} pode dar mais flexibilidade de gestão.`);
    if (marketValue < 200_000_000)
      negatives.push(`Porte de ${compactBRL(marketValue)} pode limitar diversificação e liquidez.`);
  } else {
    missing.push("Valor de mercado não informado.");
  }
  const used = scoreParts.reduce((s, [, w]) => s + w, 0);
  const score =
    used > 0 ? Math.round((scoreParts.reduce((s, [v, w]) => s + v * w, 0) / used) * 100) : null;
  return indicatorResult(
    "diversification",
    weight,
    score,
    missing.length > 0 ? "partial" : "ok",
    "Usa proxies disponíveis: quantidade de imóveis e porte. Não mede concentração por inquilino, contrato ou emissor; quando ausente, não é inferido.",
    positives,
    negatives,
    missing,
    { properties: properties ?? null, marketValue: marketValue ?? null },
  );
}

function scoreAssetQuality(f: ScoreInput, weight: number): ScoreIndicatorResult {
  const properties = f.properties;
  const capRate = f.capRate;
  const explicit = f.assetQuality;
  const missing: string[] = [];
  const positives: string[] = [];
  const negatives: string[] = [];
  if (explicit != null) {
    const score = Math.round(clamp01(explicit) * 100);
    return indicatorResult(
      "assetQuality",
      weight,
      score,
      "ok",
      "Qualidade dos ativos informada por análise explícita.",
      positives,
      negatives,
      missing,
      { assetQuality: explicit },
    );
  }
  const parts: Array<[number, number]> = [];
  if (properties != null) {
    if (properties > 0) {
      parts.push([0.7, 0.4]);
      positives.push("Possui imóveis físicos declarados.");
    } else {
      parts.push([0.45, 0.4]);
      missing.push(
        "Fundo sem imóveis físicos declarados; qualidade depende da carteira de recebíveis/cotas.",
      );
    }
  } else {
    missing.push("Quantidade de imóveis não informada.");
  }
  if (capRate != null && capRate > 0) {
    const capScore = clamp01((capRate - 6) / 8); // 6%..14%
    parts.push([capScore, 0.4]);
    if (capRate >= 8 && capRate <= 12)
      positives.push(`Cap rate de ${pct(capRate)} está em faixa usual.`);
    if (capRate > 14)
      negatives.push(
        `Cap rate de ${pct(capRate)} é muito alto; pode sinalizar risco maior ou dado atípico.`,
      );
    if (capRate < 6)
      negatives.push(`Cap rate de ${pct(capRate)} é baixo; pode limitar retorno do ativo.`);
  } else {
    missing.push("Cap rate não informado.");
  }
  if (f.vacancy != null) {
    const occScore = clamp01(1 - f.vacancy / 20);
    parts.push([occScore, 0.2]);
  }
  if (parts.length === 0) {
    return indicatorResult(
      "assetQuality",
      weight,
      null,
      "missing",
      "Avalia qualidade operacional dos ativos. Sem dados suficientes, não é pontuado.",
      [],
      [],
      missing,
    );
  }
  const used = parts.reduce((s, [, w]) => s + w, 0);
  const score = Math.round((parts.reduce((s, [v, w]) => s + v * w, 0) / used) * 100);
  return indicatorResult(
    "assetQuality",
    weight,
    score,
    missing.length > 0 ? "partial" : "ok",
    "Proxy de qualidade com dados disponíveis: presença de imóveis, cap rate e vacância. Não substitui análise de contratos, inquilinos, localização e liquidez dos ativos.",
    positives,
    negatives,
    missing,
    { properties: properties ?? null, capRate: capRate ?? null, vacancy: f.vacancy ?? null },
  );
}

function scoreDebtRisk(f: ScoreInput, weight: number): ScoreIndicatorResult {
  const leverage = f.leverage;
  if (leverage == null) {
    return indicatorResult(
      "debtRisk",
      weight,
      null,
      "missing",
      "Avalia endividamento e riscos estruturais. Sem passivos/ativos ou indicador de alavancagem, não é pontuado nem inferido.",
      [],
      [],
      ["Endividamento/alavancagem não informado pela fonte atual."],
    );
  }
  const lev = Math.max(0, leverage);
  const score = Math.round(clamp01(1 - lev / 0.6) * 100); // 0% ótimo, 60%+ crítico nesta régua
  const positives: string[] = [];
  const negatives: string[] = [];
  if (lev <= 0.15) positives.push(`Alavancagem de ${pct(lev * 100)} é baixa.`);
  if (lev >= 0.35)
    negatives.push(
      `Alavancagem de ${pct(lev * 100)} aumenta risco financeiro e sensibilidade a juros.`,
    );
  return indicatorResult(
    "debtRisk",
    weight,
    score,
    "ok",
    "Usa alavancagem (passivos/ativos) quando disponível. Não inclui garantias, vencimento de dívida ou risco jurídico, que devem ser analisados separadamente.",
    positives,
    negatives,
    [],
    { leverage: lev },
  );
}

export function evaluateRadarScore(
  f: ScoreInput,
  weights?: Partial<ScoreWeightConfig>,
): RadarScoreResult {
  const w = normalizeWeights(weights);
  const indicators = [
    scoreValuation(f, w.valuation),
    scoreIncome(f, w.income),
    scoreVacancy(f, w.vacancy),
    scoreLiquidity(f, w.liquidity),
    scoreDiversification(f, w.diversification),
    scoreAssetQuality(f, w.assetQuality),
    scoreDebtRisk(f, w.debtRisk),
  ];
  const availableWeight = indicators.reduce((s, i) => s + (i.score == null ? 0 : i.weight), 0);
  const score =
    availableWeight > 0
      ? Math.round(indicators.reduce((s, i) => s + i.contribution, 0) / (availableWeight / 100))
      : 0;
  const positives = indicators.flatMap((i) => i.positives.map((t) => `${i.label}: ${t}`));
  const negatives = indicators.flatMap((i) => i.negatives.map((t) => `${i.label}: ${t}`));
  const missing = indicators.flatMap((i) =>
    i.status === "missing" || i.status === "partial"
      ? i.missing.map((t) => `${i.label}: ${t}`)
      : [],
  );
  return {
    score,
    label: scoreLabel(score),
    coverage: availableWeight / 100,
    indicators,
    positives,
    negatives,
    missing,
  };
}

/** Legacy factors used by older UI; derived from the new score model. */
export function scoreFactors(f: ScoreInput): LegacyScoreFactors {
  const r = evaluateRadarScore(f);
  const byKey = new Map(r.indicators.map((i) => [i.key, i]));
  const pctScore = (key: ScoreIndicatorKey) => (byKey.get(key)?.score ?? 0) / 100;
  const income = byKey.get("income");
  const incomeMetrics = (income?.metrics ?? {}) as Record<string, number | null>;
  const coverage =
    incomeMetrics["coverage"] != null
      ? clamp01((Number(incomeMetrics["coverage"]) - 0.6) / 0.4)
      : 0;
  return {
    dy: clamp01((Number(incomeMetrics["dy"] ?? f.dy ?? 0) - 4) / 8),
    liquidity: pctScore("liquidity"),
    pvp: pctScore("valuation"),
    coverage,
    vacancy: pctScore("vacancy"),
  };
}

/** TrackFii score 0–100 (integer). */
export function fiiScore(f: ScoreInput, weights?: Partial<ScoreWeightConfig>): number {
  return evaluateRadarScore(f, weights).score;
}

export type ScoreLabel = "Excelente" | "Muito bom" | "Bom" | "Regular" | "Atenção";

export function scoreLabel(score: number): ScoreLabel {
  if (score >= 90) return "Excelente";
  if (score >= 80) return "Muito bom";
  if (score >= 70) return "Bom";
  if (score >= 60) return "Regular";
  return "Atenção";
}

/**
 * Radar only ranks funds with real distributions, a price and at least R$100k/day traded.
 * Outliers are left out: DY above 20% (usually one-off payouts) and P/VP outside 0.50–2.00 (distressed or atypical funds).
 * Missing non-core indicators do not exclude a fund, but reduce score coverage.
 */
export function isRadarEligible(f: ScoreInput & { price: number | null }): boolean {
  const dy = f.dy ?? 0;
  const pvp = f.pvp ?? 0;
  return (
    (f.price ?? 0) > 0 &&
    dy > 0 &&
    dy <= 20 &&
    pvp >= 0.5 &&
    pvp <= 2 &&
    (f.liquidity ?? 0) >= 100_000
  );
}

// ---------- Indicator alerts ----------

export type AlertKind = "price" | "dy" | "pvp" | "change" | "dividend" | "fact";

/** Alerts that fire on a published event (new dividend, new material fact) instead of a market threshold. */
export const isEventAlertKind = (k: string): k is "dividend" | "fact" =>
  k === "dividend" || k === "fact";

export interface AlertMetrics {
  price?: number | null;
  dy?: number | null;
  pvp?: number | null;
  changePercent?: number | null;
}

/** price: above/below target · dy: DY ≥ target% · pvp: P/VP ≤ target · change: |daily change| ≥ target%. */
export function isIndicatorAlertTriggered(
  kind: AlertKind,
  direction: "above" | "below",
  target: number,
  m: AlertMetrics,
): boolean {
  const ok = (v: number | null | undefined): v is number => v != null && Number.isFinite(v);
  switch (kind) {
    case "price":
      return isAlertTriggered(direction, target, m.price);
    case "dy":
      return ok(m.dy) && m.dy >= target;
    case "pvp":
      return ok(m.pvp) && m.pvp > 0 && m.pvp <= target;
    case "change":
      return ok(m.changePercent) && Math.abs(m.changePercent) >= target;
    default:
      return false;
  }
}

export interface TickerEvent {
  key: string; // stable id of the event (fact document id, or data com + value for dividends)
  date: string; // YYYY-MM-DD… of the event (data com for dividends, delivery date for facts)
}

/**
 * Event alert fires when the fund's latest event is dated on/after the day the alert was created (São Paulo time)
 * and the user hasn't marked that same event as seen.
 */
export function isEventAlertTriggered(
  event: TickerEvent | null | undefined,
  createdAtIso: string,
  seenEvent: string | null | undefined,
): boolean {
  if (!event?.date) return false;
  if (seenEvent && seenEvent === event.key) return false;
  const createdDay = new Date(new Date(createdAtIso).getTime() - 3 * 60 * 60 * 1000)
    .toISOString()
    .slice(0, 10);
  return event.date.slice(0, 10) >= createdDay;
}

// ---------- IRPF ----------

/** Aliquota fixa de IR sobre ganho de capital em FIIs (20%). */
export const IRPF_FII_TAX_RATE = 0.2;

export interface IrpfSellEvent {
  ticker: string;
  trade_date: string; // YYYY-MM-DD
  quantity: number;
  salePrice: number; // preco de venda por cota
  avgPrice: number; // preco medio na data da venda
  fees: number; // corretagem e emolumentos da venda
  grossProceeds: number; // quantity * salePrice
  costBasis: number; // quantity * avgPrice
  gain: number; // grossProceeds - costBasis - fees (pode ser negativo)
  taxDue: number; // max(0, gain * 0.20), compensando prejuizo acumulado
  yearMonth: string; // YYYY-MM
}

export interface IrpfYearSummary {
  year: number;
  dividends: number; // total isento (cod 26 Rendimentos Isentos)
  grossGain: number; // soma dos lucros brutos em vendas
  grossLoss: number; // soma dos prejuizos em vendas
  netGain: number; // grossGain - grossLoss (liquido compensavel)
  taxDue: number; // imposto total a pagar no ano
  carryoverLoss: number; // prejuizo restante a compensar nos anos seguintes
  sells: IrpfSellEvent[];
  dividendsByTicker: Record<string, number>;
}

/**
 * Calcula eventos de venda para fins de IRPF.
 * Regras: aliquota 20% sobre lucro liquido (preco venda - preco medio - taxas).
 * Prejuizo e compensado no mesmo mes e transportado para meses seguintes no mesmo ano;
 * saldo negativo de um ano e transportado para o ano seguinte.
 * Dividendos de FII sao isentos (Lei 11.033/2004) mas devem ser declarados (cod 26).
 */
export function computeIrpf(
  txs: TxInput[],
  divs: DividendInput[],
  referenceYear?: number,
): IrpfYearSummary[] {
  const sorted = [...txs].sort((a, b) => a.trade_date.localeCompare(b.trade_date));

  // Rastreia posicoes e preco medio por ticker ao longo do tempo
  const posMap = new Map<string, { quantity: number; invested: number }>();
  const sellEvents: IrpfSellEvent[] = [];

  for (const tx of sorted) {
    const t = normalizeTicker(tx.ticker);
    const pos = posMap.get(t) ?? { quantity: 0, invested: 0 };
    const qty = Number(tx.quantity);
    const price = Number(tx.price);
    const fees = Number(tx.fees) || 0;

    if (tx.kind === "buy") {
      pos.invested += qty * price + fees;
      pos.quantity += qty;
    } else {
      const sellQty = Math.min(qty, pos.quantity);
      const avg = pos.quantity > 0 ? pos.invested / pos.quantity : 0;
      const grossProceeds = round2(sellQty * price);
      const costBasis = round2(sellQty * avg);
      const gain = round2(grossProceeds - costBasis - fees);
      pos.invested -= sellQty * avg;
      pos.quantity -= sellQty;
      if (pos.quantity <= 1e-9) {
        pos.quantity = 0;
        pos.invested = 0;
      }
      sellEvents.push({
        ticker: t,
        trade_date: tx.trade_date,
        quantity: sellQty,
        salePrice: price,
        avgPrice: round2(avg),
        fees,
        grossProceeds,
        costBasis,
        gain,
        taxDue: 0, // calculado por ano abaixo
        yearMonth: tx.trade_date.slice(0, 7),
      });
    }
    posMap.set(t, pos);
  }

  // Agrupa por ano e aplica compensacao de prejuizo
  const years = Array.from(
    new Set([
      ...sellEvents.map((e) => Number(e.trade_date.slice(0, 4))),
      ...divs.map((d) => Number(d.pay_date.slice(0, 4))),
    ]),
  ).sort();

  const filtered = referenceYear ? years.filter((y) => y === referenceYear) : years;

  let carryoverLoss = 0;
  const summaries: IrpfYearSummary[] = [];

  for (const year of years) {
    const yearSells = sellEvents.filter((e) => Number(e.trade_date.slice(0, 4)) === year);
    const yearDivs = divs.filter((d) => Number(d.pay_date.slice(0, 4)) === year);

    // Compensacao de prejuizo mes a mes dentro do ano
    let accumulated = carryoverLoss; // comeca negativo quando ha prejuizo anterior
    for (const ev of yearSells) {
      const withCompensation = round2(ev.gain + accumulated);
      if (withCompensation > 0) {
        ev.taxDue = round2(withCompensation * IRPF_FII_TAX_RATE);
        accumulated = 0;
      } else {
        ev.taxDue = 0;
        accumulated = withCompensation; // resta ainda negativo
      }
    }

    const grossGain = round2(yearSells.filter((e) => e.gain > 0).reduce((s, e) => s + e.gain, 0));
    const grossLoss = round2(
      Math.abs(yearSells.filter((e) => e.gain < 0).reduce((s, e) => s + e.gain, 0)),
    );
    const netGain = round2(grossGain - grossLoss + (carryoverLoss < 0 ? carryoverLoss : 0));
    const taxDue = round2(yearSells.reduce((s, e) => s + e.taxDue, 0));
    const newCarryover = accumulated < 0 ? accumulated : 0;
    carryoverLoss = newCarryover;

    const dividendsByTicker: Record<string, number> = {};
    let dividends = 0;
    for (const d of yearDivs) {
      const t = normalizeTicker(d.ticker);
      dividendsByTicker[t] = round2((dividendsByTicker[t] ?? 0) + Number(d.amount));
      dividends = round2(dividends + Number(d.amount));
    }

    if (filtered.includes(year)) {
      summaries.push({
        year,
        dividends,
        grossGain,
        grossLoss,
        netGain: Math.max(0, netGain),
        taxDue,
        carryoverLoss: Math.abs(newCarryover),
        sells: yearSells,
        dividendsByTicker,
      });
    }
  }

  return summaries;
}

/** Gera CSV de IRPF: aba de proventos isentos e aba de ganhos de capital. */
export function buildIrpfCsv(summary: IrpfYearSummary): string {
  const lines: string[] = [];

  lines.push(`${CSV_BOM}TrackFii — Relatório IRPF ${summary.year}`);
  lines.push("");

  // Secao 1: Rendimentos Isentos (cod 26)
  lines.push("=== RENDIMENTOS ISENTOS E NÃO TRIBUTÁVEIS (Código 26) ===");
  lines.push("Ticker;Proventos Recebidos (R$)");
  for (const [ticker, amt] of Object.entries(summary.dividendsByTicker).sort()) {
    lines.push(`${csvEscapeText(ticker)};${csvDecimal(amt, 2)}`);
  }
  lines.push(`TOTAL;${csvDecimal(summary.dividends, 2)}`);
  lines.push("");

  // Secao 2: Ganho de capital em vendas
  lines.push("=== RENDA VARIÁVEL — OPERAÇÕES EM BOLSA (FIIs) ===");
  lines.push(
    "Data;Ticker;Qtd Vendida;Preço Médio (R$);Preço Venda (R$);Taxas (R$);Custo (R$);Receita Bruta (R$);Ganho/Perda (R$);IR Devido (20%) (R$)",
  );
  for (const ev of summary.sells) {
    lines.push(
      [
        formatB3Date(ev.trade_date),
        csvEscapeText(ev.ticker),
        csvDecimal(ev.quantity),
        csvDecimal(ev.avgPrice, 2),
        csvDecimal(ev.salePrice, 2),
        csvDecimal(ev.fees, 2),
        csvDecimal(ev.costBasis, 2),
        csvDecimal(ev.grossProceeds, 2),
        csvDecimal(ev.gain, 2),
        csvDecimal(ev.taxDue, 2),
      ].join(";"),
    );
  }
  lines.push("");
  lines.push(`Lucro bruto total;${csvDecimal(summary.grossGain, 2)}`);
  lines.push(`Prejuízo bruto total;${csvDecimal(summary.grossLoss, 2)}`);
  lines.push(`Ganho líquido (após compensação);${csvDecimal(summary.netGain, 2)}`);
  lines.push(`IR total devido no ano (20%);${csvDecimal(summary.taxDue, 2)}`);
  lines.push(
    `Saldo de prejuízo a compensar (anos futuros);${csvDecimal(summary.carryoverLoss, 2)}`,
  );

  return lines.join("\r\n");
}

// ---------- B3 CSV export ----------

const CSV_BOM = "\uFEFF";

function csvEscapeText(raw: string): string {
  const safe = /^[=+\-@\t\r]/.test(raw) ? `'${raw}` : raw;
  return /[;"\n\r]/.test(safe) ? `"${safe.replace(/"/g, '""')}"` : safe;
}

function csvDecimal(value: number, fixedDecimals?: number): string {
  if (!Number.isFinite(value))
    return fixedDecimals != null ? (0).toFixed(fixedDecimals).replace(".", ",") : "0";
  const formatted = fixedDecimals != null ? value.toFixed(fixedDecimals) : String(value);
  return formatted.replace(".", ",");
}

function formatB3Date(iso: string): string {
  const match = /^(\d{4})-(\d{2})-(\d{2})/.exec(iso.trim());
  const y = match?.[1];
  const m = match?.[2];
  const d = match?.[3];
  if (!y || !m || !d) return csvEscapeText(iso);
  return `${d}/${m}/${y}`;
}

export interface PositionCsvInput {
  ticker: string;
  quantity: number;
  avgPrice: number;
  invested: number;
  segment?: string | undefined;
  price?: number | undefined;
  marketValue?: number | undefined;
  gain?: number | undefined;
  dividends12m?: number | undefined;
}

/** Exports held FII positions (quantity > 0) with average price as a semicolon-delimited UTF-8 CSV (pt-BR / Excel friendly). */
export function buildPositionsCsv(positions: PositionCsvInput[]): string {
  const header = [
    "Código de Negociação",
    "Segmento",
    "Quantidade",
    "Preço Médio",
    "Valor Investido",
    "Cotação Atual",
    "Valor Atualizado",
    "Resultado",
    "Proventos 12m",
  ].join(";");

  const rows = positions
    .filter((p) => Number(p.quantity) > 0)
    .map((p) =>
      [
        csvEscapeText(normalizeTicker(p.ticker)),
        csvEscapeText(p.segment ?? "Outros"),
        csvDecimal(Number(p.quantity)),
        csvDecimal(Number(p.avgPrice), 2),
        csvDecimal(Number(p.invested), 2),
        p.price != null ? csvDecimal(Number(p.price), 2) : "",
        p.marketValue != null ? csvDecimal(Number(p.marketValue), 2) : "",
        p.gain != null ? csvDecimal(Number(p.gain), 2) : "",
        p.dividends12m != null ? csvDecimal(Number(p.dividends12m), 2) : "",
      ].join(";"),
    );

  return `${CSV_BOM}${[header, ...rows].join("\r\n")}`;
}

/** Exports buy/sell transactions in B3 Área do Investidor negotiation CSV layout, newest first. */
export function buildB3TradesCsv(txs: TxInput[]): string {
  const header = [
    "Data do Negócio",
    "Tipo de Movimentação",
    "Mercado",
    "Código de Negociação",
    "Quantidade",
    "Preço",
    "Taxas",
    "Valor",
  ].join(";");

  const sorted = [...txs].sort((a, b) => b.trade_date.localeCompare(a.trade_date));
  const rows = sorted.map((tx) => {
    const qty = Number(tx.quantity);
    const price = Number(tx.price);
    const fees = Number(tx.fees) || 0;
    return [
      formatB3Date(tx.trade_date),
      tx.kind === "buy" ? "Compra" : "Venda",
      "Mercado à Vista",
      csvEscapeText(normalizeTicker(tx.ticker)),
      csvDecimal(qty),
      csvDecimal(price, 2),
      csvDecimal(fees, 2),
      csvDecimal(qty * price, 2),
    ].join(";");
  });

  return `${CSV_BOM}${[header, ...rows].join("\r\n")}`;
}

export interface PaidDividendSyncItem {
  ticker: string;
  pay_date: string; // YYYY-MM-DD
  comDate: string | null;
  valuePerShare: number;
  quantity: number;
  amount: number;
}

/**
 * Paid public dividends (payDate <= today) that the user was entitled to on the data com and
 * hasn't registered yet. Matching by ticker + pay_date keeps syncs idempotent and leaves
 * existing manual entries untouched.
 */
export function paidDividendsToSync(
  fundDivs: UpcomingDividendInput[],
  txs: TxInput[],
  existing: DividendInput[],
  today: string, // YYYY-MM-DD
  months = 12,
): PaidDividendSyncItem[] {
  const seen = new Set(
    existing.map((d) => `${normalizeTicker(d.ticker)}|${d.pay_date.slice(0, 10)}`),
  );
  const cutoffDate = new Date(isoDate(today));
  cutoffDate.setUTCMonth(cutoffDate.getUTCMonth() - months);
  const cutoff = cutoffDate.toISOString().slice(0, 10);

  const out: PaidDividendSyncItem[] = [];
  for (const d of fundDivs) {
    const payDate = d.payDate?.slice(0, 10);
    if (!payDate || payDate > today || payDate < cutoff || !(Number(d.value) > 0)) continue;
    const ticker = normalizeTicker(d.ticker);
    const key = `${ticker}|${payDate}`;
    if (seen.has(key)) continue;
    const quantity = quantityHeldAt(txs, ticker, d.comDate);
    if (quantity <= 0) continue;
    const amount = round2(quantity * Number(d.value));
    if (!(amount > 0)) continue;
    seen.add(key);
    out.push({
      ticker,
      pay_date: payDate,
      comDate: d.comDate,
      valuePerShare: Number(d.value),
      quantity,
      amount,
    });
  }
  return out.sort((a, b) => b.pay_date.localeCompare(a.pay_date));
}
