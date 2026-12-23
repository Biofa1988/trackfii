// Pure helpers that build the TrackFii AI analysis context. No I/O, covered by
// src/lib/assistant-context.test.ts, so the numbers the assistant sees are testable.

import {
  capitalNeededForGoal,
  computePositions,
  goalProgress,
  isIndicatorAlertTriggered,
  normalizeTicker,
  round2,
  type AlertKind,
  type TxInput,
} from "./fii";

export interface MarketFactFlags {
  dy_12m: number | null;
  pvp: number | null;
  vacancia: number | null;
  liquidez_diaria: number | null;
  ffo_yield: number | null;
}

export interface MarketSnapshotRow {
  ticker: string;
  segmento: string | null;
  cotacao: number | null;
  dy_12m: number | null;
  pvp: number | null;
  liquidez_diaria: number | null;
  vacancia: number | null;
  ffo_yield: number | null;
  score: number;
}

/** Percentage of `part` over `total`, rounded; 0 when `total` is not positive. */
export function pct(part: number, total: number): number {
  return total > 0 ? round2((part / total) * 100) : 0;
}

/**
 * Snapshot flags worth mentioning about a fund. These describe the data currently available, not a
 * trend: the assistant is instructed not to claim a time trend without a historical series.
 */
export function variationFlags(f: MarketFactFlags): string[] {
  const flags: string[] = [];
  if (f.dy_12m != null && f.dy_12m > 15)
    flags.push("DY 12m acima de 15% (verificar sustentabilidade/efeito não recorrente)");
  if (f.dy_12m != null && f.dy_12m > 0 && f.ffo_yield != null && f.ffo_yield / f.dy_12m < 1)
    flags.push("Cobertura FFO/DY abaixo de 1,00");
  if (f.pvp != null && f.pvp > 1.15) flags.push("P/VP acima de 1,15 (prêmio patrimonial)");
  if (f.pvp != null && f.pvp < 0.8) flags.push("P/VP abaixo de 0,80 (desconto; avaliar motivo)");
  if (f.vacancia != null && f.vacancia > 10) flags.push("Vacância acima de 10%");
  if (f.liquidez_diaria != null && f.liquidez_diaria < 200_000)
    flags.push("Liquidez diária abaixo de R$ 200 mil");
  return flags;
}

/**
 * Last 6 months with the change against the previous month. The first month has no previous value,
 * so its deltas are null instead of an invented comparison.
 */
export function monthlyChange(months: { month: string; total: number }[]) {
  const recent = months.slice(-6);
  return recent.map((m, i) => {
    const prev = i > 0 ? recent[i - 1]!.total : null;
    const delta = prev != null ? round2(m.total - prev) : null;
    const deltaPct = prev != null && prev > 0 ? round2(((m.total - prev) / prev) * 100) : null;
    return { ...m, variacao_vs_mes_anterior: delta, variacao_pct_vs_mes_anterior: deltaPct };
  });
}

export interface SegmentAllocation {
  segmento: string;
  valor: number;
  investido: number;
  ativos: number;
}

export interface SegmentConcentration extends SegmentAllocation {
  pct_valor: number;
  pct_investido: number;
}

/** Concentration by segment, biggest first. Funds without a segment fall under "Não classificado". */
export function concentrationBySegment(
  items: { segmento: string | null; valor: number; investido: number }[],
): SegmentConcentration[] {
  const totalValue = items.reduce((s, i) => s + i.valor, 0);
  const totalInvested = items.reduce((s, i) => s + i.investido, 0);
  const grouped = items.reduce<Record<string, SegmentAllocation>>((acc, item) => {
    const segment = item.segmento || "Não classificado";
    const entry = (acc[segment] ??= { segmento: segment, valor: 0, investido: 0, ativos: 0 });
    entry.valor += item.valor;
    entry.investido += item.investido;
    entry.ativos += 1;
    return acc;
  }, {});
  return Object.values(grouped)
    .map((s) => ({
      ...s,
      valor: round2(s.valor),
      investido: round2(s.investido),
      pct_valor: pct(s.valor, totalValue),
      pct_investido: pct(s.investido, totalInvested),
    }))
    .sort((a, b) => b.valor - a.valor);
}

