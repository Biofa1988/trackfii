// Browser-side PDF rendering for the executive monthly report. jsPDF is loaded on demand so the
// main bundle stays light; the report data is built by monthly-report.ts from the user's own rows.

import type { jsPDF } from "jspdf";
import {
  formatBRL,
  formatCompactBRL,
  formatPct,
  formatPctValue,
  formatSignedPct,
} from "./format";
import type { MonthlyReport, ReportHistoryPoint, ReportMovement } from "./monthly-report";

type RGB = [number, number, number];

const INK: RGB = [15, 23, 42];
const MUTED: RGB = [100, 116, 139];
const LINE: RGB = [226, 232, 240];
const SURFACE: RGB = [248, 250, 252];
const TEAL: RGB = [13, 116, 122];
const TEAL_SOFT: RGB = [224, 242, 241];
const GAIN: RGB = [21, 128, 61];
const LOSS: RGB = [185, 28, 28];
const AMBER: RGB = [180, 83, 9];

const PAGE_WIDTH = 210;
const PAGE_HEIGHT = 297;
const MARGIN = 14;
const CONTENT_WIDTH = PAGE_WIDTH - MARGIN * 2;
const FOOTER_Y = 286;
const CONTENT_BOTTOM = 278;

function upperFirst(value: string): string {
  return value.length > 0 ? value[0]!.toUpperCase() + value.slice(1) : value;
}

function setColor(doc: jsPDF, color: RGB): void {
  doc.setTextColor(color[0], color[1], color[2]);
}

function fill(doc: jsPDF, color: RGB): void {
  doc.setFillColor(color[0], color[1], color[2]);
}

function stroke(doc: jsPDF, color: RGB): void {
  doc.setDrawColor(color[0], color[1], color[2]);
}

function font(doc: jsPDF, size: number, style: "normal" | "bold" = "normal", color: RGB = INK) {
  doc.setFont("helvetica", style);
  doc.setFontSize(size);
  setColor(doc, color);
}

function money(value: number): string {
  return Number.isFinite(value) ? formatBRL(value) : "—";
}

function pct(value: number | null | undefined): string {
  return value == null || !Number.isFinite(value) ? "—" : formatPct(value);
}

function signedPct(value: number | null | undefined): string {
  return value == null || !Number.isFinite(value) ? "—" : formatSignedPct(value);
}

function fitText(doc: jsPDF, value: string, maxWidth: number): string {
  const clean = String(value ?? "")
    .replace(/[\r\n\t]+/g, " ")
    .replace(/\s+/g, " ")
    .trim();
  if (!clean) return "";
  if (doc.getTextWidth(clean) <= maxWidth) return clean;
  const suffix = "...";
  let lo = 0;
  let hi = clean.length;
  while (lo < hi) {
    const mid = Math.ceil((lo + hi) / 2);
    if (doc.getTextWidth(clean.slice(0, mid) + suffix) <= maxWidth) lo = mid;
    else hi = mid - 1;
  }
  return `${clean.slice(0, Math.max(0, lo)).trimEnd()}${suffix}`;
}

interface TableColumn {
  header: string;
  width: number;
  align?: "left" | "right";
}

class ReportPdf {
  readonly doc: jsPDF;
  readonly report: MonthlyReport;
  y = 48;

  constructor(doc: jsPDF, report: MonthlyReport) {
    this.doc = doc;
    this.report = report;
  }

  private drawContinuationHeader(): void {
    const { doc, report } = this;
    fill(doc, TEAL);
    doc.rect(0, 0, PAGE_WIDTH, 2.5, "F");
    font(doc, 8, "bold", TEAL);
    doc.text("TrackFii", MARGIN, 13);
    font(doc, 8, "normal", MUTED);
    doc.text(
      `Relatório executivo mensal · ${upperFirst(report.monthLabel)}`,
      MARGIN + 16,
      13,
    );
    doc.text(report.generatedAtLabel, PAGE_WIDTH - MARGIN, 13, { align: "right" });
    stroke(doc, LINE);
    doc.setLineWidth(0.2);
    doc.line(MARGIN, 16.5, PAGE_WIDTH - MARGIN, 16.5);
  }

