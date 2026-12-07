const brl = new Intl.NumberFormat("pt-BR", { style: "currency", currency: "BRL" });
const num = new Intl.NumberFormat("pt-BR", { maximumFractionDigits: 2 });
const pct = new Intl.NumberFormat("pt-BR", {
  style: "percent",
  minimumFractionDigits: 1,
  maximumFractionDigits: 2,
});

export const formatBRL = (v: number) => brl.format(Number.isFinite(v) ? v : 0);
export const formatNumber = (v: number) => num.format(v);
export const formatPct = (v: number) => pct.format(Number.isFinite(v) ? v : 0);
export const formatSignedPct = (v: number) => `${v > 0 ? "+" : ""}${formatPct(v)}`;
export const formatDate = (iso: string) => {
  const [y, m, d] = iso.slice(0, 10).split("-");
  return `${d}/${m}/${y}`;
};
export const todayISO = () => {
  const d = new Date();
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, "0")}-${String(d.getDate()).padStart(2, "0")}`;
};

const compact = new Intl.NumberFormat("pt-BR", { notation: "compact", maximumFractionDigits: 1 });
/** R$ 1,2 mi style for large amounts. */
export const formatCompactBRL = (v: number | null | undefined) =>
  v == null ? "—" : `R$ ${compact.format(v)}`;
/** Value already in percent units (e.g. 10.5 → "10,50%"). */
export const formatPctValue = (v: number | null | undefined, digits = 2) =>
  v == null
    ? "—"
    : `${v.toLocaleString("pt-BR", { minimumFractionDigits: digits, maximumFractionDigits: digits })}%`;
export const formatDecimal = (v: number | null | undefined, digits = 2) =>
  v == null
    ? "—"
    : v.toLocaleString("pt-BR", { minimumFractionDigits: digits, maximumFractionDigits: digits });
export const formatDateTime = (iso: string) => {
  const [d, t] = iso.split("T");
  return `${formatDate(d ?? iso)}${t ? ` ${t.slice(0, 5)}` : ""}`;
};

const dateTimeBR = new Intl.DateTimeFormat("pt-BR", {
  timeZone: "America/Sao_Paulo",
  day: "2-digit",
  month: "2-digit",
  year: "numeric",
  hour: "2-digit",
  minute: "2-digit",
  second: "2-digit",
  hour12: false,
});

/** "03/12/2026 às 14:32:10" in Brasília time — used for quote timestamps. */
export const formatDateTimeBR = (input: number | string | Date | null | undefined) => {
  if (input == null || input === "") return "—";
  const date = input instanceof Date ? input : new Date(input);
  if (Number.isNaN(date.getTime())) return "—";
  return dateTimeBR.format(date).replace(",", " às");
};

const relative = new Intl.RelativeTimeFormat("pt-BR", { numeric: "auto" });
/** "há 3 dias", "ontem", "agora" — handy for "última atividade" columns. */
export function formatSince(iso: string | null | undefined, now: Date = new Date()): string {
  if (!iso) return "—";
  const diff = new Date(iso).getTime() - now.getTime();
  if (Number.isNaN(diff)) return "—";
  const minutes = Math.round(diff / 60_000);
  if (Math.abs(minutes) < 1) return "agora";
  if (Math.abs(minutes) < 60) return relative.format(minutes, "minute");
  const hours = Math.round(minutes / 60);
  if (Math.abs(hours) < 24) return relative.format(hours, "hour");
  const days = Math.round(hours / 24);
  if (Math.abs(days) < 30) return relative.format(days, "day");
  const months = Math.round(days / 30);
  if (Math.abs(months) < 12) return relative.format(months, "month");
  return relative.format(Math.round(months / 12), "year");
}
