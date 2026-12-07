import { useState, type FormEvent, type ReactNode } from "react";
import { useMutation, useQueryClient } from "@tanstack/react-query";
import { toast } from "sonner";
import { supabase } from "@/integrations/supabase/client";
import { currentUserId } from "@/lib/queries";
import { SEGMENTS, isValidTicker, normalizeTicker, type TxKind } from "@/lib/fii";
import { todayISO } from "@/lib/format";
import { Button } from "@/components/ui/button";
import { Dialog, DialogContent, DialogHeader, DialogTitle, DialogTrigger } from "@/components/ui/dialog";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { ToggleGroup, ToggleGroupItem } from "@/components/ui/toggle-group";

export function TransactionDialog({
  trigger,
  existingTickers,
  defaultTicker,
}: {
  trigger: ReactNode;
  existingTickers: string[];
  defaultTicker?: string;
}) {
  const qc = useQueryClient();
  const [open, setOpen] = useState(false);
  const [kind, setKind] = useState<TxKind>("buy");
  const [ticker, setTicker] = useState(defaultTicker ?? "");
  const [quantity, setQuantity] = useState("");
  const [price, setPrice] = useState("");
  const [fees, setFees] = useState("");
  const [date, setDate] = useState(todayISO());
  const [segment, setSegment] = useState<string>("Outros");

  const t = normalizeTicker(ticker);
  const isNew = t.length > 0 && !existingTickers.includes(t);

  const mutation = useMutation({
    mutationFn: async () => {
      if (!isValidTicker(t)) throw new Error("Ticker inválido (ex.: MXRF11)");
      const q = Number(quantity.replace(",", "."));
      const p = Number(price.replace(",", "."));
      const f = fees ? Number(fees.replace(",", ".")) : 0;
      if (!(q > 0)) throw new Error("Quantidade deve ser maior que zero");
      if (!(p >= 0)) throw new Error("Preço inválido");
      const userId = await currentUserId();
      if (isNew) {
        const { error } = await supabase
          .from("assets")
          .upsert({ user_id: userId, ticker: t, segment }, { onConflict: "user_id,ticker", ignoreDuplicates: true });
        if (error) throw error;
      }
      const { error } = await supabase.from("transactions").insert({
        user_id: userId,
        ticker: t,
        kind,
        quantity: q,
        price: p,
        fees: f,
        trade_date: date,
      });
      if (error) throw error;
    },
    onSuccess: () => {
      toast.success(kind === "buy" ? `Compra de ${t} registrada` : `Venda de ${t} registrada`);
      qc.invalidateQueries({ queryKey: ["transactions"] });
      qc.invalidateQueries({ queryKey: ["assets"] });
      setOpen(false);
      setQuantity("");
      setPrice("");
      setFees("");
      if (!defaultTicker) setTicker("");
    },
    onError: (e: Error) => toast.error(e.message),
  });

  function onSubmit(e: FormEvent) {
    e.preventDefault();
    mutation.mutate();
  }

  return (
    <Dialog open={open} onOpenChange={setOpen}>
      <DialogTrigger asChild>{trigger}</DialogTrigger>
      <DialogContent className="max-w-md">
        <DialogHeader>
          <DialogTitle>Nova operação</DialogTitle>
        </DialogHeader>
        <form onSubmit={onSubmit} className="grid gap-4">
          <ToggleGroup
            type="single"
            value={kind}
            onValueChange={(v) => v && setKind(v as TxKind)}
            className="grid grid-cols-2 rounded-lg bg-muted p-1"
          >
            <ToggleGroupItem value="buy" className="data-[state=on]:bg-gain/20 data-[state=on]:text-gain">Compra</ToggleGroupItem>
            <ToggleGroupItem value="sell" className="data-[state=on]:bg-loss/20 data-[state=on]:text-loss">Venda</ToggleGroupItem>
          </ToggleGroup>
          <div className="grid gap-2">
            <Label htmlFor="tx-ticker">Ticker</Label>
            <Input
              id="tx-ticker"
              placeholder="MXRF11"
              list="tx-tickers"
              value={ticker}
              onChange={(e) => setTicker(e.target.value.toUpperCase())}
              required
              autoCapitalize="characters"
            />
            <datalist id="tx-tickers">
              {existingTickers.map((x) => (
                <option key={x} value={x} />
              ))}
            </datalist>
          </div>
          {isNew && (
            <div className="grid gap-2">
              <Label>Segmento</Label>
              <Select value={segment} onValueChange={setSegment}>
                <SelectTrigger><SelectValue /></SelectTrigger>
                <SelectContent>
                  {SEGMENTS.map((s) => (
                    <SelectItem key={s} value={s}>{s}</SelectItem>
                  ))}
                </SelectContent>
              </Select>
            </div>
          )}
          <div className="grid grid-cols-2 gap-3">
            <div className="grid gap-2">
              <Label htmlFor="tx-qty">Quantidade</Label>
              <Input id="tx-qty" inputMode="decimal" value={quantity} onChange={(e) => setQuantity(e.target.value)} required />
            </div>
            <div className="grid gap-2">
              <Label htmlFor="tx-price">Preço (R$)</Label>
              <Input id="tx-price" inputMode="decimal" value={price} onChange={(e) => setPrice(e.target.value)} required />
            </div>
            <div className="grid gap-2">
              <Label htmlFor="tx-fees">Taxas (R$)</Label>
              <Input id="tx-fees" inputMode="decimal" placeholder="0,00" value={fees} onChange={(e) => setFees(e.target.value)} />
            </div>
            <div className="grid gap-2">
              <Label htmlFor="tx-date">Data</Label>
              <Input id="tx-date" type="date" value={date} onChange={(e) => setDate(e.target.value)} required />
            </div>
          </div>
          <Button type="submit" variant="hero" size="lg" disabled={mutation.isPending}>
            {mutation.isPending ? "Salvando…" : "Salvar operação"}
          </Button>
        </form>
      </DialogContent>
    </Dialog>
  );
}