  private addPage(): void {
    this.doc.addPage();
    this.drawContinuationHeader();
    this.y = 24;
  }

  ensureSpace(height: number): void {
    if (this.y + height > CONTENT_BOTTOM) this.addPage();
  }

  drawFirstPageHeader(): void {
    const { doc, report } = this;
    fill(doc, TEAL);
    doc.rect(0, 0, PAGE_WIDTH, 3.5, "F");
    font(doc, 22, "bold", INK);
    doc.text("TrackFii", MARGIN, 21);
    font(doc, 13.5, "bold", INK);
    doc.text("Relatório executivo mensal", MARGIN, 30);
    font(doc, 10, "normal", MUTED);
    doc.text(upperFirst(report.monthLabel), MARGIN, 37);
    font(doc, 8, "normal", MUTED);
    doc.text("Gerado em", PAGE_WIDTH - MARGIN, 28, { align: "right" });
    font(doc, 9, "bold", INK);
    doc.text(report.generatedAtLabel, PAGE_WIDTH - MARGIN, 34, { align: "right" });
    stroke(doc, LINE);
    doc.setLineWidth(0.3);
    doc.line(MARGIN, 42, PAGE_WIDTH - MARGIN, 42);
    this.y = 50;
  }

  sectionTitle(title: string, minHeight = 16): void {
    this.ensureSpace(minHeight);
    const { doc } = this;
    font(doc, 12, "bold", INK);
    doc.text(title, MARGIN, this.y);
    fill(doc, TEAL);
    doc.rect(MARGIN, this.y + 2, 18, 0.8, "F");
    this.y += 8;
  }

  paragraph(text: string, options: { size?: number; color?: RGB; gap?: number } = {}): void {
    const { doc } = this;
    const size = options.size ?? 8.6;
    const lineHeight = size * 0.46;
    font(doc, size, "normal", options.color ?? INK);
    const lines = doc.splitTextToSize(text, CONTENT_WIDTH) as string[];
    const height = lines.length * lineHeight + 1;
    this.ensureSpace(height);
    for (const line of lines) {
      doc.text(line, MARGIN, this.y);
      this.y += lineHeight;
    }
    this.y += options.gap ?? 2;
  }

  bullets(items: string[], options: { size?: number; color?: RGB } = {}): void {
    const { doc } = this;
    const size = options.size ?? 8.6;
    const lineHeight = size * 0.46;
    const indent = 4.2;
    const textWidth = CONTENT_WIDTH - indent;
    for (const item of items) {
      font(doc, size, "normal", options.color ?? INK);
      const lines = doc.splitTextToSize(item, textWidth) as string[];
      const height = lines.length * lineHeight + 1.6;
      this.ensureSpace(height);
      fill(doc, TEAL);
      doc.circle(MARGIN + 1, this.y - 0.9, 0.55, "F");
      for (const line of lines) {
        doc.text(line, MARGIN + indent, this.y);
        this.y += lineHeight;
      }
      this.y += 1.2;
    }
    this.y += 1;
  }

  kpiCards(items: { label: string; value: string; hint: string }[]): void {
    const { doc } = this;
    const gap = 4;
    const cardWidth = (CONTENT_WIDTH - gap) / 2;
    const cardHeight = 22;
    for (let i = 0; i < items.length; i += 2) {
      this.ensureSpace(cardHeight + gap);
      for (let col = 0; col < 2; col++) {
        const item = items[i + col];
        if (!item) continue;
        const x = MARGIN + col * (cardWidth + gap);
        fill(doc, SURFACE);
        stroke(doc, LINE);
        doc.setLineWidth(0.15);
        doc.roundedRect(x, this.y, cardWidth, cardHeight, 2, 2, "FD");
        font(doc, 7, "bold", MUTED);
        doc.text(fitText(doc, item.label.toUpperCase(), cardWidth - 6), x + 3.5, this.y + 5.2);
        font(doc, 12, "bold", INK);
        doc.text(fitText(doc, item.value, cardWidth - 6), x + 3.5, this.y + 12.2);
        font(doc, 7, "normal", MUTED);
        doc.text(fitText(doc, item.hint, cardWidth - 6), x + 3.5, this.y + 18.2);
      }
      this.y += cardHeight + gap;
    }
    this.y += 1;
  }