/** Goal progress summary for the assistant, reusing pure portfolio math. */
export function buildGoalContext(goal: number, monthlyIncome: number, patrimony: number) {
  const safeGoal = goal > 0 ? round2(goal) : 0;
  const progress = goalProgress(monthlyIncome, safeGoal);
  const gap = safeGoal > 0 ? round2(Math.max(0, safeGoal - monthlyIncome)) : 0;
  const capitalNeeded =
    safeGoal > 0 ? capitalNeededForGoal(safeGoal, monthlyIncome, patrimony) : null;
  return {
    meta_renda_mensal: safeGoal,
    renda_mensal_estimada: round2(monthlyIncome),
    progresso_pct: round2(progress * 100),
    faltam_por_mes: gap,
    capital_estimado_adicional: capitalNeeded,
    atingiu_meta: safeGoal > 0 && monthlyIncome >= safeGoal,
  };
}

export interface AlertContextInput {
  ticker: string;
  kind: string;
  direction: string;
  target_price: number;
  active: boolean;
  seen_event?: string | null;
}

/** Summarizes active alerts and flags threshold alerts (price/DY/P/VP) triggered by the market snapshot. */
export function buildAlertsContext(
  alerts: AlertContextInput[],
  marketByTicker: Map<string, { cotacao: number | null; dy_12m: number | null; pvp: number | null }>,
) {
  const active = alerts.filter((a) => a.active);
  const itens = active.slice(0, 30).map((a) => {
    const kind = (a.kind || "price") as AlertKind;
    const m = marketByTicker.get(normalizeTicker(a.ticker));
    const isThreshold = kind === "price" || kind === "dy" || kind === "pvp";
    const triggered =
      isThreshold && m
        ? isIndicatorAlertTriggered(kind, a.direction as "above" | "below", Number(a.target_price), {
            price: m.cotacao,
            dy: m.dy_12m,
            pvp: m.pvp,
          })
        : null;
    return {
      ticker: normalizeTicker(a.ticker),
      tipo: kind,
      direcao: a.direction,
      alvo: round2(Number(a.target_price) || 0),
      disparado_no_snapshot: triggered,
      valor_atual_snapshot:
        kind === "dy"
          ? (m?.dy_12m ?? null)
          : kind === "pvp"
            ? (m?.pvp ?? null)
            : kind === "price"
              ? (m?.cotacao ?? null)
              : null,
    };
  });
  return {
    total_ativos: active.length,
    disparados_no_snapshot: itens.filter((i) => i.disparado_no_snapshot === true).length,
    itens,
  };
}

const SEGMENT_KEYWORDS: { pattern: RegExp; match: RegExp; label: string }[] = [
  { pattern: /\blog[ií]stic/i, match: /log[ií]stic|galp[ãa]o|industrial/i, label: "Logística" },
  { pattern: /\bshopping/i, match: /shopping|varejo/i, label: "Shoppings" },
  {
    pattern: /\b(papel|cri|receb[ií]ve)/i,
    match: /papel|cri|receb[ií]ve|t[ií]tulo/i,
    label: "Papel / CRI",
  },
  { pattern: /\b(laje|escrit[oó]rio|corporativ)/i, match: /laje|corporativ|escrit/i, label: "Lajes" },
  { pattern: /\b(fof|fundo de fundos)/i, match: /fof|fundo de fundos|t[ií]tulo/i, label: "FOF" },
  { pattern: /\b(agro|fiagro)/i, match: /agro/i, label: "Agro" },
  { pattern: /\bh[ií]brid/i, match: /h[ií]brid|misto|multi/i, label: "Híbrido" },
  { pattern: /\b(urbana|renda urbana)/i, match: /urbana|varejo/i, label: "Renda urbana" },
  { pattern: /\bhospital/i, match: /hospital|sa[uú]de/i, label: "Hospitais" },
  { pattern: /\bhotel/i, match: /hotel/i, label: "Hotéis" },
  { pattern: /\beduca[çc]/i, match: /educa/i, label: "Educacional" },
  { pattern: /\binfra/i, match: /infra/i, label: "Infra" },
];

