import type { ReactNode } from "react";
import { RefreshCw } from "lucide-react";
import { Button } from "@/components/ui/button";
import type { PriceSource } from "@/hooks/use-portfolio";
import type { QuoteTrust } from "@/lib/quote-trust";
import { formatDateTimeBR } from "@/lib/format";

export function PageHeader({
  title,
  subtitle,
  action,
}: {
  title: string;
  subtitle?: string;
  action?: ReactNode;
}) {
  return (
    <div className="mb-6 flex flex-wrap items-end justify-between gap-3 animate-rise">
      <div>
        <h1 className="text-2xl font-semibold md:text-3xl">{title}</h1>
        {subtitle && <p className="mt-1 text-sm text-muted-foreground">{subtitle}</p>}
      </div>
      {action}
    </div>
  );
}

export function Stat({
  label,
  value,
  hint,
  tone,
}: {
  label: string;
  value: ReactNode;
  hint?: ReactNode;
  tone?: "gain" | "loss";
}) {
  return (
    <div className="surface p-4">
      <p className="text-xs font-medium uppercase tracking-wider text-muted-foreground">{label}</p>
      <p
        className={`num mt-2 text-xl font-semibold md:text-2xl ${tone === "gain" ? "text-gain" : tone === "loss" ? "text-loss" : ""}`}
      >
        {value}
      </p>
      {hint && <p className="mt-1 text-xs text-muted-foreground">{hint}</p>}
    </div>
  );
}

export function EmptyState({
  icon,
  title,
  text,
  action,
}: {
  icon: ReactNode;
  title: string;
  text: string;
  action?: ReactNode;
}) {
  return (
    <div className="surface flex flex-col items-center px-6 py-12 text-center">
      <span className="grid size-12 place-items-center rounded-full bg-primary/15 text-primary">
        {icon}
      </span>
      <h3 className="mt-4 text-lg font-semibold">{title}</h3>
      <p className="mt-1 max-w-sm text-sm text-muted-foreground">{text}</p>
      {action && <div className="mt-5">{action}</div>}
    </div>
  );
}

export function PriceBadge({ trust, source }: { trust?: QuoteTrust; source?: PriceSource }) {
  // Fallback for call sites that still only know the legacy classification.
  const map = {
    live: { label: "ao vivo", cls: "bg-gain/15 text-gain" },
    delayed: { label: "atrasado", cls: "bg-warning/15 text-warning" },
    manual: { label: "manual", cls: "bg-warning/15 text-warning" },
    cost: { label: "preço médio", cls: "bg-muted text-muted-foreground" },
  } as const;
  const fallback = source ? map[source] : map.cost;
  if (!trust) {
    return (
      <span
        className={`rounded-full px-2 py-0.5 text-[10px] font-semibold uppercase tracking-wide ${fallback.cls}`}
      >
        {fallback.label}
      </span>
    );
  }
  const cls =
    trust.status === "realtime"
      ? "bg-gain/15 text-gain"
      : trust.status === "manual" ||
          trust.status === "delayed" ||
          trust.status === "stale" ||
          trust.status === "close"
        ? "bg-warning/15 text-warning"
        : "bg-muted text-muted-foreground";
  const title = [
    `${trust.provider} · ${trust.statusLabel}`,
    trust.updatedAt
      ? `Atualizado em ${formatDateTimeBR(trust.updatedAt)}`
      : "Horário da fonte não informado",
    trust.note,
  ]
    .filter(Boolean)
    .join("\n");
  return (
    <span
      title={title}
      className={`rounded-full px-2 py-0.5 text-[10px] font-semibold uppercase tracking-wide ${cls}`}
    >
      {trust.label}
    </span>
  );
}

export function QuotesStatus({
  loading,
  errors,
  warning,
  updatedAt,
  onRefresh,
  hasPositions,
  marketOpen,
  sources,
  className = "mb-6",
}: {
  className?: string;
  marketOpen: boolean;
  loading: boolean;
  errors: string[];
  warning: string | null;
  updatedAt: number;
  onRefresh: () => void;
  hasPositions: boolean;
  /** How many prices came from each provider, so the source is explicit. */
  sources?: { b3?: number; yahoo: number; brapi: number; close: number };
}) {
  if (!hasPositions) return null;
  const providerParts = sources
    ? [
        (sources.b3 ?? 0) > 0 ? `B3 ${sources.b3}` : null,
        sources.yahoo > 0 ? `Yahoo ${sources.yahoo}` : null,
        sources.brapi > 0 ? `brapi ${sources.brapi}` : null,
        sources.close > 0 ? `fechamento ${sources.close}` : null,
      ].filter(Boolean)
    : [];
  const yahooDelayed = (sources?.yahoo ?? 0) > 0;
  return (
    <div
      className={`${className} flex items-start justify-between gap-3 text-xs text-muted-foreground`}
    >
      <span className="flex flex-wrap items-center gap-x-2 gap-y-1">
        <span
          className={`inline-flex items-center gap-1.5 rounded-full px-2 py-0.5 font-semibold ${marketOpen ? "bg-gain/15 text-gain" : "bg-muted text-muted-foreground"}`}
        >
          <span
            className={`size-1.5 rounded-full ${marketOpen ? "animate-pulse bg-gain" : "bg-muted-foreground"}`}
          />
          {marketOpen ? "B3 aberta" : "B3 fechada"}
        </span>
        {loading
          ? "Atualizando cotações…"
          : updatedAt
            ? `Atualizado em ${formatDateTimeBR(updatedAt)} (Brasília)`
            : "Horário da atualização indisponível"}
        {providerParts.length > 0 && !loading && <span>· {providerParts.join(" · ")}</span>}
        {warning && !loading && <span className="text-warning">· {warning}</span>}
        {errors.length > 0 &&
          !loading &&
          ` · sem cotação para ${errors.map((e) => e.split(":")[0]).join(", ")}`}
        {yahooDelayed && !loading && (
          <span className="basis-full text-[11px] text-muted-foreground">
            Yahoo Finance publica cotações da B3 com atraso de aproximadamente 15 minutos.
          </span>
        )}
      </span>
      <Button variant="ghost" size="sm" onClick={onRefresh} disabled={loading}>
        <RefreshCw className={loading ? "animate-spin" : ""} /> Atualizar
      </Button>
    </div>
  );
}
