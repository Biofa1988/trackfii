import { useState, type ChangeEvent, type ReactNode } from "react";
import { useMutation, useQueryClient } from "@tanstack/react-query";
import { useServerFn } from "@tanstack/react-start";
import { FileSpreadsheet, Upload } from "lucide-react";
import { toast } from "sonner";
import { supabase } from "@/integrations/supabase/client";
import { currentUserId } from "@/lib/queries";
import { getMarket } from "@/lib/market.functions";
import {
  buildPositionSync,
  parseB3Sheets,
  parseCsvRows,
  planSegmentFixes,
  resolveImportSegments,
  splitNewTrades,
  type B3Cell,
  type B3ParseResult,
  type B3Sheet,
  type B3Trade,
} from "@/lib/b3-import";
import { formatBRL, formatDate, formatNumber, todayISO } from "@/lib/format";
import { validateTrade } from "@/lib/validation";
import { Button } from "@/components/ui/button";
import {
  Dialog,
  DialogContent,
  DialogHeader,
  DialogTitle,
  DialogTrigger,
} from "@/components/ui/dialog";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";

function SummaryItem({
  label,
  value,
  tone,
}: {
  label: string;
  value: ReactNode;
  tone?: "gain" | "loss" | "warning";
}) {
  return (
    <div className="rounded-lg bg-background/60 px-3 py-2">
      <p className="text-[10px] font-semibold uppercase tracking-wider text-muted-foreground">
        {label}
      </p>
      <p
        className={`num mt-0.5 text-sm font-semibold ${tone === "gain" ? "text-gain" : tone === "loss" ? "text-loss" : tone === "warning" ? "text-warning" : ""}`}
      >
        {value}
      </p>
    </div>
  );
}

/** Reads a B3 workbook (Posição or Movimentação) in the browser; the xlsx parser is loaded on demand. */
const MAX_IMPORT_FILE_BYTES = 20 * 1024 * 1024;

async function readSheets(file: File): Promise<B3Sheet[]> {
  if (file.size > MAX_IMPORT_FILE_BYTES) {
    throw new Error("O arquivo excede o limite de 20 MB.");
  }
  const name = file.name.toLowerCase();
  if (name.endsWith(".csv") || name.endsWith(".txt")) {
    return [{ name: file.name, rows: parseCsvRows(await file.text()) }];
  }
  const mod = await import("read-excel-file/browser");
  const raw = (await mod.default(file)) as unknown;
  if (!Array.isArray(raw) || raw.length === 0) return [];
  // v9 returns one entry per sheet ({ sheet, data }); older versions return the first sheet's rows.
  if (Array.isArray(raw[0])) return [{ name: file.name, rows: raw as B3Cell[][] }];
  return (raw as { sheet?: string; data?: B3Cell[][] }[])
    .filter((s) => Array.isArray(s.data))
    .map((s) => ({ name: s.sheet, rows: s.data ?? [] }));
}