  statGrid(items: { label: string; value: string; color?: RGB }[]): void {
    const { doc } = this;
    const gap = 4;
    const cellWidth = (CONTENT_WIDTH - gap) / 2;
    const rowHeight = 11.5;
    for (let i = 0; i < items.length; i += 2) {
      this.ensureSpace(rowHeight);
      for (let col = 0; col < 2; col++) {
        const item = items[i + col];
        if (!item) continue;
        const x = MARGIN + col * (cellWidth + gap);
        font(doc, 7, "bold", MUTED);
        doc.text(fitText(doc, item.label.toUpperCase(), cellWidth), x, this.y);
        font(doc, 10, "bold", item.color ?? INK);
        doc.text(fitText(doc, item.value, cellWidth), x, this.y + 5.3);
        stroke(doc, LINE);
        doc.setLineWidth(0.15);
        doc.line(x, this.y + 8, x + cellWidth, this.y + 8);
      }
      this.y += rowHeight;
    }
    this.y += 1;
  }

  table(
    columns: TableColumn[],
    rows: string[][],
    options: { emptyText?: string; fontSize?: number; rowHeight?: number } = {},
  ): void {
    const { doc } = this;
    const fontSize = options.fontSize ?? 7.4;
    const rowHeight = options.rowHeight ?? 6.2;
    const headerHeight = 7;
    if (rows.length === 0) {
      if (options.emptyText) this.paragraph(options.emptyText, { color: MUTED, gap: 3 });
      return;
    }
    const drawHeader = () => {
      this.ensureSpace(headerHeight + rowHeight);
      fill(doc, INK);
      doc.rect(MARGIN, this.y, CONTENT_WIDTH, headerHeight, "F");
      let x = MARGIN;
      font(doc, fontSize, "bold", [255, 255, 255]);
      for (const column of columns) {
        const align = column.align ?? "left";
        const textX = align === "right" ? x + column.width - 1.6 : x + 1.6;
        doc.text(fitText(doc, column.header, column.width - 3), textX, this.y + 4.7, { align });
        x += column.width;
      }
      this.y += headerHeight;
    };
    drawHeader();
    let index = 0;
    for (const row of rows) {
      if (this.y + rowHeight > CONTENT_BOTTOM) {
        this.addPage();
        drawHeader();
      }
      if (index % 2 === 1) {
        fill(doc, SURFACE);
        doc.rect(MARGIN, this.y, CONTENT_WIDTH, rowHeight, "F");
      }
      let x = MARGIN;
      font(doc, fontSize, "normal", INK);
      for (let col = 0; col < columns.length; col++) {
        const column = columns[col]!;
        const value = row[col] ?? "";
        const align = column.align ?? "left";
        const textX = align === "right" ? x + column.width - 1.6 : x + 1.6;
        doc.text(fitText(doc, value, column.width - 3), textX, this.y + rowHeight - 2.1, {
          align,
        });
        x += column.width;
      }
      stroke(doc, LINE);
      doc.setLineWidth(0.12);
      doc.line(MARGIN, this.y + rowHeight, MARGIN + CONTENT_WIDTH, this.y + rowHeight);
      this.y += rowHeight;
      index += 1;
    }
    this.y += 3;
  }

