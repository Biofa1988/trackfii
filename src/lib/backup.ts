// Versioned JSON backup of the user's own data. Pure build/parse helpers with strict validation,
// covered by src/lib/backup.test.ts. The file is generated in the browser and never uploaded.
//
// The database remains the source of truth; this is the user-initiated backup/restore path that
// complements the platform backups (Lovable/Supabase), which are managed outside this repo.

import { isValidTicker, normalizeTicker } from "./fii";
import { isValidDateISO } from "./validation";

export const BACKUP_APP = "TrackFii";
export const BACKUP_VERSION = 1;

export const MAX_BACKUP_ASSETS = 20_000;
export const MAX_BACKUP_TRANSACTIONS = 200_000;
export const MAX_BACKUP_DIVIDENDS = 200_000;
export const MAX_BACKUP_ALERTS = 20_000;

export const ALERT_KINDS = ["price", "dy", "pvp", "change", "dividend", "fact"] as const;
export type AlertKind = (typeof ALERT_KINDS)[number];

export interface BackupAsset {
  ticker: string;
  segment: string;
  manual_price: number | null;
  created_at: string | null;
}

export interface BackupTransaction {
  ticker: string;
  kind: "buy" | "sell";
  quantity: number;
  price: number;
  fees: number;
  trade_date: string;
  created_at: string | null;
}

export interface BackupDividend {
  ticker: string;
  amount: number;
  pay_date: string;
  created_at: string | null;
}

export interface BackupSettings {
  monthly_income_goal: number;
}

export interface BackupAlert {
  ticker: string;
  target_price: number;
  direction: "above" | "below";
  active: boolean;
  kind: AlertKind;
  seen_event: string | null;
  seen_at: string | null;
  created_at: string | null;
}

export interface BackupPayload {
  app: typeof BACKUP_APP;
  version: typeof BACKUP_VERSION;
  exportedAt: string;
  assets: BackupAsset[];
  transactions: BackupTransaction[];
  dividends: BackupDividend[];
  settings: BackupSettings | null;
  alerts: BackupAlert[];
}

export interface BackupCounts {
  assets: number;
  transactions: number;
  dividends: number;
  alerts: number;
  hasSettings: boolean;
}

export interface ParsedBackup {
  data: BackupPayload;
  counts: BackupCounts;
}

export type ParseBackupResult = { ok: true; backup: ParsedBackup } | { ok: false; error: string };

export interface BackupSource {
  assets: {
    ticker: string;
    segment: string | null;
    manual_price: number | null;
    created_at?: string | null | undefined;
  }[];
  transactions: {
    ticker: string;
    kind: string;
    quantity: number | string;
    price: number | string;
    fees: number | string;
    trade_date: string;
    created_at?: string | null | undefined;
  }[];
  dividends: {
    ticker: string;
    amount: number | string;
    pay_date: string;
    created_at?: string | null | undefined;
  }[];
  settings: { monthly_income_goal: number | string } | null;
  alerts: {
    ticker: string;
    target_price: number | string;
    direction: string;
    active: boolean;
    kind: string;
    seen_event?: string | null | undefined;
    seen_at?: string | null | undefined;
    created_at?: string | null | undefined;
  }[];
  exportedAt?: string;
}

const toNumber = (value: number | string | null | undefined): number => Number(value);

function nullableString(value: string | null | undefined): string | null {
  return typeof value === "string" && value !== "" ? value : null;
}

