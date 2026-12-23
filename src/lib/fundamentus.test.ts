import { readFileSync } from "node:fs";
import { join } from "node:path";
import { describe, expect, it } from "vitest";
import {
  decodeLatin1,
  fnetDocUrl,
  parseBRNumber,
  parseDetail,
  parseDividends,
  parseFacts,
  parseFnet,
  parseMarketTable,
} from "./fundamentus";

const fx = (name: string) => decodeLatin1(new Uint8Array(readFileSync(join(__dirname, "__fixtures__", name))));

describe("parseBRNumber", () => {
  it("parses Brazilian formatted numbers and percents", () => {
    expect(parseBRNumber("1.234,56")).toBe(1234.56);
    expect(parseBRNumber("18,71%")).toBe(18.71);
    expect(parseBRNumber("")).toBeNull();
  });
});

describe("parsers", () => {
  it("reads the market table", () => {
    const rows = parseMarketTable(fx("fii_resultado.html"));
    expect(rows.length).toBe(3);
    const abcp = rows.find((r) => r.ticker === "ABCP11")!;
    expect(abcp.segment).toBe("Shoppings");
    expect(abcp.dy).toBe(10.75);
    expect(abcp.liquidity).toBe(78273);
    expect(abcp.pvp).toBe(0.59);
    expect(abcp.vacancy).toBe(4);
  });
  it("reads the detail page", () => {
    const d = parseDetail("KNRI11", fx("detalhes_KNRI11.html"));
    expect(d.name).toContain("KINEA");
    expect(d.segment).toBe("Multicategoria");
    expect(d.pvp).toBe(0.9);
    expect(d.shares).toBe(28204047);
    expect(d.vacancy).toBe(0.1);
    expect(d.mandate).toBeNull();
  });
  it("reads dividends and facts", () => {
    const divs = parseDividends(fx("proventos.html"));
    expect(divs[0]).toEqual({ comDate: "2026-10-30", kind: "Rendimento", payDate: "2026-11-16", value: 1.17 });
    const facts = parseFacts(fx("fatos.html"), "KNRI11");
    expect(facts[0]?.id).toBe("1297216");
    expect(facts[0]?.date).toBe("2026-08-20T08:46");
  });
  it("sanitizes B3 Fundos.NET document IDs before building external links", () => {
    expect(fnetDocUrl("12345")).toBe(
      "https://fnet.bmfbovespa.com.br/fnet/publico/exibirDocumento?id=12345",
    );
    expect(fnetDocUrl("123&evil=1")).toBe("");
    const parsed = parseFnet({
      data: [
        { id: 999, dataEntrega: "20/08/2026 08:46", tipoDocumento: "Fato Relevante" },
        {
          id: "bad&x=1" as unknown as number,
          dataEntrega: "20/08/2026 08:46",
          tipoDocumento: "Inválido",
        },
      ],
    });
    expect(parsed).toHaveLength(1);
    expect(parsed[0]?.id).toBe("999");
  });
});