export function ImportB3Dialog({
  trigger,
  positions,
  transactions,
}: {
  trigger: ReactNode;
  positions: { ticker: string; quantity: number; segment?: string }[];
  transactions: B3Trade[];
}) {
  const qc = useQueryClient();
  const fetchMarket = useServerFn(getMarket);
  const [open, setOpen] = useState(false);
  const [fileName, setFileName] = useState("");
  const [parsed, setParsed] = useState<B3ParseResult | null>(null);
  const [segments, setSegments] = useState<Record<string, string>>({});
  const [reading, setReading] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const tradeSplit =
    parsed?.format === "trades" ? splitNewTrades(parsed.trades, transactions) : null;
  const sync =
    parsed?.format === "position"
      ? buildPositionSync(parsed.positions, positions, parsed.referenceDate)
      : null;
  const inserts = tradeSplit?.fresh ?? sync?.inserts ?? [];
  const total = inserts.reduce((s, t) => s + t.quantity * t.price, 0);
  const segmentFixes = planSegmentFixes(positions, segments);

  const mutation = useMutation({
    mutationFn: async () => {
      if (inserts.length === 0 && segmentFixes.length === 0)
        throw new Error("Nenhuma operação nova para importar");
      const today = todayISO();
      const invalid = inserts
        .map((row) => ({
          row,
          result: validateTrade(
            {
              ticker: row.ticker,
              kind: row.kind,
              quantity: Number(row.quantity),
              price: Number(row.price),
              fees: Number(row.fees),
              trade_date: row.trade_date,
            },
            { today },
          ),
        }))
        .filter(({ result }) => !result.ok);
      if (invalid.length > 0) {
        const sample = invalid
          .slice(0, 3)
          .map(({ row, result }) => `${row.ticker}: ${result.errors[0]}`)
          .join(" · ");
        throw new Error(`${invalid.length} linha(s) inválida(s) na planilha. ${sample}`);
      }
      const userId = await currentUserId();

      const held = new Set(positions.map((p) => p.ticker));
      const newTickers = Array.from(new Set(inserts.map((t) => t.ticker))).filter(
        (t) => !held.has(t),
      );
      if (newTickers.length > 0) {
        const { error: assetError } = await supabase.from("assets").upsert(
          newTickers.map((ticker) => ({
            user_id: userId,
            ticker,
            segment: segments[ticker] ?? "Outros",
          })),
          { onConflict: "user_id,ticker", ignoreDuplicates: true },
        );
        if (assetError) throw assetError;
      }

      // Heal funds imported before type detection existed (still "Outros" or with an old label).
      if (segmentFixes.length > 0) {
        for (const fix of segmentFixes) {
          const { error: fixError } = await supabase
            .from("assets")
            .update({ segment: fix.segment })
            .eq("user_id", userId)
            .eq("ticker", fix.ticker);
          if (fixError) throw fixError;
        }
      }

      const rows = inserts.map((t) => ({
        user_id: userId,
        ticker: t.ticker,
        kind: t.kind,
        quantity: t.quantity,
        price: t.price,
        fees: t.fees,
        trade_date: t.trade_date,
      }));
      for (let i = 0; i < rows.length; i += 500) {
        const { error: insertError } = await supabase
          .from("transactions")
          .insert(rows.slice(i, i + 500));
        if (insertError) throw insertError;
      }
      return { inserted: inserts.length, fixed: segmentFixes.length };
    },
    onSuccess: ({ inserted, fixed }) => {
      const parts: string[] = [];
      if (inserted > 0) {
        parts.push(
          parsed?.format === "position"
            ? `${inserted} posição(ões) ajustada(s)`
            : `${inserted} operação(ões) importada(s)`,
        );
      }
      if (fixed > 0) parts.push(`${fixed} tipo(s) identificado(s)`);
      toast.success(parts.join(" · ") || "Importação concluída");
      qc.invalidateQueries({ queryKey: ["transactions"] });
      qc.invalidateQueries({ queryKey: ["assets"] });
      reset();
      setOpen(false);
    },
    onError: (e: Error) => toast.error(e.message),
  });

  function reset() {
    setFileName("");
    setParsed(null);
    setSegments({});
    setError(null);
    setReading(false);
  }

  function onOpenChange(next: boolean) {
    setOpen(next);
    if (!next) reset();
  }

  async function onFile(e: ChangeEvent<HTMLInputElement>) {
    const file = e.target.files?.[0];
    e.target.value = "";
    if (!file) return;
    reset();
    setFileName(file.name);
    setReading(true);
    try {
      const sheets = await readSheets(file);
      if (sheets.length === 0)
        throw new Error("Planilha vazia ou em um formato que não consegui abrir.");
      let result = parseB3Sheets(sheets, { fileName: file.name, today: todayISO() });
      let marketRows: { ticker: string; segment: string | null }[] = [];

      try {
        const market = await fetchMarket();
        marketRows = market.rows.map((r) => ({ ticker: r.ticker, segment: r.segment }));
        // The trade history may include stocks and units: keep only codes that exist in the FII list.
        if (result.format === "trades" && marketRows.length > 0) {
          const known = new Set(marketRows.map((r) => r.ticker));
          result = parseB3Sheets(sheets, {
            fileName: file.name,
            today: todayISO(),
            knownFiiTickers: known,
          });
        }
      } catch (marketError) {
        console.error("market list unavailable for import", marketError);
      }

      if (result.format === "unknown")
        throw new Error(result.issues[0] ?? "Layout não reconhecido.");
      if (result.format === "trades" && result.trades.length === 0)
        throw new Error("Nenhuma negociação de FII encontrada na planilha.");
      if (result.format === "position" && result.positions.length === 0)
        throw new Error("Nenhuma posição de FII encontrada na planilha.");
      setParsed(result);
      setSegments(resolveImportSegments(result, marketRows));
    } catch (err) {
      setParsed(null);
      setSegments({});
      setError(err instanceof Error ? err.message : "Não consegui ler o arquivo.");
    } finally {
      setReading(false);
    }
  }

  const preview = inserts.slice(0, 8);
  const kindLabel = parsed?.format === "position" ? "posição" : "operação";
  const segmentOf = (ticker: string) =>
    positions.find((p) => p.ticker === ticker)?.segment ?? segments[ticker] ?? "Outros";

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogTrigger asChild>{trigger}</DialogTrigger>
      <DialogContent className="max-h-[92vh] max-w-2xl overflow-y-auto">
        <DialogHeader>
          <DialogTitle className="flex items-center gap-2">
            <FileSpreadsheet className="size-4 text-primary" /> Importar da B3
          </DialogTitle>
        </DialogHeader>

        <div className="grid gap-4">
          <p className="text-sm text-muted-foreground">
            Baixe a planilha em <strong>Área do Investidor → Posição</strong> (foto da carteira) ou{" "}
            <strong>Movimentação → Negociação</strong> (histórico completo, com preço de compra).
            Aceita <strong>.xlsx</strong> e <strong>.csv</strong>.
          </p>

          <div className="grid gap-2">
            <Label htmlFor="b3-file">Arquivo da B3</Label>
            <Input
              id="b3-file"
              type="file"
              accept=".xlsx,.csv,text/csv"
              onChange={onFile}
              disabled={reading || mutation.isPending}
            />
            {reading && <p className="text-xs text-muted-foreground">Lendo {fileName}…</p>}
          </div>

          {error && (
            <p className="rounded-lg border border-loss/30 bg-loss/10 p-3 text-sm text-loss">
              {error}
            </p>
          )}

          {parsed && (
            <>
              <div className="rounded-xl border border-border p-4">
                <p className="text-sm font-semibold">
                  {parsed.format === "position"
                    ? "Posição da carteira"
                    : "Histórico de negociações"}
                  <span className="ml-2 text-xs font-normal text-muted-foreground">
                    {parsed.sheet ?? fileName}
                  </span>
                </p>
                <div className="mt-3 grid grid-cols-2 gap-2 md:grid-cols-4">
                  {parsed.format === "position" ? (
                    <>
                      <SummaryItem
                        label="Novas compras"
                        value={sync?.inserts.length ?? 0}
                        tone="gain"
                      />
                      <SummaryItem label="Já iguais" value={sync?.unchanged.length ?? 0} />
                      <SummaryItem
                        label="Ajustes"
                        value={sync?.increased.length ?? 0}
                        tone="warning"
                      />
                      <SummaryItem label="Total" value={formatBRL(total)} />
                    </>
                  ) : (
                    <>
                      <SummaryItem
                        label="Novas"
                        value={tradeSplit?.fresh.length ?? 0}
                        tone="gain"
                      />
                      <SummaryItem label="Já cadastradas" value={tradeSplit?.duplicates ?? 0} />
                      <SummaryItem
                        label="Fundos"
                        value={new Set(parsed.trades.map((t) => t.ticker)).size}
                      />
                      <SummaryItem label="Total" value={formatBRL(total)} />
                    </>
                  )}
                </div>
                {parsed.format === "position" && (
                  <p className="mt-3 text-xs text-muted-foreground">
                    A posição traz a quantidade e o preço de fechamento de{" "}
                    {formatDate(parsed.referenceDate)}, mas não o seu preço médio. Para as cotas que
                    faltarem na carteira, usamos esse preço como custo inicial; as posições já
                    iguais não são duplicadas. Se você também tem o histórico de negociações,
                    prefira importá-lo: as compras criadas aqui não são reconhecidas como duplicadas
                    pelo histórico depois.
                  </p>
                )}
                {parsed.format === "trades" && (
                  <p className="mt-3 text-xs text-muted-foreground">
                    Importa o histórico com data e preço de compra/venda e ignora o que já está
                    cadastrado. Assim o preço médio e o resultado ficam corretos.
                  </p>
                )}
                <p className="mt-2 text-xs text-muted-foreground">
                  O tipo de cada fundo (Logística, Shoppings, Papel, Fundo de fundos, Agro…) é
                  identificado pela descrição do arquivo e pelos dados de mercado. Fundos que já
                  estão na carteira mantêm o tipo que você escolheu.
                </p>
              </div>

              {sync && sync.shrinks.length > 0 && (
                <p className="rounded-lg border border-warning/30 bg-warning/10 p-3 text-xs">
                  Você tem mais cotas no app do que na B3 em{" "}
                  {sync.shrinks
                    .map(
                      (s) => `${s.ticker} (${formatNumber(s.current)} → ${formatNumber(s.target)})`,
                    )
                    .join(", ")}
                  . Esses fundos não serão alterados; revise manualmente.
                </p>
              )}
              {sync && sync.absent.length > 0 && (
                <p className="rounded-lg border border-warning/30 bg-warning/10 p-3 text-xs">
                  Na sua carteira mas fora da planilha: {sync.absent.join(", ")}. Se já vendeu,
                  remova essas operações na aba Operações.
                </p>
              )}
              {parsed.ignoredAssets.length > 0 && (
                <p className="text-xs text-muted-foreground">
                  Ignorados por não serem FIIs: {parsed.ignoredAssets.slice(0, 12).join(", ")}
                  {parsed.ignoredAssets.length > 12 ? "…" : ""}.
                </p>
              )}
              {parsed.issues.length > 0 && (
                <p className="text-xs text-warning">{parsed.issues.join(" ")}</p>
              )}

              {preview.length > 0 && (
                <div className="overflow-hidden rounded-xl border border-border">
                  <table className="w-full text-sm">
                    <thead className="bg-muted/40 text-left text-[10px] uppercase tracking-wider text-muted-foreground">
                      <tr>
                        <th className="px-3 py-2">Fundo</th>
                        <th className="px-3 py-2">Tipo</th>
                        <th className="px-3 py-2">
                          {parsed.format === "position" ? "Preço de fechamento" : "Data"}
                        </th>
                        <th className="px-3 py-2 text-right">Cotas</th>
                        <th className="px-3 py-2 text-right">Valor</th>
                      </tr>
                    </thead>
                    <tbody className="divide-y divide-border">
                      {preview.map((t) => (
                        <tr key={`${t.ticker}|${t.trade_date}|${t.price}`}>
                          <td className="px-3 py-2 font-semibold">
                            {t.ticker}
                            {parsed.format === "trades" && (
                              <span
                                className={`ml-2 text-[10px] font-bold uppercase ${t.kind === "buy" ? "text-gain" : "text-loss"}`}
                              >
                                {t.kind === "buy" ? "compra" : "venda"}
                              </span>
                            )}
                          </td>
                          <td className="px-3 py-2">
                            <span className="rounded bg-muted px-1.5 py-0.5 text-[10px] font-medium text-muted-foreground">
                              {segmentOf(t.ticker)}
                            </span>
                          </td>
                          <td className="num px-3 py-2 text-muted-foreground">
                            {parsed.format === "position"
                              ? formatBRL(t.price)
                              : formatDate(t.trade_date)}
                          </td>
                          <td className="num px-3 py-2 text-right">{formatNumber(t.quantity)}</td>
                          <td className="num px-3 py-2 text-right">
                            {formatBRL(t.quantity * t.price)}
                          </td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                  {inserts.length > preview.length && (
                    <p className="px-3 py-2 text-xs text-muted-foreground">
                      + {inserts.length - preview.length} {kindLabel}(ões)…
                    </p>
                  )}
                </div>
              )}

              {segmentFixes.length > 0 && (
                <p className="rounded-lg border border-warning/30 bg-warning/10 p-3 text-xs">
                  {segmentFixes.length} fundo(s) que já estão na carteira ainda aparecem como
                  “Outros”. Vou reclassificar:{" "}
                  {segmentFixes
                    .slice(0, 6)
                    .map((f) => `${f.ticker} (${f.segment})`)
                    .join(", ")}
                  {segmentFixes.length > 6 ? "…" : ""}.
                </p>
              )}

              <Button
                variant="hero"
                size="lg"
                onClick={() => mutation.mutate()}
                disabled={(inserts.length === 0 && segmentFixes.length === 0) || mutation.isPending}
              >
                <Upload />
                {mutation.isPending
                  ? "Importando…"
                  : inserts.length > 0 && segmentFixes.length > 0
                    ? `Importar ${inserts.length} ${kindLabel}(ões) e corrigir ${segmentFixes.length} tipo(s)`
                    : inserts.length > 0
                      ? `Importar ${inserts.length} ${kindLabel}(ões)`
                      : segmentFixes.length > 0
                        ? `Corrigir ${segmentFixes.length} tipo(s)`
                        : "Nada novo para importar"}
              </Button>
              {inserts.length === 0 && segmentFixes.length === 0 && parsed.format === "trades" && (
                <p className="text-center text-xs text-muted-foreground">
                  Todas as operações desta planilha já estão cadastradas.
                </p>
              )}
            </>
          )}
        </div>
      </DialogContent>
    </Dialog>
  );
}
