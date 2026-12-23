// Pure parsers for public FII pages (Fundamentus HTML, B3 Fundos.NET JSON). No I/O — covered by fundamentus.test.ts.

export interface MarketRow {
  ticker: string;
  segment: string | null;
  price: number | null;
  ffoYield: number | null;
  dy: number | null;
  pvp: number | null;
  marketValue: number | null;
  liquidity: number | null;
  properties: number | null;
  capRate: number | null;
  vacancy: number | null;
}

export interface FiiDetail {
  ticker: string;
  name: string | null;
  segment: string | null;
  mandate: string | null;
  management: string | null;
  price: number | null;
  lastQuoteDate: string | null;
  min52w: number | null;
  max52w: number | null;
  avgVolume2m: number | null;
  marketValue: number | null;
  shares: number | null;
  ffoYield: number | null;
  dy: number | null;
  dividendPerShare12m: number | null;
  pvp: number | null;
  bookValuePerShare: number | null;
  netEquity: number | null;
  properties: number | null;
  vacancy: number | null;
  capRate: number | null;
  changeDay: number | null;
  change12m: number | null;
}

export interface DividendEvent {
  comDate: string | null; // YYYY-MM-DD
  payDate: string | null; // YYYY-MM-DD
  kind: string;
  value: number;
}

export interface FactItem {
  id: string;
  date: string; // ISO-like YYYY-MM-DDTHH:mm
  kind: string;
  fund: string | null;
  url: string;
}

/** Decode ISO-8859-1 bytes (Fundamentus pages) without relying on TextDecoder encodings. */
export function decodeLatin1(bytes: Uint8Array): string {
  let out = "";
  const CHUNK = 8192;
  for (let i = 0; i < bytes.length; i += CHUNK) {
    out += String.fromCharCode(...bytes.subarray(i, i + CHUNK));
  }
  return out;
}

/** "1.234,56" → 1234.56, "18,71%" → 18.71, "" / "-" → null. */
export function parseBRNumber(raw: string | null | undefined): number | null {
  if (raw == null) return null;
  const s = raw.replace(/&nbsp;/g, " ").replace(/[%\sR$]/g, "").replace(/\./g, "").replace(",", ".");
  if (s === "" || s === "-") return null;
  const n = Number(s);
  return Number.isFinite(n) ? n : null;
}

/** "20/08/2026" (optionally with time) → "2026-08-20" (+ "T08:46"). */
export function parseBRDate(raw: string | null | undefined): string | null {
  if (!raw) return null;
  const m = raw.replace(/&nbsp;/g, " ").match(/(\d{2})\/(\d{2})\/(\d{4})(?:\s+(\d{2}:\d{2}))?/);
  if (!m) return null;
  return `${m[3]}-${m[2]}-${m[1]}${m[4] ? `T${m[4]}` : ""}`;
}

function stripTags(s: string): string {
  return s
    .replace(/<[^>]+>/g, "")
    .replace(/&nbsp;/g, " ")
    .replace(/&amp;/g, "&")
    .trim();
}

function tableRows(html: string): string[][] {
  const rows = html.match(/<tr[^>]*>[\s\S]*?<\/tr>/g) ?? [];
  return rows.map((r) => (r.match(/<td[^>]*>[\s\S]*?<\/td>/g) ?? []).map((c) => c));
}

const TICKER_RE = /^[A-Z]{4}\d{1,2}[A-Z]?$/;

/** Fundamentus "fii_resultado.php" table → one row per FII. */
export function parseMarketTable(html: string): MarketRow[] {
  const out: MarketRow[] = [];
  for (const cells of tableRows(html)) {
    if (cells.length < 13) continue;
    const c = cells.map(stripTags);
    const ticker = (c[0] ?? "").toUpperCase();
    if (!TICKER_RE.test(ticker)) continue;
    out.push({
      ticker,
      segment: c[1] || null,
      price: parseBRNumber(c[2]),
      ffoYield: parseBRNumber(c[3]),
      dy: parseBRNumber(c[4]),
      pvp: parseBRNumber(c[5]),
      marketValue: parseBRNumber(c[6]),
      liquidity: parseBRNumber(c[7]),
      properties: parseBRNumber(c[8]),
      capRate: parseBRNumber(c[11]),
      vacancy: parseBRNumber(c[12]),
    });
  }
  return out;
}