const normalizeSearch = (s: string) =>
  s
    .toLowerCase()
    .normalize("NFD")
    .replace(/[\u0300-\u036f]/g, "");

/**
 * Picks liquid market funds matching segments or filters mentioned in the user's question
 * (e.g. "FIIs de logística descontados" or "melhores papéis"), so the AI can answer discovery
 * questions from real market data without saying "não disponível".
 */
export function matchMarketForQuery<T extends MarketSnapshotRow>(
  rows: T[],
  queryText: string,
  maxRows = 12,
): { filtros_detectados: string[]; fiis: T[] } {
  const clean = queryText.trim();
  if (!clean) return { filtros_detectados: [], fiis: [] };

  const matchedSegs = SEGMENT_KEYWORDS.filter((k) => k.pattern.test(clean));
  const wantsDiscount = /descont|barat|p\/?\s*vp\s*(baixo|menor|<|abaixo)|abaixo do vp/i.test(clean);
  const wantsHighDy = /maior(?:es)?\s*dy|pag(?:a|am)\s*mais|dividend\s*yield\s*alto|maior\s*rendimento/i.test(
    clean,
  );
  const wantsLowVacancy = /vac[âa]ncia\s*(baixa|menor|zero|0)/i.test(clean);
  const wantsLiquid = /liquidez\s*(alta|maior)|mais\s*l[ií]quid/i.test(clean);

  const filtros: string[] = matchedSegs.map((s) => s.label);
  if (wantsDiscount) filtros.push("P/VP descontado");
  if (wantsHighDy) filtros.push("Maior DY sustentável");
  if (wantsLowVacancy) filtros.push("Menor vacância");
  if (wantsLiquid) filtros.push("Maior liquidez");

  if (filtros.length === 0) return { filtros_detectados: [], fiis: [] };

  let candidates = rows.filter(
    (r) =>
      (r.cotacao ?? 0) > 0 &&
      (r.dy_12m ?? 0) > 0 &&
      (r.dy_12m ?? 0) <= 20 &&
      (r.liquidez_diaria ?? 0) >= 100_000,
  );

  if (matchedSegs.length > 0) {
    candidates = candidates.filter((r) => {
      const seg = normalizeSearch(r.segmento ?? "");
      return matchedSegs.some((k) => k.match.test(seg) || k.match.test(r.segmento ?? ""));
    });
  }
  if (wantsDiscount) {
    candidates = candidates.filter((r) => r.pvp != null && r.pvp >= 0.5 && r.pvp <= 1.0);
  }
  if (wantsLowVacancy) {
    candidates = candidates.filter((r) => r.vacancia != null && r.vacancia <= 10);
  }

  candidates.sort((a, b) => {
    if (wantsDiscount && !wantsHighDy) return (a.pvp ?? 9) - (b.pvp ?? 9);
    if (wantsHighDy) return (b.dy_12m ?? 0) - (a.dy_12m ?? 0);
    if (wantsLowVacancy) return (a.vacancia ?? 99) - (b.vacancia ?? 99);
    if (wantsLiquid) return (b.liquidez_diaria ?? 0) - (a.liquidez_diaria ?? 0);
    return b.score - a.score;
  });

  return { filtros_detectados: filtros, fiis: candidates.slice(0, maxRows) };
}

/**
 * Compact market highlights so the AI always knows the top opportunities per category
 * (top by segment, lowest P/VP with healthy liquidity, highest sustainable DY).
 */
