// Deterministic fallback answer for TrackFii AI when every external provider is unavailable.
// Pure function covered by assistant-local.test.ts: no I/O, no clock, no randomness, so the same
// portfolio data always produces the same summary and numbers remain verifiable.

import { detectQueryIntents } from "./assistant-context";
import { formatBRL, formatDate, formatNumber, formatPctValue } from "./format";

export interface LocalPortfolioPosition {
  ticker: string;
  cotas: number;
  preco_medio: number;
  cotacao_ref: number;
  investido: number;
  valor_atual_aprox: number;
  peso_pct: number;
  resultado_cotacao: number;
  resultado_cotacao_pct: number;
  retorno_total_com_proventos_12m: number;
  retorno_total_pct_12m: number;
  yield_on_cost_12m_pct: number | null;
  dy_na_cotacao_pct: number | null;
  provento_por_cota_12m: number | null;
  preco_teto_dy8: number | null;
  status_teto_dy8: string | null;
  preco_teto_dy10: number | null;
  status_teto_dy10: string | null;
  segmento_usuario: string | null;
  proventos_recebidos_12m: number;
  proventos_pagos_pelo_fundo_12m: number | null;
}

export interface LocalSegmentConcentration {
  segmento: string;
  valor: number;
  investido: number;
  ativos: number;
  pct_valor: number;
  pct_investido: number;
}

export interface LocalAlertItem {
  ticker: string;
  tipo: string;
  direcao: string;
  alvo: number;
  disparado_no_snapshot: boolean | null;
  valor_atual_snapshot: number | null;
}

export interface LocalMarketRow {
  ticker: string;
  segmento?: string | null;
  cotacao?: number | null;
  dy_12m?: number | null;
  pvp?: number | null;
  liquidez_diaria?: number | null;
  vacancia?: number | null;
  ffo_yield?: number | null;
  score?: number | null;
  classificacao?: string | null;
}

export interface LocalMarketHighlights {
  melhores_por_segmento: { segmento: string; fundos: LocalMarketRow[] }[];
  maiores_descontos_pvp: LocalMarketRow[];
  maiores_dy_liquidos: LocalMarketRow[];
}

export interface LocalAssistantData {
  data_hoje: string;
  carteira_resumo: {
    quantidade_ativos: number;
    valor_atual_aprox_total: number;
    investido_total: number;
    resultado_nao_realizado: number;
    resultado_nao_realizado_pct: number;
    retorno_total_com_proventos_12m: number;
    retorno_total_pct_12m: number;
    yield_on_cost_12m_pct: number;
  };
  renda_estimada: {
    fonte: string;
    media_mensal_3m: number;
    total_12m: number;
    observacao: string;
  };
  concentracao_por_segmento: LocalSegmentConcentration[];
  carteira: LocalPortfolioPosition[];
  indicadores_fiis_citados_ou_na_carteira: LocalMarketRow[];
  fontes_e_limitacoes: Record<string, string>;
  proventos_recebidos_12m_total?: number;
  meta_de_renda?: {
    meta_renda_mensal: number;
    renda_mensal_estimada: number;
    progresso_pct: number;
    faltam_por_mes: number;
    capital_estimado_adicional: number | null;
    atingiu_meta: boolean;
  };
  alertas?: {
    total_ativos: number;
    disparados_no_snapshot: number;
    itens: LocalAlertItem[];
  };
  proventos_a_receber?: {
    anunciados_total: number;
    anunciados: {
      ticker: string;
      data_com: string | null;
      data_pagamento: string | null;
      por_cota: number;
      cotas_na_data_com: number;
      valor_total: number;
    }[];
    estimados_total: number;
    estimados: {
      ticker: string;
      data_com_estimada: string;
      data_pagamento_estimada: string;
      por_cota_estimado: number;
      cotas: number;
      valor_estimado: number;
    }[];
  };
  diagnostico_mensal_base?: {
    referencia_mes: string;
    ultimos_3_meses_total: number;
    tres_meses_anteriores_total: number;
    variacao_3m_vs_3m_anteriores: number;
    variacao_pct_3m_vs_3m_anteriores: number | null;
    maior_segmento: LocalSegmentConcentration | null;
    alerta_concentracao: string | null;
  };
  imposto_e_vendas?: {
    ano_referencia: number;
    lucro_realizado_acumulado_total: number;
    vendas_no_ano: number;
    lucros_no_ano: number;
    prejuizos_no_ano: number;
    ir_estimado_no_ano_20pct: number;
    prejuizo_acumulado_a_compensar: number;
    observacao: string;
  };
  fiis_filtrados_pela_pergunta?: {
    filtros_detectados: string[];
    fiis: LocalMarketRow[];
  };
  destaques_mercado?: LocalMarketHighlights;
  top10_radar_trackfii?: LocalMarketRow[];
  fatos_relevantes_recentes?: {
    ticker: string | null;
    data: string;
    tipo: string;
    url: string;
  }[];
  comparacao_solicitada?: { tickers_mencionados: string[] };
}