/** Builds the backup payload from rows already fetched under RLS. Deterministic order for diffs. */
export function buildBackup(source: BackupSource): BackupPayload {
  return {
    app: BACKUP_APP,
    version: BACKUP_VERSION,
    exportedAt: source.exportedAt ?? new Date().toISOString(),
    assets: source.assets
      .map((row) => ({
        ticker: normalizeTicker(row.ticker),
        segment: row.segment?.trim() || "Outros",
        manual_price: row.manual_price == null ? null : toNumber(row.manual_price),
        created_at: nullableString(row.created_at),
      }))
      .sort((a, b) => a.ticker.localeCompare(b.ticker)),
    transactions: source.transactions
      .map((row) => ({
        ticker: normalizeTicker(row.ticker),
        kind: row.kind === "sell" ? ("sell" as const) : ("buy" as const),
        quantity: toNumber(row.quantity),
        price: toNumber(row.price),
        fees: toNumber(row.fees),
        trade_date: String(row.trade_date).slice(0, 10),
        created_at: nullableString(row.created_at),
      }))
      .sort((a, b) => a.trade_date.localeCompare(b.trade_date) || a.ticker.localeCompare(b.ticker)),
    dividends: source.dividends
      .map((row) => ({
        ticker: normalizeTicker(row.ticker),
        amount: toNumber(row.amount),
        pay_date: String(row.pay_date).slice(0, 10),
        created_at: nullableString(row.created_at),
      }))
      .sort((a, b) => a.pay_date.localeCompare(b.pay_date) || a.ticker.localeCompare(b.ticker)),
    settings:
      source.settings == null
        ? null
        : { monthly_income_goal: toNumber(source.settings.monthly_income_goal) },
    alerts: source.alerts
      .map((row) => ({
        ticker: normalizeTicker(row.ticker),
        target_price: toNumber(row.target_price),
        direction: row.direction === "above" ? ("above" as const) : ("below" as const),
        active: Boolean(row.active),
        kind: (ALERT_KINDS as readonly string[]).includes(row.kind)
          ? (row.kind as AlertKind)
          : "price",
        seen_event: nullableString(row.seen_event),
        seen_at: nullableString(row.seen_at),
        created_at: nullableString(row.created_at),
      }))
      .sort((a, b) => a.ticker.localeCompare(b.ticker) || a.kind.localeCompare(b.kind)),
  };
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}

type BackupRoot = {
  app?: unknown;
  version?: unknown;
  exportedAt?: unknown;
  assets?: unknown;
  transactions?: unknown;
  dividends?: unknown;
  alerts?: unknown;
  settings?: unknown;
};

type BackupRow = {
  ticker?: unknown;
  segment?: unknown;
  manual_price?: unknown;
  created_at?: unknown;
  kind?: unknown;
  quantity?: unknown;
  price?: unknown;
  fees?: unknown;
  trade_date?: unknown;
  amount?: unknown;
  pay_date?: unknown;
  target_price?: unknown;
  direction?: unknown;
  active?: unknown;
  seen_event?: unknown;
  seen_at?: unknown;
};

function isFiniteNumber(value: unknown): value is number {
  return typeof value === "number" && Number.isFinite(value);
}

function readArray(value: unknown, label: string, max: number): unknown[] | string {
  if (!Array.isArray(value)) return `${label} ausente ou inválido.`;
  if (value.length > max) return `${label} tem ${value.length} itens; o limite é ${max}.`;
  return value;
}

type ReadResult<T> = { ok: true; value: T } | { ok: false; error: string };

function readTicker(value: unknown, path: string): ReadResult<string> {
  const ticker = normalizeTicker(String(value ?? ""));
  if (!isValidTicker(ticker)) return { ok: false, error: `${path}: ticker inválido.` };
  return { ok: true, value: ticker };
}

function readDate(value: unknown, path: string): ReadResult<string> {
  const date = String(value ?? "").slice(0, 10);
  if (!isValidDateISO(date)) return { ok: false, error: `${path}: data inválida.` };
  return { ok: true, value: date };
}

/**
 * Parses and validates a backup file. It rejects the whole file on the first structural problem
 * instead of restoring partial data, so the user knows the file is intact.
 */
