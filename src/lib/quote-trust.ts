// Pure quote-trust rules: who answered, how old the quote is and whether it can be called
// real-time. No I/O — covered by src/lib/quote-trust.test.ts.
//
// Why this exists: free feeds such as Yahoo Finance publish B3 quotes with a delay, so labelling
// every non-cached quote as "ao vivo" overstates freshness. The UI must say the provider and the
// delay, not just "live/delayed". The official B3 quote is the only intraday feed (real-time while
// the session is open); after the close it is labelled as a closing price.

import type { QuoteSource } from "./quotes";

export type PriceOrigin = QuoteSource | "manual" | "cost";

export type PriceStatus = "realtime" | "delayed" | "close" | "stale" | "manual" | "cost";

export interface QuoteTrustInput {
  source: PriceOrigin;
  /** Provider timestamp (ISO) when it exists. */
  updatedAt: string | null;
  /** True when the last refresh failed and an older quote is being kept. */
  stale?: boolean | undefined;
  marketOpen: boolean;
  now?: Date | undefined;
}

export interface QuoteTrust {
  status: PriceStatus;
  /** Full provider name, e.g. "Yahoo Finance". */
  provider: string;
  /** Short provider name for the badge, e.g. "Yahoo". */
  providerShort: string;
  /** "tempo real", "atrasada", "fechamento", "manual", "preço médio". */
  statusLabel: string;
  /** Badge text, e.g. "Yahoo · atrasada". */
  label: string;
  /** Explanation shown in the tooltip. */
  note: string | null;
  /** Age of the provider timestamp, in minutes. Null when unknown. */
  ageMinutes: number | null;
  /** True when the price is not a current market quote. */
  isDelayed: boolean;
  updatedAt: string | null;
}

const PROVIDERS: Record<PriceOrigin, { provider: string; short: string }> = {
  b3: { provider: "B3", short: "B3" },
  yahoo: { provider: "Yahoo Finance", short: "Yahoo" },
  brapi: { provider: "brapi", short: "brapi" },
  close: { provider: "Fundamentus", short: "Fundamentus" },
  manual: { provider: "Manual", short: "Manual" },
  cost: { provider: "Preço médio", short: "Preço médio" },
};

/** brapi quotes younger than this are treated as real-time while B3 is open. */
export const REALTIME_MAX_AGE_MIN = 5;

export function quoteAgeMinutes(updatedAt: string | null, now: Date = new Date()): number | null {
  if (!updatedAt) return null;
  const time = Date.parse(updatedAt);
  if (!Number.isFinite(time)) return null;
  return Math.max(0, Math.round((now.getTime() - time) / 60_000));
}

/**
 * Classifies a quote. Rules:
 * - stale refresh always wins: we keep the last value but say it is out of date;
 * - the official B3 quote is real-time while B3 is open and the timestamp is recent; after the
 *   close it is a closing price, and an old intraday timestamp is shown as delayed;
 * - Yahoo is delayed by design (~15 min), so it is never labelled real-time;
 * - brapi is real-time only while B3 is open and the provider timestamp is recent;
 * - the Fundamentus close is a closing price in cache, not an intraday quote;
 * - manual prices and the average cost are not market quotes at all.
 */
export function quoteTrust(input: QuoteTrustInput): QuoteTrust {
  const now = input.now ?? new Date();
  const ageMinutes = quoteAgeMinutes(input.updatedAt, now);
  const { provider, short } = PROVIDERS[input.source];
  const base = {
    provider,
    providerShort: short,
    ageMinutes,
    updatedAt: input.updatedAt,
  };

  if (input.stale) {
    return {
      ...base,
      status: "stale",
      statusLabel: "sem atualização",
      label: `${short} · sem atualização`,
      note: "A atualização falhou; mostrando a última cotação recebida.",
      isDelayed: true,
    };
  }

  switch (input.source) {
    case "close":
      return {
        ...base,
        status: "close",
        statusLabel: "fechamento",
        label: "Fundamentus · fechamento",
        note: "Último fechamento disponível no cache do Fundamentus, não é cotação intraday.",
        isDelayed: true,
      };
    case "b3": {
      const fresh = ageMinutes != null && ageMinutes <= REALTIME_MAX_AGE_MIN;
      if (!input.marketOpen) {
        return {
          ...base,
          status: "close",
          statusLabel: "fechamento",
          label: "B3 · fechamento",
          note:
            fresh && ageMinutes != null && ageMinutes <= 60
              ? "Última cotação oficial da B3 no fechamento do pregão."
              : "Última cotação oficial da B3; a B3 está fechada.",
          isDelayed: true,
        };
      }
      return {
        ...base,
        status: fresh ? "realtime" : "delayed",
        statusLabel: fresh ? "tempo real" : "atrasada",
        label: fresh ? "B3 · tempo real" : "B3 · atrasada",
        note: fresh
          ? "Cotação oficial da B3 atualizada durante o pregão."
          : "A cotação oficial da B3 não é atualizada há mais de 5 minutos.",
        isDelayed: !fresh,
      };
    }
    case "yahoo":
      return {
        ...base,
        status: "delayed",
        statusLabel: "atrasada",
        label: "Yahoo · atrasada",
        note: "O Yahoo Finance publica cotações da B3 com atraso de aproximadamente 15 minutos.",
        isDelayed: true,
      };
    case "brapi": {
      const realtime = input.marketOpen && ageMinutes != null && ageMinutes <= REALTIME_MAX_AGE_MIN;
      return {
        ...base,
        status: realtime ? "realtime" : "delayed",
        statusLabel: realtime ? "tempo real" : "atrasada",
        label: realtime ? "brapi · tempo real" : "brapi · atrasada",
        note: realtime
          ? "Cotação recente da brapi com a B3 aberta."
          : "Cotação da brapi sem atualização recente ou com a B3 fechada.",
        isDelayed: !realtime,
      };
    }
    case "manual":
      return {
        ...base,
        status: "manual",
        statusLabel: "manual",
        label: "Manual",
        note: "Preço informado por você; não é uma cotação de mercado.",
        isDelayed: true,
      };
    case "cost":
      return {
        ...base,
        status: "cost",
        statusLabel: "preço médio",
        label: "Preço médio",
        note: "Sem cotação disponível; usando o preço médio da sua posição.",
        isDelayed: true,
      };
  }
}