const MAX_POSITION_ROWS = 10;
const MAX_MARKET_ROWS = 10;

const CEILING_LABELS: Record<string, string> = {
  barato: "abaixo do teto",
  justo: "dentro da tolerância",
  caro: "acima do teto",
};

const ALERT_KIND_LABELS: Record<string, string> = {
  price: "preço",
  dy: "DY",
  pvp: "P/VP",
  dividend: "novo provento",
  fact: "novo fato relevante",
};

const DIRECTION_LABELS: Record<string, string> = {
  above: "acima de",
  below: "abaixo de",
};

const SOURCE_LABELS: Record<string, string> = {
  carteira_transacoes_ativos: "Carteira e transações",
  indicadores_mercado: "Indicadores de mercado",
  historico_proventos_fundos: "Histórico de proventos dos fundos",
  fatos_relevantes: "Fatos relevantes",
  imposto_e_vendas: "Imposto e vendas",
  score_trackfii: "Score TrackFii",
};

function fmtMoney(value: number | null | undefined): string {
  return value == null || !Number.isFinite(value) ? "—" : formatBRL(value);
}

function fmtPct(value: number | null | undefined, digits = 2): string {
  return value == null || !Number.isFinite(value) ? "—" : formatPctValue(value, digits);
}

function fmtSignedPct(value: number | null | undefined, digits = 2): string {
  if (value == null || !Number.isFinite(value)) return "—";
  return `${value > 0 ? "+" : ""}${formatPctValue(value, digits)}`;
}

function fmtNumber(value: number | null | undefined): string {
  return value == null || !Number.isFinite(value) ? "—" : formatNumber(value);
}

function fmtDate(value: string | null | undefined): string {
  if (!value) return "—";
  return /^\d{4}-\d{2}-\d{2}/.test(value) ? formatDate(value) : value;
}

function cleanCell(value: string | null | undefined): string {
  return (value ?? "—").replace(/\|/g, "/");
}

function safeUrl(url: string): string | null {
  return /^https?:\/\//i.test(url) ? url : null;
}

function marketTable(rows: LocalMarketRow[]): string[] {
  const lines = [
    "| Fundo | Segmento | Cotação | DY 12m | P/VP | Vacância | Liquidez | Score |",
    "|---|---|---:|---:|---:|---:|---:|---:|",
  ];
  for (const row of rows) {
    lines.push(
      `| ${cleanCell(row.ticker)} | ${cleanCell(row.segmento ?? "—")} | ${fmtMoney(row.cotacao)} | ${fmtPct(row.dy_12m)} | ${fmtNumber(row.pvp)} | ${fmtPct(row.vacancia)} | ${fmtMoney(row.liquidez_diaria)} | ${fmtNumber(row.score)} |`,
    );
  }
  return lines;
}