export function parseBackup(value: unknown): ParseBackupResult {
  if (!isRecord(value)) return { ok: false, error: "O arquivo não contém um backup válido." };
  const root = value as BackupRoot;
  if (root.app !== BACKUP_APP)
    return { ok: false, error: "Este arquivo não é um backup do TrackFii." };
  if (root.version !== BACKUP_VERSION) {
    return { ok: false, error: `Versão de backup não suportada (${String(root.version ?? "?")}).` };
  }
  if (typeof root.exportedAt !== "string" || !Number.isFinite(Date.parse(root.exportedAt))) {
    return { ok: false, error: "Data de exportação inválida." };
  }

  const assetRows = readArray(root.assets, "Lista de ativos", MAX_BACKUP_ASSETS);
  if (typeof assetRows === "string") return { ok: false, error: assetRows };
  const txRows = readArray(root.transactions, "Lista de transações", MAX_BACKUP_TRANSACTIONS);
  if (typeof txRows === "string") return { ok: false, error: txRows };
  const divRows = readArray(root.dividends, "Lista de proventos", MAX_BACKUP_DIVIDENDS);
  if (typeof divRows === "string") return { ok: false, error: divRows };
  const alertRows = readArray(root.alerts, "Lista de alertas", MAX_BACKUP_ALERTS);
  if (typeof alertRows === "string") return { ok: false, error: alertRows };

  const assets: BackupAsset[] = [];
  for (const [index, raw] of assetRows.entries()) {
    const path = `Ativo ${index + 1}`;
    if (!isRecord(raw)) return { ok: false, error: `${path}: registro inválido.` };
    const row = raw as BackupRow;
    const tickerResult = readTicker(row.ticker, path);
    if (!tickerResult.ok) return { ok: false, error: tickerResult.error };
    const manualPrice = row.manual_price;
    if (manualPrice != null && (!isFiniteNumber(manualPrice) || manualPrice < 0)) {
      return { ok: false, error: `${path}: preço manual inválido.` };
    }
    assets.push({
      ticker: tickerResult.value,
      segment:
        typeof row.segment === "string" && row.segment.trim() ? row.segment.trim() : "Outros",
      manual_price: manualPrice == null ? null : manualPrice,
      created_at: nullableString(row.created_at as string | null | undefined),
    });
  }

  const transactions: BackupTransaction[] = [];
  for (const [index, raw] of txRows.entries()) {
    const path = `Transação ${index + 1}`;
    if (!isRecord(raw)) return { ok: false, error: `${path}: registro inválido.` };
    const row = raw as BackupRow;
    const tickerResult = readTicker(row.ticker, path);
    if (!tickerResult.ok) return { ok: false, error: tickerResult.error };
    if (row.kind !== "buy" && row.kind !== "sell")
      return { ok: false, error: `${path}: tipo inválido.` };
    if (!isFiniteNumber(row.quantity) || row.quantity <= 0) {
      return { ok: false, error: `${path}: quantidade inválida.` };
    }
    if (!isFiniteNumber(row.price) || row.price < 0)
      return { ok: false, error: `${path}: preço inválido.` };
    if (!isFiniteNumber(row.fees) || row.fees < 0)
      return { ok: false, error: `${path}: taxas inválidas.` };
    const tradeDate = readDate(row.trade_date, path);
    if (!tradeDate.ok) return { ok: false, error: tradeDate.error };
    transactions.push({
      ticker: tickerResult.value,
      kind: row.kind,
      quantity: row.quantity,
      price: row.price,
      fees: row.fees,
      trade_date: tradeDate.value,
      created_at: nullableString(row.created_at as string | null | undefined),
    });
  }

  const dividends: BackupDividend[] = [];
  for (const [index, raw] of divRows.entries()) {
    const path = `Provento ${index + 1}`;
    if (!isRecord(raw)) return { ok: false, error: `${path}: registro inválido.` };
    const row = raw as BackupRow;
    const tickerResult = readTicker(row.ticker, path);
    if (!tickerResult.ok) return { ok: false, error: tickerResult.error };
    if (!isFiniteNumber(row.amount) || row.amount <= 0) {
      return { ok: false, error: `${path}: valor inválido.` };
    }
    const payDate = readDate(row.pay_date, path);
    if (!payDate.ok) return { ok: false, error: payDate.error };
    dividends.push({
      ticker: tickerResult.value,
      amount: row.amount,
      pay_date: payDate.value,
      created_at: nullableString(row.created_at as string | null | undefined),
    });
  }

  const alerts: BackupAlert[] = [];
  for (const [index, raw] of alertRows.entries()) {
    const path = `Alerta ${index + 1}`;
    if (!isRecord(raw)) return { ok: false, error: `${path}: registro inválido.` };
    const row = raw as BackupRow;
    const tickerResult = readTicker(row.ticker, path);
    if (!tickerResult.ok) return { ok: false, error: tickerResult.error };
    if (!isFiniteNumber(row.target_price) || row.target_price < 0) {
      return { ok: false, error: `${path}: preço-alvo inválido.` };
    }
    if (row.direction !== "above" && row.direction !== "below") {
      return { ok: false, error: `${path}: direção inválida.` };
    }
    if (typeof row.active !== "boolean") return { ok: false, error: `${path}: estado inválido.` };
    if (typeof row.kind !== "string" || !(ALERT_KINDS as readonly string[]).includes(row.kind)) {
      return { ok: false, error: `${path}: tipo de alerta inválido.` };
    }
    alerts.push({
      ticker: tickerResult.value,
      target_price: row.target_price,
      direction: row.direction,
      active: row.active,
      kind: row.kind as AlertKind,
      seen_event: nullableString(row.seen_event as string | null | undefined),
      seen_at: nullableString(row.seen_at as string | null | undefined),
      created_at: nullableString(row.created_at as string | null | undefined),
    });
  }

  let settings: BackupSettings | null = null;
  if (root.settings != null) {
    if (!isRecord(root.settings)) return { ok: false, error: "Meta de renda inválida no backup." };
    const settingsRow = root.settings as { monthly_income_goal?: unknown };
    if (!isFiniteNumber(settingsRow.monthly_income_goal) || settingsRow.monthly_income_goal < 0) {
      return { ok: false, error: "Meta de renda inválida no backup." };
    }
    settings = { monthly_income_goal: settingsRow.monthly_income_goal };
  }

  const data: BackupPayload = {
    app: BACKUP_APP,
    version: BACKUP_VERSION,
    exportedAt: root.exportedAt,
    assets,
    transactions,
    dividends,
    settings,
    alerts,
  };
  return {
    ok: true,
    backup: {
      data,
      counts: {
        assets: assets.length,
        transactions: transactions.length,
        dividends: dividends.length,
        alerts: alerts.length,
        hasSettings: settings != null,
      },
    },
  };
}

export function transactionKey(row: BackupTransaction): string {
  return [
    row.ticker,
    row.kind,
    row.quantity,
    row.price,
    row.fees,
    row.trade_date,
    row.created_at ?? "",
  ].join("|");
}

export function dividendKey(row: BackupDividend): string {
  return [row.ticker, row.amount, row.pay_date, row.created_at ?? ""].join("|");
}

export function alertKey(row: BackupAlert): string {
  return [
    row.ticker,
    row.kind,
    row.direction,
    row.target_price,
    row.active ? "1" : "0",
    row.seen_event ?? "",
    row.seen_at ?? "",
    row.created_at ?? "",
  ].join("|");
}

/** Rows from the backup that are not in the current data (used by the "merge" restore mode). */
export function uniqueIncoming<T>(incoming: T[], existing: T[], key: (row: T) => string): T[] {
  const seen = new Set(existing.map(key));
  const out: T[] = [];
  for (const row of incoming) {
    const rowKey = key(row);
    if (seen.has(rowKey)) continue;
    seen.add(rowKey);
    out.push(row);
  }
  return out;
}
