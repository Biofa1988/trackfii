import { useState } from "react";
import { FileDown, LoaderCircle } from "lucide-react";
import { toast } from "sonner";
import { buildMonthlyReport, type MonthlyReportInput } from "@/lib/monthly-report";
import { Button } from "@/components/ui/button";

function downloadPdf(blob: Blob, filename: string) {
  const url = URL.createObjectURL(blob);
  const link = document.createElement("a");
  link.href = url;
  link.download = filename;
  document.body.appendChild(link);
  link.click();
  link.remove();
  setTimeout(() => URL.revokeObjectURL(url), 1000);
}

/**
 * One-click executive report for the current month. The PDF is rendered in the browser with jsPDF
 * (loaded on demand) and uses the same numbers shown on the dashboard; nothing is uploaded.
 */
export function MonthlyReportButton({
  input,
  disabled = false,
  className,
}: {
  input: MonthlyReportInput;
  disabled?: boolean;
  className?: string;
}) {
  const [busy, setBusy] = useState(false);

  async function handleClick() {
    if (busy) return;
    setBusy(true);
    try {
      // Use the click time so a dashboard left open across midnight/month-end still gets the right
      // reference month and generation timestamp.
      const report = buildMonthlyReport({ ...input, generatedAt: new Date().toISOString() });
      const { buildMonthlyReportPdf } = await import("@/lib/monthly-report-pdf");
      const { blob, filename } = await buildMonthlyReportPdf(report);
      downloadPdf(blob, filename);
      toast.success(`Relatório de ${report.monthLabel} gerado em PDF`);
    } catch (error) {
      console.error("Monthly report generation failed", error);
      toast.error("Não foi possível gerar o relatório em PDF. Tente novamente.");
    } finally {
      setBusy(false);
    }
  }

  return (
    <Button
      type="button"
      variant="soft"
      size="sm"
      onClick={handleClick}
      disabled={disabled || busy}
      className={className}
      title="Gera um PDF do mês atual com patrimônio, rentabilidade, dividendos, movimentações, riscos e evolução da meta"
    >
      {busy ? <LoaderCircle className="animate-spin" /> : <FileDown />}
      {busy ? "Gerando PDF..." : "Relatório PDF"}
    </Button>
  );
}