export function buildLocalFallbackAnswer(data: LocalAssistantData, question: string): string {
  const intents = detectQueryIntents(question);
  const lines: string[] = [];

  lines.push(
    "> **Resumo automático:** a análise com IA está indisponível no momento. Este resumo foi gerado localmente com os dados da sua carteira, sem recomendações de investimento.",
  );

  lines.push("", `## Resumo da carteira (${fmtDate(data.data_hoje)})`);
  const resumo = data.carteira_resumo;
  if (data.carteira.length === 0) {
    lines.push(
      "Nenhum ativo na carteira até o momento. Cadastre suas operações na Carteira para acompanhar patrimônio, proventos e preço-teto.",
    );
  } else {
    lines.push(
      `- **Patrimônio:** ${fmtMoney(resumo.valor_atual_aprox_total)} em ${resumo.quantidade_ativos} ${resumo.quantidade_ativos === 1 ? "fundo" : "fundos"} (investido ${fmtMoney(resumo.investido_total)}).`,
    );
    lines.push(
      `- **Resultado não realizado:** ${fmtMoney(resumo.resultado_nao_realizado)} (${fmtSignedPct(resumo.resultado_nao_realizado_pct)}).`,
    );
    lines.push(
      `- **Retorno total 12m (com proventos):** ${fmtMoney(resumo.retorno_total_com_proventos_12m)} (${fmtSignedPct(resumo.retorno_total_pct_12m)}).`,
    );
    lines.push(`- **Yield on cost 12m:** ${fmtPct(resumo.yield_on_cost_12m_pct)}.`);
  }
  lines.push(
    `- **Renda estimada:** ${fmtMoney(data.renda_estimada.media_mensal_3m)}/mês — fonte: ${data.renda_estimada.fonte}; total 12m ${fmtMoney(data.renda_estimada.total_12m)}.`,
  );

  if (data.carteira.length > 0) {
    const mentioned = new Set(
      (data.comparacao_solicitada?.tickers_mencionados ?? []).map((t) => t.toUpperCase()),
    );
    const rows = data.carteira.slice(0, MAX_POSITION_ROWS);
    for (const position of data.carteira) {
      if (rows.length >= MAX_POSITION_ROWS + 2) break;
      if (mentioned.has(position.ticker.toUpperCase()) && !rows.includes(position)) {
        rows.push(position);
      }
    }
    lines.push("", "## Posições");
    lines.push("| Fundo | Cotas | Preço médio | Cotação ref. | Peso | YOC 12m | Teto DY 8% |");
    lines.push("|---|---:|---:|---:|---:|---:|---|");
    for (const p of rows) {
      const ceiling = p.preco_teto_dy8 != null ? fmtMoney(p.preco_teto_dy8) : "—";
      const status = p.status_teto_dy8 ? (CEILING_LABELS[p.status_teto_dy8] ?? p.status_teto_dy8) : null;
      lines.push(
        `| ${cleanCell(p.ticker)} | ${fmtNumber(p.cotas)} | ${fmtMoney(p.preco_medio)} | ${fmtMoney(p.cotacao_ref)} | ${fmtPct(p.peso_pct, 1)} | ${fmtPct(p.yield_on_cost_12m_pct)} | ${ceiling}${status ? ` (${status})` : ""} |`,
      );
    }
    if (rows.length < data.carteira.length) {
      lines.push("", `Mostrando ${rows.length} de ${data.carteira.length} posições.`);
    }
  }

  if (data.meta_de_renda) {
    const meta = data.meta_de_renda;
    lines.push("", "## Meta de renda");
    lines.push(
      `- **Meta mensal:** ${fmtMoney(meta.meta_renda_mensal)} · **Renda estimada:** ${fmtMoney(meta.renda_mensal_estimada)} · **Progresso:** ${fmtPct(meta.progresso_pct, 1)}.`,
    );
    if (meta.atingiu_meta) {
      lines.push("- Meta atingida com a renda estimada atual.");
    } else {
      lines.push(`- **Falta por mês:** ${fmtMoney(meta.faltam_por_mes)}.`);
      if (meta.capital_estimado_adicional != null) {
        lines.push(
          `- **Capital adicional estimado:** ${fmtMoney(meta.capital_estimado_adicional)}.`,
        );
      }
    }
  }

  if (data.proventos_a_receber) {
    const upcoming = data.proventos_a_receber;
    lines.push("", "## Proventos a receber");
    lines.push(
      `- **Anunciados:** ${fmtMoney(upcoming.anunciados_total)} em ${upcoming.anunciados.length} ${upcoming.anunciados.length === 1 ? "pagamento" : "pagamentos"}.`,
    );
    for (const item of upcoming.anunciados.slice(0, 8)) {
      lines.push(
        `  - **${cleanCell(item.ticker)}:** ${fmtMoney(item.valor_total)} em ${fmtDate(item.data_pagamento)} (data com ${fmtDate(item.data_com)}; ${fmtMoney(item.por_cota)}/cota; ${fmtNumber(item.cotas_na_data_com)} cotas).`,
      );
    }
    lines.push(`- **Estimados:** ${fmtMoney(upcoming.estimados_total)}.`);
    for (const item of upcoming.estimados.slice(0, 8)) {
      lines.push(
        `  - **${cleanCell(item.ticker)}:** ${fmtMoney(item.valor_estimado)} estimado para ${fmtDate(item.data_pagamento_estimada)} (data com ${fmtDate(item.data_com_estimada)}; ${fmtMoney(item.por_cota_estimado)}/cota).`,
      );
    }
    lines.push(
      "- Anunciados são pagamentos comunicados pelo fundo; estimados são projeções pelo último pagamento e intervalo, sem garantia.",
    );
  }
  if (intents.incomeHistory && data.proventos_recebidos_12m_total != null) {
    lines.push(
      "",
      `**Proventos registrados manualmente nos últimos 12 meses:** ${fmtMoney(data.proventos_recebidos_12m_total)}.`,
    );
  }

  if (data.concentracao_por_segmento.length > 0) {
    lines.push("", "## Concentração por segmento");
    for (const segment of data.concentracao_por_segmento.slice(0, 6)) {
      lines.push(
        `- **${cleanCell(segment.segmento)}:** ${fmtPct(segment.pct_valor, 1)} (${fmtMoney(segment.valor)}; ${segment.ativos} ${segment.ativos === 1 ? "fundo" : "fundos"}).`,
      );
    }
    const top = data.concentracao_por_segmento[0]!;
    if (top.pct_valor >= 40) {
      lines.push(
        "",
        `> Atenção: maior concentração em ${cleanCell(top.segmento)} (${fmtPct(top.pct_valor, 1)} do valor).`,
      );
    }
  }

  if (data.diagnostico_mensal_base) {
    const diagnosis = data.diagnostico_mensal_base;
    lines.push("", `## Diagnóstico mensal (${diagnosis.referencia_mes})`);
    lines.push(
      `- Últimos 3 meses: ${fmtMoney(diagnosis.ultimos_3_meses_total)} · 3 meses anteriores: ${fmtMoney(diagnosis.tres_meses_anteriores_total)} · variação: ${fmtMoney(diagnosis.variacao_3m_vs_3m_anteriores)}${diagnosis.variacao_pct_3m_vs_3m_anteriores != null ? ` (${fmtSignedPct(diagnosis.variacao_pct_3m_vs_3m_anteriores)})` : ""}.`,
    );
    if (diagnosis.alerta_concentracao) lines.push(`- ${diagnosis.alerta_concentracao}`);
  }

  if (data.alertas) {
    const alerts = data.alertas;
    lines.push("", "## Alertas");
    lines.push(
      `- **Ativos:** ${alerts.total_ativos} · **Disparados no snapshot atual:** ${alerts.disparados_no_snapshot}.`,
    );
    if (alerts.itens.length === 0) {
      lines.push("- Nenhum alerta ativo.");
    } else {
      for (const item of alerts.itens.slice(0, 8)) {
        const kind = ALERT_KIND_LABELS[item.tipo] ?? item.tipo;
        const isThreshold = item.tipo === "price" || item.tipo === "dy" || item.tipo === "pvp";
        const target = isThreshold
          ? ` ${DIRECTION_LABELS[item.direcao] ?? item.direcao} ${fmtNumber(item.alvo)}`
          : "";
        const status =
          item.disparado_no_snapshot === true
            ? "disparado"
            : item.disparado_no_snapshot === false
              ? "não disparado"
              : "monitorado por evento";
        const current =
          item.valor_atual_snapshot != null ? `; valor atual ${fmtNumber(item.valor_atual_snapshot)}` : "";
        lines.push(`- **${cleanCell(item.ticker)}** (${kind}${target}): ${status}${current}.`);
      }
      if (alerts.itens.length > 8) {
        lines.push(`- ... e mais ${alerts.itens.length - 8} alertas.`);
      }
    }
  }

  if (data.imposto_e_vendas) {
    const tax = data.imposto_e_vendas;
    lines.push("", `## Imposto e vendas (${tax.ano_referencia})`);
    lines.push(
      `- Vendas no ano: ${tax.vendas_no_ano} · lucros ${fmtMoney(tax.lucros_no_ano)} · prejuízos ${fmtMoney(tax.prejuizos_no_ano)}.`,
    );
    lines.push(
      `- **IR estimado (20%):** ${fmtMoney(tax.ir_estimado_no_ano_20pct)} · prejuízo acumulado a compensar: ${fmtMoney(tax.prejuizo_acumulado_a_compensar)}.`,
    );
    lines.push(`- ${tax.observacao}`);
  }

  if (data.fiis_filtrados_pela_pergunta) {
    const filtered = data.fiis_filtrados_pela_pergunta;
    if (filtered.fiis.length > 0) {
      lines.push(
        "",
        `## FIIs filtrados pela pergunta${filtered.filtros_detectados.length > 0 ? ` (${filtered.filtros_detectados.join(", ")})` : ""}`,
      );
      lines.push(...marketTable(filtered.fiis.slice(0, MAX_MARKET_ROWS)));
    } else if (filtered.filtros_detectados.length > 0) {
      lines.push(
        "",
        `## FIIs filtrados pela pergunta (${filtered.filtros_detectados.join(", ")})`,
        "Nenhum FII atende aos filtros detectados com os dados disponíveis.",
      );
    }
  }

  if (data.indicadores_fiis_citados_ou_na_carteira.length > 0) {
    lines.push("", "## Indicadores dos fundos citados e da carteira");
    lines.push(
      ...marketTable(data.indicadores_fiis_citados_ou_na_carteira.slice(0, MAX_MARKET_ROWS)),
    );
  }

  if (data.destaques_mercado) {
    const highlights = data.destaques_mercado;
    const hasContent =
      highlights.maiores_descontos_pvp.length > 0 ||
      highlights.maiores_dy_liquidos.length > 0 ||
      highlights.melhores_por_segmento.length > 0;
    if (hasContent) {
      lines.push("", "## Destaques do mercado");
      if (highlights.maiores_descontos_pvp.length > 0) {
        lines.push(
          `- **Maiores descontos em P/VP:** ${highlights.maiores_descontos_pvp
            .map((row) => `${row.ticker} (${fmtNumber(row.pvp)})`)
            .join(", ")}.`,
        );
      }
      if (highlights.maiores_dy_liquidos.length > 0) {
        lines.push(
          `- **Maiores DY líquidos:** ${highlights.maiores_dy_liquidos
            .map((row) => `${row.ticker} (${fmtPct(row.dy_12m)})`)
            .join(", ")}.`,
        );
      }
      if (highlights.melhores_por_segmento.length > 0) {
        const segments = highlights.melhores_por_segmento.slice(0, 3).map((group) => {
          const funds = group.fundos
            .slice(0, 2)
            .map((row) => `${row.ticker} (score ${fmtNumber(row.score)})`)
            .join(", ");
          return `${cleanCell(group.segmento)}: ${funds}`;
        });
        lines.push(`- **Melhores por segmento:** ${segments.join("; ")}.`);
      }
    }
  }

  if (data.top10_radar_trackfii && data.top10_radar_trackfii.length > 0) {
    lines.push("", "## Top Radar TrackFii");
    lines.push(
      data.top10_radar_trackfii
        .slice(0, 6)
        .map((row) => `${row.ticker} (score ${fmtNumber(row.score)})`)
        .join(" · "),
    );
  }

  if (data.fatos_relevantes_recentes && data.fatos_relevantes_recentes.length > 0) {
    lines.push("", "## Fatos relevantes recentes");
    for (const fact of data.fatos_relevantes_recentes.slice(0, 8)) {
      const url = safeUrl(fact.url);
      lines.push(
        `- ${fmtDate(fact.data)} — **${cleanCell(fact.ticker ?? "Mercado")}**: ${fact.tipo}${url ? ` ([link](${url}))` : ""}`,
      );
    }
  }

  lines.push("", "## Fontes e limitações");
  for (const [key, value] of Object.entries(data.fontes_e_limitacoes)) {
    lines.push(`- **${SOURCE_LABELS[key] ?? key}:** ${value}`);
  }
  lines.push(
    "- **Aviso:** respostas informativas não constituem recomendação de investimento; confirme decisões fiscais com um contador.",
  );

  return lines.join("\n");
}
