import { describe, expect, it } from "vitest";
import {
  BACKUP_APP,
  BACKUP_VERSION,
  alertKey,
  buildBackup,
  parseBackup,
  uniqueIncoming,
  type BackupSource,
  type BackupTransaction,
} from "./backup";

const source = (over: Partial<BackupSource> = {}): BackupSource => ({
  assets: [
    { ticker: "mxrf11", segment: "Papel", manual_price: null, created_at: "2026-01-01T10:00:00Z" },
    { ticker: "HGLG11", segment: null, manual_price: 150, created_at: null },
  ],
  transactions: [
    {
      ticker: "hglg11",
      kind: "buy",
      quantity: "10",
      price: "150.5",
      fees: 0,
      trade_date: "2026-01-10",
      created_at: "2026-01-10T10:00:00Z",
    },
  ],
  dividends: [{ ticker: "hglg11", amount: "12.4", pay_date: "2026-02-05", created_at: null }],
  settings: { monthly_income_goal: "500" },
  alerts: [
    {
      ticker: "hglg11",
      target_price: "140",
      direction: "below",
      active: true,
      kind: "price",
      seen_event: null,
      seen_at: null,
      created_at: "2026-01-01T10:00:00Z",
    },
  ],
  exportedAt: "2026-12-03T12:00:00.000Z",
  ...over,
});

describe("buildBackup", () => {
  it("normalizes tickers, sorts rows and records the format version", () => {
    const backup = buildBackup(source());
    expect(backup.app).toBe(BACKUP_APP);
    expect(backup.version).toBe(BACKUP_VERSION);
    expect(backup.exportedAt).toBe("2026-12-03T12:00:00.000Z");
    expect(backup.assets.map((a) => a.ticker)).toEqual(["HGLG11", "MXRF11"]);
    expect(backup.transactions[0]).toMatchObject({ ticker: "HGLG11", quantity: 10, price: 150.5 });
    expect(backup.dividends[0]).toMatchObject({ ticker: "HGLG11", amount: 12.4 });
    expect(backup.settings).toEqual({ monthly_income_goal: 500 });
    expect(backup.alerts[0]).toMatchObject({ ticker: "HGLG11", target_price: 140, kind: "price" });
  });

  it("keeps missing settings null and defaults a blank segment", () => {
    const backup = buildBackup(
      source({ settings: null, assets: [{ ticker: "ABC11", segment: null, manual_price: null }] }),
    );
    expect(backup.settings).toBeNull();
    expect(backup.assets[0]?.segment).toBe("Outros");
  });

  it("coerces an unknown alert kind to price instead of dropping the alert", () => {
    const backup = buildBackup(
      source({
        alerts: [
          {
            ticker: "HGLG11",
            target_price: 10,
            direction: "above",
            active: false,
            kind: "unknown-kind",
            created_at: null,
          },
        ],
      }),
    );
    expect(backup.alerts[0]?.kind).toBe("price");
  });
});

describe("parseBackup", () => {
  const valid = () => JSON.parse(JSON.stringify(buildBackup(source())));

  it("round-trips a backup built by buildBackup", () => {
    const result = parseBackup(valid());
    expect(result.ok).toBe(true);
    if (!result.ok) return;
    expect(result.backup.counts).toEqual({
      assets: 2,
      transactions: 1,
      dividends: 1,
      alerts: 1,
      hasSettings: true,
    });
    expect(result.backup.data.transactions[0]?.ticker).toBe("HGLG11");
  });

  it("rejects files that are not a TrackFii backup", () => {
    expect(parseBackup(null).ok).toBe(false);
    expect(parseBackup({ app: "Other", version: 1 }).ok).toBe(false);
  });

  it("rejects an unsupported version", () => {
    const file = { ...valid(), version: 99 };
    const result = parseBackup(file);
    expect(result.ok).toBe(false);
    if (!result.ok) expect(result.error).toContain("Versão");
  });

  it("rejects an invalid export date", () => {
    const file = { ...valid(), exportedAt: "not-a-date" };
    expect(parseBackup(file).ok).toBe(false);
  });

  it("rejects a malformed row instead of restoring partial data", () => {
    const file = valid();
    file.transactions[0].quantity = 0;
    const result = parseBackup(file);
    expect(result.ok).toBe(false);
    if (!result.ok) expect(result.error).toContain("quantidade");
  });

  it("rejects invalid tickers, dates and alert directions", () => {
    const badTicker = valid();
    badTicker.assets[0].ticker = "??";
    expect(parseBackup(badTicker).ok).toBe(false);

    const badDate = valid();
    badDate.dividends[0].pay_date = "2026-02-31";
    expect(parseBackup(badDate).ok).toBe(false);

    const badDirection = valid();
    badDirection.alerts[0].direction = "sideways";
    expect(parseBackup(badDirection).ok).toBe(false);
  });

  it("rejects oversized files", () => {
    const file = valid();
    file.assets = Array.from({ length: 20_001 }, (_, i) => ({
      ticker: `ABC${i % 10}11`,
      segment: "Outros",
      manual_price: null,
      created_at: null,
    }));
    const result = parseBackup(file);
    expect(result.ok).toBe(false);
    if (!result.ok) expect(result.error).toContain("limite");
  });

  it("accepts a backup without settings", () => {
    const file = valid();
    file.settings = null;
    const result = parseBackup(file);
    expect(result.ok).toBe(true);
    if (result.ok) expect(result.backup.counts.hasSettings).toBe(false);
  });
});

describe("uniqueIncoming", () => {
  const row = (over: Partial<BackupTransaction> = {}): BackupTransaction => ({
    ticker: "HGLG11",
    kind: "buy",
    quantity: 10,
    price: 150,
    fees: 0,
    trade_date: "2026-01-10",
    created_at: "2026-01-10T10:00:00Z",
    ...over,
  });

  it("keeps only rows that are not already present", () => {
    const existing = [row()];
    const incoming = [row(), row({ trade_date: "2026-02-10" }), row({ trade_date: "2026-02-10" })];
    const unique = uniqueIncoming(incoming, existing, (r) =>
      [r.ticker, r.trade_date, r.created_at].join("|"),
    );
    expect(unique).toHaveLength(1);
    expect(unique[0]?.trade_date).toBe("2026-02-10");
  });

  it("is stable for empty inputs", () => {
    expect(uniqueIncoming([], [], alertKey)).toEqual([]);
  });
});
