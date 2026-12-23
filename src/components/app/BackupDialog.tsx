import { useState, type ChangeEvent, type ReactNode } from "react";
import { useMutation, useQueryClient } from "@tanstack/react-query";
import { DatabaseBackup, Download, RotateCcw, ShieldAlert } from "lucide-react";
import { toast } from "sonner";
import { supabase } from "@/integrations/supabase/client";
import { currentUserId } from "@/lib/queries";
import {
  alertKey,
  buildBackup,
  dividendKey,
  parseBackup,
  transactionKey,
  uniqueIncoming,
  type BackupPayload,
  type BackupSource,
  type ParsedBackup,
} from "@/lib/backup";
import { formatDateTimeBR } from "@/lib/format";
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

const CONFIRM_WORD = "RESTAURAR";

/** Reads every row the user owns; RLS already scopes the query to the signed-in user. */
async function loadSource(): Promise<BackupSource> {
  const [assets, transactions, dividends, settings, alerts] = await Promise.all([
    supabase.from("assets").select("*").order("ticker"),
    supabase.from("transactions").select("*").order("trade_date"),
    supabase.from("dividends").select("*").order("pay_date"),
    supabase.from("user_settings").select("*").maybeSingle(),
    supabase.from("price_alerts").select("*").order("created_at"),
  ]);
  const results = [assets, transactions, dividends, settings, alerts];
  for (const result of results) {
    if (result.error) throw result.error;
  }
  return {
    assets: assets.data ?? [],
    transactions: transactions.data ?? [],
    dividends: dividends.data ?? [],
    settings: settings.data ?? null,
    alerts: alerts.data ?? [],
  };
}

function downloadJson(payload: BackupPayload, prefix: string) {
  const stamp = new Date().toISOString().slice(0, 10);
  const blob = new Blob([JSON.stringify(payload, null, 2)], { type: "application/json" });
  const url = URL.createObjectURL(blob);
  const link = document.createElement("a");
  link.href = url;
  link.download = `trackfii-${prefix}-${stamp}.json`;
  document.body.appendChild(link);
  link.click();
  link.remove();
  URL.revokeObjectURL(url);
}