  historyChart(points: ReportHistoryPoint[]): void {
    const { doc } = this;
    const chartHeight = 55;
    const valid = points.filter((point) => point.marketValue != null);
    const hasInvested = points.some((point) => point.invested > 0);
    if (valid.length === 0 && !hasInvested) {
      this.ensureSpace(18);
      this.paragraph("Sem histórico mensal de fechamentos disponível para o período.", {
        color: MUTED,
        gap: 3,
      });
      return;
    }
    this.ensureSpace(chartHeight + 8);
    const x0 = MARGIN;
    const y0 = this.y;
    const w = CONTENT_WIDTH;
    const h = chartHeight;
    fill(doc, SURFACE);
    stroke(doc, LINE);
    doc.setLineWidth(0.2);
    doc.roundedRect(x0, y0, w, h, 2, 2, "FD");

    const padLeft = 20;
    const padRight = 5;
    const padTop = 9;
    const padBottom = 9;
    const plotX = x0 + padLeft;
    const plotY = y0 + padTop;
    const plotW = w - padLeft - padRight;
    const plotH = h - padTop - padBottom;
    const values = points.flatMap((point) => [
      ...(point.marketValue != null ? [point.marketValue] : []),
      ...(point.invested > 0 ? [point.invested] : []),
    ]);
    const maxValue = Math.max(...values, 1);
    const minValue = 0;
    const xAt = (index: number) =>
      points.length <= 1 ? plotX + plotW / 2 : plotX + (index / (points.length - 1)) * plotW;
    const yAt = (value: number) =>
      plotY + plotH - ((value - minValue) / (maxValue - minValue || 1)) * plotH;

    // Horizontal grid + compact currency labels.
    stroke(doc, LINE);
    doc.setLineWidth(0.12);
    for (let i = 0; i <= 3; i++) {
      const value = (maxValue * i) / 3;
      const y = yAt(value);
      doc.line(plotX, y, plotX + plotW, y);
      font(doc, 5.8, "normal", MUTED);
      doc.text(formatCompactBRL(value), plotX - 2, y + 1.8, { align: "right" });
    }

    const drawSeries = (
      getter: (point: ReportHistoryPoint) => number | null,
      color: RGB,
      options: { dots?: boolean; lineWidth?: number } = {},
    ) => {
      doc.setDrawColor(color[0], color[1], color[2]);
      doc.setLineWidth(options.lineWidth ?? 0.7);
      let previous: { x: number; y: number } | null = null;
      points.forEach((point, index) => {
        const value = getter(point);
        if (value == null || !Number.isFinite(value)) {
          previous = null;
          return;
        }
        const current = { x: xAt(index), y: yAt(value) };
        if (previous) doc.line(previous.x, previous.y, current.x, current.y);
        if (options.dots) {
          fill(doc, color);
          doc.circle(current.x, current.y, 0.55, "F");
        }
        previous = current;
      });
    };
    drawSeries((point) => (point.invested > 0 ? point.invested : null), [148, 163, 184], {
      lineWidth: 0.6,
    });
    drawSeries((point) => point.marketValue, TEAL, { dots: true, lineWidth: 0.85 });

    // X labels.
    points.forEach((point, index) => {
      if (points.length > 8 && index % 2 === 1 && index !== points.length - 1) return;
      font(doc, 5.8, "normal", MUTED);
      doc.text(point.label, xAt(index), y0 + h - 3.2, { align: "center" });
    });

    // Legend.
    doc.setDrawColor(TEAL[0], TEAL[1], TEAL[2]);
    doc.setLineWidth(0.8);
    doc.line(x0 + 4, y0 + 4.6, x0 + 9, y0 + 4.6);
    font(doc, 6.2, "normal", INK);
    doc.text("Valor de mercado", x0 + 10.5, y0 + 5.6);
    doc.setDrawColor(148, 163, 184);
    doc.line(x0 + 39, y0 + 4.6, x0 + 44, y0 + 4.6);
    font(doc, 6.2, "normal", INK);
    doc.text("Custo investido", x0 + 45.5, y0 + 5.6);
    this.y += chartHeight + 4;
  }

