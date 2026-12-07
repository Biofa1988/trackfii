// Pure validation for user-entered operations. The database still enforces its constraints; these
// rules give a clear message before the write and block the silent oversell that used to happen when
// computePositions clamped a sell to the available quantity.
// Covered by src/lib/validation.test.ts.

import { isValidTicker, normalizeTicker, quantityHeldAt, type TxInput, type TxKind } from "./fii";
import { formatDate, todayISO } from "./format";

export interface ValidationResult {
  ok: boolean;
  errors: string[];
}

const ISO_DATE = /^(\d{4})-(\d{2})-(\d{2})$/;

/** True for a real calendar date in YYYY-MM-DD (rejects 2026-02-31 and similar). */
export function isValidDateISO(value: string): boolean {
  const match = ISO_DATE.exec(String(value ?? "").trim());
  if (!match) return false;
  const year = Number(match[1]);
  const month = Number(match[2]);
  const day = Number(match[3]);
  const date = new Date(Date.UTC(year, month - 1, day));
  return (
    date.getUTCFullYear() === year && date.getUTCMonth() === month - 1 && date.getUTCDate() === day
  );
}

const quantityFormat = new Intl.NumberFormat("pt-BR", { maximumFractionDigits: 4 });

export interface TradeValidationInput {
  ticker: string;
  kind: TxKind;
  quantity: number;
  price: number;
  fees: number;
  trade_date: string;
}

export interface TradeValidationContext {
  today?: string;
  /** Existing transactions, used to check whether a sell is backed by a position. */
  history?: TxInput[];
}

/** Validates a buy/sell before writing it. Returns every problem, not just the first. */
export function validateTrade(
  input: TradeValidationInput,
  context: TradeValidationContext = {},
): ValidationResult {
  const errors: string[] = [];
  const ticker = normalizeTicker(input.ticker);
  if (!isValidTicker(ticker)) errors.push("Ticker inválido (ex.: MXRF11).");
  if (!Number.isFinite(input.quantity) || input.quantity <= 0) {
    errors.push("Quantidade deve ser maior que zero.");
  }
  if (!Number.isFinite(input.price) || input.price < 0) {
    errors.push("Preço inválido.");
  }
  if (!Number.isFinite(input.fees) || input.fees < 0) {
    errors.push("Taxas não podem ser negativas.");
  }

  const today = context.today ?? todayISO();
  if (!isValidDateISO(input.trade_date)) {
    errors.push("Data da operação inválida.");
  } else if (input.trade_date > today) {
    errors.push("A data da operação não pode ser futura.");
  }

  // Only check availability when the caller has the history. A B3 history import may start after a
  // position was opened, so this rule is intentionally not applied to imported rows.
  if (
    input.kind === "sell" &&
    context.history &&
    errors.length === 0 &&
    Number.isFinite(input.quantity) &&
    input.quantity > 0
  ) {
    const available = quantityHeldAt(context.history, ticker, input.trade_date);
    if (input.quantity > available + 1e-9) {
      errors.push(
        available > 0
          ? `Você tinha ${quantityFormat.format(available)} cota(s) de ${ticker} em ${formatDate(input.trade_date)}; não é possível vender ${quantityFormat.format(input.quantity)}.`
          : `Você não tinha cotas de ${ticker} em ${formatDate(input.trade_date)}.`,
      );
    }
  }

  return { ok: errors.length === 0, errors };
}

export interface DividendValidationInput {
  ticker: string;
  amount: number;
  pay_date: string;
}

/** Validates a registered dividend. Future pay dates are allowed because announced dividends exist. */
export function validateDividend(input: DividendValidationInput): ValidationResult {
  const errors: string[] = [];
  const ticker = normalizeTicker(input.ticker);
  if (!isValidTicker(ticker)) errors.push("Ticker inválido (ex.: MXRF11).");
  if (!Number.isFinite(input.amount) || input.amount <= 0) {
    errors.push("O valor do provento deve ser maior que zero.");
  }
  if (!isValidDateISO(input.pay_date)) {
    errors.push("Data de pagamento inválida.");
  }
  return { ok: errors.length === 0, errors };
}