/** Fundamentus "detalhes.php" → label/value pairs. */
export function parseDetail(ticker: string, html: string): FiiDetail {
  const tokens = html
    .replace(/<script[\s\S]*?<\/script>/g, "")
    .split(/<[^>]+>/)
    .map((t) => t.replace(/&nbsp;/g, " ").trim())
    .filter((t) => t !== "" && t !== "?");
  const get = (label: string): string | null => {
    const i = tokens.indexOf(label);
    if (i < 0) return null;
    const v = tokens[i + 1];
    return v == null ? null : v;
  };
  const num = (label: string) => parseBRNumber(get(label));
  const text = (label: string, nextLabel: string) => {
    const v = get(label);
    return v && v !== nextLabel ? v : null;
  };
  return {
    ticker,
    name: text("Nome", "Data últ cot"),
    segment: text("Segmento", "Max 52 sem"),
    mandate: text("Mandato", "Min 52 sem"),
    management: text("Gestão", "Vol $ méd (2m)"),
    price: num("Cotação"),
    lastQuoteDate: parseBRDate(get("Data últ cot")),
    min52w: num("Min 52 sem"),
    max52w: num("Max 52 sem"),
    avgVolume2m: num("Vol $ méd (2m)"),
    marketValue: num("Valor de mercado"),
    shares: num("Nro. Cotas"),
    ffoYield: num("FFO Yield"),
    dy: num("Div. Yield"),
    dividendPerShare12m: num("Dividendo/cota"),
    pvp: num("P/VP"),
    bookValuePerShare: num("VP/Cota"),
    netEquity: num("Patrim Líquido"),
    properties: num("Qtd imóveis"),
    vacancy: num("Vacância Média"),
    capRate: num("Cap Rate"),
    changeDay: num("Dia"),
    change12m: num("12 meses"),
  };
}

/** Fundamentus "fii_proventos.php" table → newest first. */
export function parseDividends(html: string): DividendEvent[] {
  const out: DividendEvent[] = [];
  for (const cells of tableRows(html)) {
    if (cells.length < 4) continue;
    const c = cells.map(stripTags);
    const value = parseBRNumber(c[3]);
    if (value == null) continue;
    out.push({ comDate: parseBRDate(c[0]), kind: c[1] ?? "", payDate: parseBRDate(c[2]), value });
  }
  return out;
}

/** Fundamentus "fii_fatos_relevantes.php" table → documents with B3 links. */
export function parseFacts(html: string, fund: string | null): FactItem[] {
  const out: FactItem[] = [];
  for (const cells of tableRows(html)) {
    if (cells.length < 3) continue;
    const id = (cells[2] ?? "").match(/id=(\d+)/)?.[1];
    const date = parseBRDate(stripTags(cells[0] ?? ""));
    if (!id || !date) continue;
    out.push({ id, date, kind: stripTags(cells[1] ?? ""), fund, url: fnetDocUrl(id) });
  }
  return out;
}

export function fnetDocUrl(id: string | number): string {
  const clean = String(id).trim();
  if (!/^\d+$/.test(clean)) return "";
  return `https://fnet.bmfbovespa.com.br/fnet/publico/exibirDocumento?id=${clean}`;
}

interface FnetDoc {
  id: number;
  dataEntrega?: string;
  tipoDocumento?: string;
  categoriaDocumento?: string;
  nomePregao?: string;
  descricaoFundo?: string;
}

/** B3 Fundos.NET search JSON → fact items. */
export function parseFnet(json: { data?: FnetDoc[] }): FactItem[] {
  return (json.data ?? [])
    .map((d) => {
      const url = fnetDocUrl(d.id);
      return {
        id: String(d.id),
        date: parseBRDate(d.dataEntrega) ?? "",
        kind: (d.tipoDocumento?.trim() || d.categoriaDocumento?.trim() || "Fato relevante").trim(),
        fund: (d.nomePregao?.trim() || d.descricaoFundo?.trim() || null) as string | null,
        url,
      };
    })
    .filter((d) => d.date !== "" && d.url !== "");
}