  dividendBars(points: { label: string; total: number; month: string }[]): void {
    const { doc, report } = this;
    const chartHeight = 45;
    if (points.length === 0 || points.every((point) => !(point.total > 0))) {
      this.ensureSpace(16);
      this.paragraph("Sem proventos estimados/registrados no período de 12 meses.", {
        color: MUTED,
        gap: 3,
      });
      return;
    }
    this.ensureSpace(chartHeight + 6);
    const x0 = MARGIN;
    const y0 = this.y;
    const w = CONTENT_WIDTH;
    const h = chartHeight;
    fill(doc, SURFACE);
    stroke(doc, LINE);
    doc.setLineWidth(0.2);
    doc.roundedRect(x0, y0, w, h, 2, 2, "FD");
    const padLeft = 16;
    const padRight = 4;
    const padTop = 6;
    const padBottom = 9;
    const plotX = x0 + padLeft;
    const plotY = y0 + padTop;
    const plotW = w - padLeft - padRight;
    const plotH = h - padTop - padBottom;
    const maxValue = Math.max(...points.map((point) => point.total), 1);
    const slot = plotW / points.length;
    const barWidth = Math.max(2.2, Math.min(8, slot * 0.58));
    stroke(doc, LINE);
    doc.setLineWidth(0.12);
    for (let i = 0; i <= 2; i++) {
      const value = (maxValue * i) / 2;
      const y = plotY + plotH - (value / maxValue) * plotH;
      doc.line(plotX, y, plotX + plotW, y);
      font(doc, 5.5, "normal", MUTED);
      doc.text(formatCompactBRL(value), plotX - 1.5, y + 1.7, { align: "right" });
    }
    points.forEach((point, index) => {
      const barHeight = (point.total / maxValue) * plotH;
      const x = plotX + index * slot + (slot - barWidth) / 2;
      const y = plotY + plotH - barHeight;
      const color = point.month === report.referenceMonth ? TEAL : [94, 172, 173];
      fill(doc, color as RGB);
      doc.rect(x, y, barWidth, Math.max(0.4, barHeight), "F");
      if (points.length <= 12 || index % 2 === 0) {
        font(doc, 5.2, "normal", MUTED);
        doc.text(point.label, plotX + index * slot + slot / 2, y0 + h - 3, {
          align: "center",
        });
      }
    });
    this.y += chartHeight + 4;
  }

  progressBar(progressPct: number, label: string): void {
    this.ensureSpace(14);
    const { doc } = this;
    const width = CONTENT_WIDTH;
    const height = 4.2;
    fill(doc, [226, 232, 240]);
    doc.roundedRect(MARGIN, this.y, width, height, 2, 2, "F");
    const filled = (Math.max(0, Math.min(100, progressPct)) / 100) * width;
    if (filled > 0.4) {
      fill(doc, TEAL);
      doc.roundedRect(MARGIN, this.y, filled, height, 2, 2, "F");
    }
    this.y += height + 3;
    font(doc, 8, "bold", INK);
    doc.text(label, MARGIN, this.y);
    this.y += 5;
  }

  finish(): number {
    const { doc, report } = this;
    const pages = doc.getNumberOfPages();
    for (let i = 1; i <= pages; i++) {
      doc.setPage(i);
      stroke(doc, LINE);
      doc.setLineWidth(0.2);
      doc.line(MARGIN, FOOTER_Y - 4, PAGE_WIDTH - MARGIN, FOOTER_Y - 4);
      font(doc, 6.6, "normal", MUTED);
      doc.text(
        `TrackFii · Relatório mensal ${report.monthShortLabel} · uso informativo, não é recomendação de investimento.`,
        MARGIN,
        FOOTER_Y,
      );
      doc.text(`Página ${i} de ${pages}`, PAGE_WIDTH - MARGIN, FOOTER_Y, { align: "right" });
    }
    return pages;
  }
}

function positionRows(report: MonthlyReport): string[][] {
  return report.positions.map((position) => [
    position.ticker,
    position.segment,
    position.quantity.toLocaleString("pt-BR", { maximumFractionDigits: 2 }),
    money(position.avgPrice),
    money(position.price),
    money(position.marketValue),
    formatPctValue((report.patrimony.value > 0 ? position.marketValue / report.patrimony.value : 0) * 100, 1),
    `${money(position.totalGain)} (${signedPct(position.totalGainPct)})`,
  ]);
}

function movementRows(movements: ReportMovement[]): string[][] {
  return movements.map((movement) => [
    movement.date.split("-").reverse().join("/"),
    movement.ticker,
    movement.kind === "buy" ? "Compra" : "Venda",
    movement.quantity.toLocaleString("pt-BR", { maximumFractionDigits: 2 }),
    money(movement.price),
    money(movement.fees),
    money(movement.total),
  ]);
}