export function buildMarketHighlights<T extends MarketSnapshotRow>(rows: T[]) {
  const liquid = rows.filter(
    (r) =>
      (r.cotacao ?? 0) > 0 &&
      (r.dy_12m ?? 0) > 0 &&
      (r.dy_12m ?? 0) <= 18 &&
      (r.pvp ?? 0) >= 0.55 &&
      (r.pvp ?? 0) <= 1.6 &&
      (r.liquidez_diaria ?? 0) >= 500_000,
  );

  const bySegment = new Map<string, T[]>();
  for (const r of [...liquid].sort((a, b) => b.score - a.score)) {
    const seg = r.segmento?.trim() || "Outros";
    const list = bySegment.get(seg) ?? [];
    if (list.length < 3) {
      list.push(r);
      bySegment.set(seg, list);
    }
  }

  const compactRow = (r: T) => ({
    ticker: r.ticker,
    segmento: r.segmento,
    cotacao: r.cotacao,
    dy_12m: r.dy_12m,
    pvp: r.pvp,
    vacancia: r.vacancia,
    liquidez_diaria: r.liquidez_diaria,
    score: r.score,
  });

  const melhoresPorSegmento = Array.from(bySegment.entries())
    .slice(0, 6)
    .map(([segmento, items]) => ({ segmento, fundos: items.map(compactRow) }));

  const maioresDescontosPvp = [...liquid]
    .filter((r) => (r.pvp ?? 9) < 0.95)
    .sort((a, b) => (a.pvp ?? 9) - (b.pvp ?? 9))
    .slice(0, 5)
    .map(compactRow);

  const maioresDyLiquidos = [...liquid]
    .filter((r) => (r.dy_12m ?? 0) <= 16 && (r.pvp ?? 9) <= 1.1)
    .sort((a, b) => (b.dy_12m ?? 0) - (a.dy_12m ?? 0))
    .slice(0, 5)
    .map(compactRow);

  return {
    melhores_por_segmento: melhoresPorSegmento,
    maiores_descontos_pvp: maioresDescontosPvp,
    maiores_dy_liquidos: maioresDyLiquidos,
  };
}

/** Realized sales and FII tax estimate (20% over net profit, with loss carry-forward). */
export function buildSalesTaxSummary(txs: TxInput[], referenceYear: number) {
  const sorted = [...txs].sort((a, b) => a.trade_date.localeCompare(b.trade_date));
  const pos = new Map<string, { quantity: number; invested: number }>();
  const monthly = new Map<string, { lucro_liquido: number; vendas: number; volume: number }>();

  for (const tx of sorted) {
    const t = normalizeTicker(tx.ticker);
    const cur = pos.get(t) ?? { quantity: 0, invested: 0 };
    const qty = Number(tx.quantity);
    const price = Number(tx.price);
    const fees = Number(tx.fees) || 0;
    if (tx.kind === "buy") {
      cur.invested += qty * price + fees;
      cur.quantity += qty;
    } else {
      const sellQty = Math.min(qty, cur.quantity);
      const avg = cur.quantity > 0 ? cur.invested / cur.quantity : 0;
      const gain = sellQty * price - fees - sellQty * avg;
      cur.invested -= sellQty * avg;
      cur.quantity -= sellQty;
      if (cur.quantity <= 1e-9) {
        cur.quantity = 0;
        cur.invested = 0;
      }
      const mk = tx.trade_date.slice(0, 7);
      const entry = monthly.get(mk) ?? { lucro_liquido: 0, vendas: 0, volume: 0 };
      entry.lucro_liquido = round2(entry.lucro_liquido + gain);
      entry.vendas += 1;
      entry.volume = round2(entry.volume + sellQty * price);
      monthly.set(mk, entry);
    }
    pos.set(t, cur);
  }

  // Carry forward FII losses across months chronologically.
  let lossPool = 0;
  let irAno = 0;
  let lucroAno = 0;
  let prejuizoAno = 0;
  let vendasAno = 0;
  const mesesAno: {
    mes: string;
    vendas: number;
    volume_vendido: number;
    resultado_mes: number;
    ir_estimado_20pct: number;
  }[] = [];

  for (const [mes, info] of [...monthly.entries()].sort(([a], [b]) => a.localeCompare(b))) {
    const combined = round2(info.lucro_liquido + lossPool);
    let tax = 0;
    if (combined > 0) {
      tax = round2(combined * 0.2);
      lossPool = 0;
    } else {
      lossPool = combined;
    }
    if (Number(mes.slice(0, 4)) === referenceYear) {
      vendasAno += info.vendas;
      if (info.lucro_liquido > 0) lucroAno = round2(lucroAno + info.lucro_liquido);
      if (info.lucro_liquido < 0) prejuizoAno = round2(prejuizoAno + Math.abs(info.lucro_liquido));
      irAno = round2(irAno + tax);
      mesesAno.push({
        mes,
        vendas: info.vendas,
        volume_vendido: info.volume,
        resultado_mes: info.lucro_liquido,
        ir_estimado_20pct: tax,
      });
    }
  }

  const realizedTotal = round2(computePositions(txs).reduce((s, p) => s + p.realized, 0));

  return {
    ano_referencia: referenceYear,
    lucro_realizado_acumulado_total: realizedTotal,
    vendas_no_ano: vendasAno,
    lucros_no_ano: lucroAno,
    prejuizos_no_ano: prejuizoAno,
    ir_estimado_no_ano_20pct: irAno,
    prejuizo_acumulado_a_compensar: round2(Math.abs(Math.min(0, lossPool))),
    meses_com_venda_no_ano: mesesAno,
    observacao:
      "Cálculo estimado (alíquota fixa de 20% sobre lucro líquido em vendas de FIIs, compensando prejuízos anteriores em FIIs). Confirme sempre com contador/notas de corretagem.",
  };
}

