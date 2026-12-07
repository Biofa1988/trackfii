import { useState, type FormEvent, type ReactNode } from "react";
import { useMutation, useQueryClient } from "@tanstack/react-query";
import { toast } from "sonner";
import { supabase } from "@/integrations/supabase/client";
import { currentUserId } from "@/lib/queries";
import { normalizeTicker } from "@/lib/fii";
import { formatBRL, todayISO } from "@/lib/format";
import { validateDividend } from "@/lib/validation";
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
import { ToggleGroup, ToggleGroupItem } from "@/components/ui/toggle-group";

export function DividendDialog({
  trigger,
  holdings,
}: {
  trigger: ReactNode;
  holdings: { ticker: string; quantity: number }[];
}) {
  const qc = useQueryClient();
  const [open, setOpen] = useState(false);
  const [ticker, setTicker] = useState("");
  const [mode, setMode] = useState<"total" | "perShare">("perShare");
  const [value, setValue] = useState("");
  const [date, setDate] = useState(todayISO());
  const [errors, setErrors] = useState<string[]>([]);

  const t = normalizeTicker(ticker);
  const held = holdings.find((h) => h.ticker === t);
  const v = Number(value.replace(",", "."));
  const total = mode === "total" ? v : held ? v * held.quantity : NaN;

  const mutation = useMutation({
    mutationFn: async (): Promise<{ saved: boolean }> => {
      if (mode === "perShare" && !held) {
        setErrors(["Para valor por cota, o FII precisa estar na carteira."]);
        return { saved: false };
      }
      const amount = Math.round(total * 100) / 100;
      const result = validateDividend({ ticker: t, amount, pay_date: date });
      if (!result.ok) {
        setErrors(result.errors);
        return { saved: false };
      }
      setErrors([]);
      const userId = await currentUserId();
      const { error } = await supabase
        .from("dividends")
        .insert({ user_id: userId, ticker: t, amount, pay_date: date });
      if (error) throw error;
      return { saved: true };
    },
    onSuccess: (result) => {
      if (!result.saved) return;
      toast.success(`Provento de ${t} registrado`);
      qc.invalidateQueries({ queryKey: ["dividends"] });
      setOpen(false);
      setValue("");
    },
    onError: (e: Error) => toast.error(e.message),
  });

  function onOpenChange(next: boolean) {
    setOpen(next);
    if (!next) setErrors([]);
  }

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogTrigger asChild>{trigger}</DialogTrigger>
      <DialogContent className="max-w-md">
        <DialogHeader>
          <DialogTitle>Registrar provento</DialogTitle>
        </DialogHeader>
        <form
          onSubmit={(e: FormEvent) => {
            e.preventDefault();
            mutation.mutate();
          }}
          className="grid gap-4"
        >
          <div className="grid gap-2">
            <Label htmlFor="dv-ticker">Ticker</Label>
            <Input
              id="dv-ticker"
              placeholder="MXRF11"
              list="dv-tickers"
              value={ticker}
              onChange={(e) => setTicker(e.target.value.toUpperCase())}
              required
            />
            <datalist id="dv-tickers">
              {holdings.map((h) => (
                <option key={h.ticker} value={h.ticker} />
              ))}
            </datalist>
          </div>
          <ToggleGroup
            type="single"
            value={mode}
            onValueChange={(m) => m && setMode(m as "total" | "perShare")}
            className="grid grid-cols-2 rounded-lg bg-muted p-1"
          >
            <ToggleGroupItem value="perShare" className="data-[state=on]:bg-secondary">
              Por cota
            </ToggleGroupItem>
            <ToggleGroupItem value="total" className="data-[state=on]:bg-secondary">
              Valor total
            </ToggleGroupItem>
          </ToggleGroup>
          <div className="grid grid-cols-2 gap-3">
            <div className="grid gap-2">
              <Label htmlFor="dv-value">
                {mode === "perShare" ? "R$ por cota" : "Total recebido (R$)"}
              </Label>
              <Input
                id="dv-value"
                inputMode="decimal"
                value={value}
                onChange={(e) => setValue(e.target.value)}
                required
              />
            </div>
            <div className="grid gap-2">
              <Label htmlFor="dv-date">Data de pagamento</Label>
              <Input
                id="dv-date"
                type="date"
                value={date}
                onChange={(e) => setDate(e.target.value)}
                required
              />
            </div>
          </div>
          {mode === "perShare" && held && Number.isFinite(total) && v > 0 && (
            <p className="text-sm text-muted-foreground">
              {held.quantity} cotas × {formatBRL(v)} ={" "}
              <span className="num font-semibold text-gain">{formatBRL(total)}</span>
            </p>
          )}
          {errors.length > 0 && (
            <div
              role="alert"
              className="rounded-lg border border-loss/40 bg-loss/10 p-3 text-xs text-loss"
            >
              <ul className="list-disc space-y-1 pl-4">
                {errors.map((error) => (
                  <li key={error}>{error}</li>
                ))}
              </ul>
            </div>
          )}
          <Button type="submit" variant="hero" size="lg" disabled={mutation.isPending}>
            {mutation.isPending ? "Salvando…" : "Salvar provento"}
          </Button>
        </form>
      </DialogContent>
    </Dialog>
  );
}