export function BackupDialog({ trigger }: { trigger: ReactNode }) {
  const qc = useQueryClient();
  const [open, setOpen] = useState(false);
  const [preview, setPreview] = useState<ParsedBackup | null>(null);
  const [fileName, setFileName] = useState("");
  const [fileError, setFileError] = useState<string | null>(null);
  const [confirmText, setConfirmText] = useState("");

  const exportMutation = useMutation({
    mutationFn: async () => {
      const source = await loadSource();
      const backup = buildBackup(source);
      downloadJson(backup, "backup");
      return backup;
    },
    onSuccess: (backup) => {
      const total =
        backup.assets.length +
        backup.transactions.length +
        backup.dividends.length +
        backup.alerts.length;
      toast.success(`Backup gerado com ${total} registro(s).`);
    },
    onError: (e: Error) => toast.error(e.message || "Não foi possível gerar o backup."),
  });

  const restoreMutation = useMutation({
    mutationFn: async () => {
      if (!preview) throw new Error("Selecione um arquivo de backup.");
      if (confirmText !== CONFIRM_WORD) throw new Error(`Digite ${CONFIRM_WORD} para confirmar.`);
      const userId = await currentUserId();

      // Always download the current data before touching it, so a restore can be undone.
      const current = await loadSource();
      const currentBackup = buildBackup(current);
      downloadJson(currentBackup, "pre-restauracao");

      const { data } = preview;

      if (data.assets.length > 0) {
        const { error } = await supabase.from("assets").upsert(
          data.assets.map((asset) => ({
            user_id: userId,
            ticker: asset.ticker,
            segment: asset.segment,
            manual_price: asset.manual_price,
          })),
          { onConflict: "user_id,ticker" },
        );
        if (error) throw error;
      }

      const newTransactions = uniqueIncoming(
        data.transactions,
        currentBackup.transactions,
        transactionKey,
      );
      for (let i = 0; i < newTransactions.length; i += 500) {
        const rows = newTransactions.slice(i, i + 500).map((row) => ({
          user_id: userId,
          ticker: row.ticker,
          kind: row.kind,
          quantity: row.quantity,
          price: row.price,
          fees: row.fees,
          trade_date: row.trade_date,
          ...(row.created_at ? { created_at: row.created_at } : {}),
        }));
        const { error } = await supabase.from("transactions").insert(rows);
        if (error) throw error;
      }

      const newDividends = uniqueIncoming(data.dividends, currentBackup.dividends, dividendKey);
      for (let i = 0; i < newDividends.length; i += 500) {
        const rows = newDividends.slice(i, i + 500).map((row) => ({
          user_id: userId,
          ticker: row.ticker,
          amount: row.amount,
          pay_date: row.pay_date,
          ...(row.created_at ? { created_at: row.created_at } : {}),
        }));
        const { error } = await supabase.from("dividends").insert(rows);
        if (error) throw error;
      }

      const newAlerts = uniqueIncoming(data.alerts, currentBackup.alerts, alertKey);
      for (let i = 0; i < newAlerts.length; i += 500) {
        const rows = newAlerts.slice(i, i + 500).map((row) => ({
          user_id: userId,
          ticker: row.ticker,
          target_price: row.target_price,
          direction: row.direction,
          active: row.active,
          kind: row.kind,
          seen_event: row.seen_event,
          seen_at: row.seen_at,
          ...(row.created_at ? { created_at: row.created_at } : {}),
        }));
        const { error } = await supabase.from("price_alerts").insert(rows);
        if (error) throw error;
      }

      if (data.settings) {
        const { error } = await supabase
          .from("user_settings")
          .upsert(
            { user_id: userId, monthly_income_goal: data.settings.monthly_income_goal },
            { onConflict: "user_id" },
          );
        if (error) throw error;
      }

      return {
        transactions: newTransactions.length,
        dividends: newDividends.length,
        alerts: newAlerts.length,
        assets: data.assets.length,
      };
    },
    onSuccess: (result) => {
      const parts = [
        result.assets > 0 ? `${result.assets} ativo(s)` : null,
        result.transactions > 0 ? `${result.transactions} operação(ões)` : null,
        result.dividends > 0 ? `${result.dividends} provento(s)` : null,
        result.alerts > 0 ? `${result.alerts} alerta(s)` : null,
      ].filter(Boolean);
      toast.success(
        parts.length > 0 ? `Restaurado: ${parts.join(", ")}.` : "Nada novo para restaurar.",
      );
      for (const key of ["assets", "transactions", "dividends", "settings", "alerts"]) {
        qc.invalidateQueries({ queryKey: [key] });
      }
      reset();
      setOpen(false);
    },
    onError: (e: Error) => toast.error(e.message || "Não foi possível restaurar o backup."),
  });

  function reset() {
    setPreview(null);
    setFileName("");
    setFileError(null);
    setConfirmText("");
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
    try {
      if (file.size > 20 * 1024 * 1024) {
        throw new Error("O arquivo excede o limite de 20 MB.");
      }
      const text = await file.text();
      let parsedJson: unknown;
      try {
        parsedJson = JSON.parse(text);
      } catch {
        throw new Error("O arquivo não contém JSON válido.");
      }
      const result = parseBackup(parsedJson);
      if (!result.ok) throw new Error(result.error);
      setPreview(result.backup);
    } catch (err) {
      setFileError(err instanceof Error ? err.message : "Não consegui ler o arquivo.");
    }
  }

  const counts = preview?.counts;
  const totalRecords = counts
    ? counts.assets +
      counts.transactions +
      counts.dividends +
      counts.alerts +
      (counts.hasSettings ? 1 : 0)
    : 0;

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogTrigger asChild>{trigger}</DialogTrigger>
      <DialogContent className="max-h-[92vh] max-w-lg overflow-y-auto">
        <DialogHeader>
          <DialogTitle className="flex items-center gap-2">
            <DatabaseBackup className="size-4 text-primary" /> Backup e restauração
          </DialogTitle>
        </DialogHeader>

        <div className="grid gap-6">
          <section className="grid gap-3 rounded-xl border border-border p-4">
            <div>
              <h3 className="text-sm font-semibold">Exportar meus dados</h3>
              <p className="mt-1 text-xs text-muted-foreground">
                Gera um arquivo JSON com carteira, operações, proventos, meta de renda e alertas. O
                arquivo é criado no seu navegador e não é enviado para nenhum servidor.
              </p>
            </div>
            <Button
              variant="soft"
              onClick={() => exportMutation.mutate()}
              disabled={exportMutation.isPending}
            >
              <Download /> {exportMutation.isPending ? "Gerando…" : "Baixar backup (.json)"}
            </Button>
          </section>

          <section className="grid gap-3 rounded-xl border border-border p-4">
            <div>
              <h3 className="text-sm font-semibold">Restaurar um backup</h3>
              <p className="mt-1 text-xs text-muted-foreground">
                Antes de importar, baixamos automaticamente um backup dos dados atuais. O que já
                existir não é duplicado.
              </p>
            </div>

            <div className="grid gap-2">
              <Label htmlFor="backup-file">Arquivo de backup (.json)</Label>
              <Input
                id="backup-file"
                type="file"
                accept=".json,application/json"
                onChange={onFile}
                disabled={restoreMutation.isPending}
              />
              {fileName && !fileError && !preview && (
                <p className="text-xs text-muted-foreground">Lendo {fileName}…</p>
              )}
            </div>

            {fileError && (
              <p className="rounded-lg border border-loss/30 bg-loss/10 p-3 text-xs text-loss">
                {fileError}
              </p>
            )}

            {preview && counts && (
              <div className="grid gap-3 rounded-lg bg-muted/50 p-3 text-xs">
                <p className="font-semibold text-foreground">{fileName}</p>
                <p className="text-muted-foreground">
                  Exportado em {formatDateTimeBR(preview.data.exportedAt)} (Brasília) ·{" "}
                  {totalRecords} registro(s)
                </p>
                <ul className="grid grid-cols-2 gap-1 text-muted-foreground">
                  <li>{counts.assets} ativo(s)</li>
                  <li>{counts.transactions} operação(ões)</li>
                  <li>{counts.dividends} provento(s)</li>
                  <li>{counts.alerts} alerta(s)</li>
                  <li>{counts.hasSettings ? "Meta de renda incluída" : "Sem meta de renda"}</li>
                </ul>
              </div>
            )}

            {preview && (
              <>
                <div className="flex gap-2 rounded-lg border border-warning/40 bg-warning/10 p-3 text-xs text-warning">
                  <ShieldAlert className="mt-0.5 size-4 shrink-0" />
                  <span>
                    A restauração adiciona os registros que faltam e atualiza ativos e meta de renda
                    com os valores do arquivo. Confira o backup antes de continuar.
                  </span>
                </div>
                <div className="grid gap-2">
                  <Label htmlFor="backup-confirm">
                    Digite <span className="font-mono font-semibold">{CONFIRM_WORD}</span> para
                    confirmar
                  </Label>
                  <Input
                    id="backup-confirm"
                    value={confirmText}
                    onChange={(e) => setConfirmText(e.target.value.toUpperCase())}
                    disabled={restoreMutation.isPending}
                  />
                </div>
                <Button
                  variant="destructive"
                  onClick={() => restoreMutation.mutate()}
                  disabled={confirmText !== CONFIRM_WORD || restoreMutation.isPending}
                >
                  <RotateCcw /> {restoreMutation.isPending ? "Restaurando…" : "Restaurar backup"}
                </Button>
              </>
            )}
          </section>
        </div>
      </DialogContent>
    </Dialog>
  );
}