/** Detects whether the user is asking about facts, news, price moves, or a full diagnosis. */
export function shouldIncludeFacts(queryText: string): boolean {
  return /fato|relevante|not[ií]ci|comunicad|motivo|por que|porque|caiu|subiu|queda|alta|risco|diagn[oó]stico|mensal|acontec|problema|vac[âa]ncia|calote|inadimpl|emiss[ãa]o|subscri[çc]/i.test(
    queryText,
  );
}

export interface AssistantQueryIntents {
  diagnosis: boolean;
  market: boolean;
  incomeHistory: boolean;
  tax: boolean;
  facts: boolean;
  alerts: boolean;
  goal: boolean;
}

/**
 * Classifies which optional context blocks a question actually needs, so the server avoids
 * sending heavy JSON payloads (and burning AI credits) on simple questions.
 */
export function detectQueryIntents(queryText: string): AssistantQueryIntents {
  const q = queryText.trim();
  const diagnosis = /diagn[oó]stico|resumo\s*(geral|completo|mensal)|an[aá]lise\s*completa|como\s*est[aá]\s*minha\s*carteira|revise?\s*minha\s*carteira/i.test(q);
  const market =
    diagnosis ||
    /radar|oportunidade|melhor(?:es)?|suger|recom|compar|ranking|mercado|barat|descont|p\/?\s*vp|log[ií]stic|shopping|papel|cri|laje|fof|agro|fiagro|h[ií]brid|urbana|aporte|investir|comprar|substitu|trocar/i.test(q);
  const incomeHistory =
    diagnosis ||
    /provento|dividendo|rendimento|renda|evolu[çc]|12\s*m|m[eê]s|recebi|pag(a|ou|am)|yield|yoc|pre[çc]o[- ]teto/i.test(q);
  const tax =
    diagnosis ||
    /ir\b|irpf|darf|imposto|venda|vend(i|er|eu)|lucro\s*realizado|preju[ií]zo|compens|declara[çc]|tribut/i.test(q);
  const facts = shouldIncludeFacts(q);
  const alerts = diagnosis || /alerta|gatilho|dispar|monitor|avis/i.test(q);
  const goal =
    diagnosis || /meta|objetivo|aposent|aporte|quanto\s*falta|liberdade|independ|simular/i.test(q);

  return { diagnosis, market, incomeHistory, tax, facts, alerts, goal };
}