function goalStatus(report: MonthlyReport): string {
  if (report.goal.target <= 0) return "Sem meta configurada";
  if (report.goal.met) return "Meta atingida";
  return "Em andamento";
}

export interface MonthlyReportPdfResult {
  blob: Blob;
  filename: string;
  pageCount: number;
}

export async function buildMonthlyReportPdf(
  report: MonthlyReport,
): Promise<MonthlyReportPdfResult> {
  const { jsPDF: JsPDF } = await import("jspdf");
  const doc = new JsPDF({
    unit: "mm",
    format: "a4",
    orientation: "portrait",
    compress: true,
  });
  const pdf = new ReportPdf(doc, report);
  pdf.drawFirstPageHeader();

  // KPI cards: four headline numbers on the first page.
  pdf.kpiCards([
    {
      label: "Patrimônio atual",
      value: money(report.patrimony.value),
      hint: `${report.patrimony.positionsCount} ${report.patrimony.positionsCount === 1 ? "fundo" : "fundos"} · investido ${money(report.patrimony.invested)}`,
    },
    {
      label: "Retorno total (com proventos)",
      value: `${money(report.patrimony.totalReturn)} · ${signedPct(report.patrimony.totalReturnPct)}`,
      hint: `inclui ${money(report.patrimony.dividendsReceived)} em proventos`,
    },
    {
      label: "Renda mensal estimada",
      value: money(report.dividends.monthlyAverage3m),
      hint: `média 3 meses · DY 12m ${pct(report.performance.dy12m)}`,
    },
    {
      label: "Meta de renda",
      value:
        report.goal.target > 0 ? formatPctValue(report.goal.progressPct, 1) : "Sem meta",
      hint:
        report.goal.target > 0
          ? `${money(report.goal.estimatedMonthlyIncome)} de ${money(report.goal.target)}/mês`
          : "Configure a meta em Metas e alertas",
    },
  ]);

  pdf.sectionTitle("Resumo executivo");
  pdf.bullets(report.highlights);

  // 1. Patrimony and performance.
  pdf.sectionTitle("1. Patrimônio e rentabilidade", 55);
  pdf.statGrid([
    { label: "Valor de mercado", value: money(report.patrimony.value) },
    { label: "Custo investido", value: money(report.patrimony.invested) },
    {
      label: "Resultado não realizado",
      value: `${money(report.patrimony.unrealizedGain)} (${signedPct(report.patrimony.unrealizedPct)})`,
      color: report.patrimony.unrealizedGain >= 0 ? GAIN : LOSS,
    },
    {
      label: "Retorno total (com proventos)",
      value: `${money(report.patrimony.totalReturn)} (${signedPct(report.patrimony.totalReturnPct)})`,
      color: report.patrimony.totalReturn >= 0 ? GAIN : LOSS,
    },
    {
      label: `Variação em ${report.monthShortLabel}`,
      value: report.performance.monthReturn
        ? `${money(report.performance.monthReturn.change)} (${signedPct(report.performance.monthReturn.pct)})`
        : "Sem fechamento comparável",
      color:
        report.performance.monthReturn && report.performance.monthReturn.change < 0 ? LOSS : GAIN,
    },
    {
      label: "Retorno em 12 meses (fechamentos)",
      value: report.performance.trailing12m.change != null
        ? `${money(report.performance.trailing12m.change)} (${signedPct(report.performance.trailing12m.pct)})`
        : "Sem histórico suficiente",
    },
    { label: "Dividend yield 12m", value: pct(report.performance.dy12m) },
    { label: "Yield on cost", value: pct(report.performance.yieldOnCost) },
  ]);
  pdf.historyChart(report.performance.history);
  const missingMonths = report.performance.history.filter(
    (point) => point.marketValue != null && point.covered < point.total,
  );
  if (missingMonths.length > 0) {
    pdf.paragraph(
      `Observação: em ${missingMonths.length} mês(es) algum fundo ficou sem fechamento mensal e não entrou na linha de valor de mercado; o custo investido continua calculado pelas transações.`,
      { size: 7.4, color: MUTED, gap: 3 },
    );
  }

  pdf.paragraph("Posições atuais", { size: 9.5, gap: 0 });
  pdf.table(
    [
      { header: "Fundo", width: 17 },
      { header: "Segmento", width: 43 },
      { header: "Cotas", width: 15, align: "right" },
      { header: "Preço médio", width: 20, align: "right" },
      { header: "Cotação", width: 19, align: "right" },
      { header: "Valor", width: 23, align: "right" },
      { header: "Peso", width: 12, align: "right" },
      { header: "Retorno total", width: 33, align: "right" },
    ],
    positionRows(report),
    { emptyText: "Nenhuma posição cadastrada.", fontSize: 7.1, rowHeight: 6 },
  );

  // 2. Dividends.
  pdf.sectionTitle("2. Dividendos", 70);
  pdf.statGrid([
    { label: `Proventos em ${report.monthShortLabel}`, value: money(report.dividends.monthTotal) },
    { label: "Proventos nos últimos 12 meses", value: money(report.dividends.last12mTotal) },
    { label: "Média mensal (3 meses)", value: money(report.dividends.monthlyAverage3m) },
    { label: "Yield on cost 12m", value: pct(report.dividends.yieldOnCost) },
  ]);
  pdf.paragraph(`Fonte: ${report.dividends.sourceLabel}.`, { size: 7.8, color: MUTED, gap: 2 });
  if (report.dividends.registeredMonthCount > 0) {
    pdf.paragraph(
      `Proventos registrados manualmente em ${report.monthShortLabel}: ${money(report.dividends.registeredMonthTotal)} em ${report.dividends.registeredMonthCount} lançamento(s).`,
      { size: 7.8, color: MUTED, gap: 2 },
    );
  }
  pdf.dividendBars(report.dividends.series);

  // 3. Movements.
  pdf.sectionTitle("3. Movimentações do mês", 40);
  pdf.statGrid([
    {
      label: `Compras em ${report.monthShortLabel}`,
      value: `${report.movements.buys.length} · ${money(report.movements.buysTotal)}`,
    },
    {
      label: `Vendas em ${report.monthShortLabel}`,
      value: `${report.movements.sells.length} · ${money(report.movements.sellsTotal)}`,
    },
    {
      label: "Aportes líquidos no mês",
      value: money(report.movements.netContributions),
      color: report.movements.netContributions < 0 ? LOSS : INK,
    },
    { label: "Total de movimentações", value: String(report.movements.count) },
  ]);
  pdf.table(
    [
      { header: "Data", width: 20 },
      { header: "Fundo", width: 22 },
      { header: "Tipo", width: 24 },
      { header: "Cotas", width: 22, align: "right" },
      { header: "Preço", width: 26, align: "right" },
      { header: "Taxas", width: 22, align: "right" },
      { header: "Valor líquido", width: 46, align: "right" },
    ],
    movementRows(report.movements.items),
    {
      emptyText: `Nenhuma compra ou venda registrada em ${report.monthLabel}.`,
      fontSize: 7.3,
      rowHeight: 6,
    },
  );

  // 4. Risks.
  pdf.sectionTitle("4. Riscos, concentração e alertas", 50);
  if (report.risks.flags.length > 0) {
    const colorFor = (level: string): RGB =>
      level === "high" ? LOSS : level === "medium" ? AMBER : MUTED;
    const { doc } = pdf;
    for (const flag of report.risks.flags) {
      const size = 8.4;
      const lineHeight = size * 0.46;
      font(doc, size, "normal", INK);
      const lines = doc.splitTextToSize(flag.message, CONTENT_WIDTH - 4.2) as string[];
      pdf.ensureSpace(lines.length * lineHeight + 2);
      fill(doc, colorFor(flag.level));
      doc.circle(MARGIN + 1, pdf.y - 0.9, 0.55, "F");
      for (const line of lines) {
        doc.text(line, MARGIN + 4.2, pdf.y);
        pdf.y += lineHeight;
      }
      pdf.y += 1.4;
    }
    pdf.y += 1;
  } else {
    pdf.paragraph(
      "Nenhum dos critérios automáticos (concentração por segmento, maior posição, diversificação, qualidade das cotações e alertas) foi acionado.",
      { size: 8.4, gap: 3 },
    );
  }
  pdf.paragraph("Concentração por segmento", { size: 9.2, gap: 0 });
  pdf.table(
    [
      { header: "Segmento", width: 94 },
      { header: "Valor", width: 36, align: "right" },
      { header: "Peso", width: 26, align: "right" },
      { header: "Fundos", width: 26, align: "right" },
    ],
    report.risks.concentration.map((entry) => [
      entry.segment,
      money(entry.value),
      formatPctValue(entry.pct, 1),
      String(entry.funds),
    ]),
    { emptyText: "Sem segmentos para analisar.", fontSize: 7.6, rowHeight: 6 },
  );
  const quality = report.risks.priceQuality;
  pdf.paragraph(
    `Qualidade das cotações: ${quality.realtime} em tempo real, ${quality.delayed} atrasadas, ${quality.manual} manuais e ${quality.cost} a custo médio. Alertas ativos: ${report.risks.activeAlertsCount}.`,
    { size: 8, color: MUTED, gap: 2 },
  );
  if (report.risks.quotesWarning) {
    pdf.paragraph(`Aviso de cotações: ${report.risks.quotesWarning}`, {
      size: 7.8,
      color: AMBER,
      gap: 2,
    });
  }
  if (report.risks.triggeredAlerts.length > 0) {
    pdf.paragraph("Alertas disparados no momento da geração", { size: 9, gap: 0 });
    pdf.bullets(
      report.risks.triggeredAlerts.map((alert) =>
        alert.current
          ? `${alert.ticker}: ${alert.description} — ${alert.current}`
          : `${alert.ticker}: ${alert.description}`,
      ),
      { size: 7.8 },
    );
  }

  // 5. Goal evolution.
  pdf.sectionTitle("5. Meta de renda e evolução", 60);
  pdf.progressBar(
    report.goal.progressPct,
    report.goal.target > 0
      ? `${formatPctValue(report.goal.progressPct, 1)} da meta de ${money(report.goal.target)}/mês · ${goalStatus(report)}`
      : "Nenhuma meta de renda mensal configurada",
  );
  pdf.statGrid([
    { label: "Meta mensal", value: money(report.goal.target) },
    { label: "Renda mensal estimada", value: money(report.goal.estimatedMonthlyIncome) },
    {
      label: "Falta por mês",
      value: report.goal.met ? "Meta atingida" : money(report.goal.gapPerMonth),
      color: report.goal.met ? GAIN : INK,
    },
    {
      label: "Capital adicional estimado",
      value:
        report.goal.capitalNeeded == null
          ? "Indisponível"
          : money(report.goal.capitalNeeded),
    },
  ]);
  if (report.goal.trend) {
    const trend = report.goal.trend;
    pdf.paragraph(
      trend.changePct != null
        ? `Tendência da renda: média dos últimos 3 meses completos de ${money(trend.currentAvg)}/mês, contra ${money(trend.previousAvg)}/mês nos 3 meses anteriores (${signedPct(trend.changePct / 100)}).`
        : `Tendência da renda: média dos últimos 3 meses completos de ${money(trend.currentAvg)}/mês; ainda não há base anterior suficiente para comparar.`,
      { size: 8, color: MUTED, gap: 3 },
    );
  }
  pdf.paragraph("Evolução da renda estimada (últimos 6 meses)", { size: 9, gap: 0 });
  pdf.table(
    [
      { header: "Mês", width: 50 },
      { header: "Renda estimada", width: 66, align: "right" },
      { header: "% da meta atual", width: 66, align: "right" },
    ],
    report.goal.evolution.map((point) => [
      point.label,
      money(point.income),
      report.goal.target > 0 ? formatPctValue(point.progressPct, 1) : "—",
    ]),
    { emptyText: "Sem série de renda disponível.", fontSize: 7.8, rowHeight: 6.2 },
  );

  // Method and disclaimers.
  pdf.sectionTitle("Metodologia e avisos", 36);
  pdf.bullets(report.notes, { size: 7.6, color: MUTED });

  const pageCount = pdf.finish();
  const blob = doc.output("blob");
  return { blob, filename: report.filename, pageCount };
}
