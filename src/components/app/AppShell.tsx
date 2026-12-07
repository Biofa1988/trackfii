import { useState, type ReactNode } from "react";
import { Link, useNavigate } from "@tanstack/react-router";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { useServerFn } from "@tanstack/react-start";
import { toast } from "sonner";
import {
  Bell,
  Coins,
  DatabaseBackup,
  FileBarChart2,
  FileText,
  LayoutDashboard,
  LogOut,
  Menu,
  Radar,
  ScrollText,
  Settings2,
  ShieldCheck,
  Sparkles,
  Trash2,
  Trophy,
  Wallet,
} from "lucide-react";
import { supabase } from "@/integrations/supabase/client";
import { deleteMyAccount } from "@/lib/account.functions";
import { isAdminQuery } from "@/lib/queries";
import { Button } from "@/components/ui/button";
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuLabel,
  DropdownMenuSeparator,
  DropdownMenuTrigger,
} from "@/components/ui/dropdown-menu";
import {
  AlertDialog,
  AlertDialogAction,
  AlertDialogCancel,
  AlertDialogContent,
  AlertDialogDescription,
  AlertDialogFooter,
  AlertDialogHeader,
  AlertDialogTitle,
} from "@/components/ui/alert-dialog";
import { Logo } from "./Logo";
import { InstallAppButton } from "./InstallAppButton";
import { ThemeToggle } from "./ThemeToggle";
import { BackupDialog } from "./BackupDialog";

const NAV = [
  { to: "/dashboard", label: "Resumo", icon: LayoutDashboard, mobile: true },
  { to: "/carteira", label: "Carteira", icon: Wallet, mobile: true },
  { to: "/proventos", label: "Proventos", icon: Coins, mobile: false },
  { to: "/mercado", label: "Ranking", icon: Trophy, mobile: true },
  { to: "/radar", label: "Radar", icon: Radar, mobile: true },
  { to: "/fatos", label: "Fatos", icon: FileText, mobile: false },
  { to: "/metas", label: "Alertas", icon: Bell, mobile: false },
  { to: "/irpf", label: "IRPF", icon: FileBarChart2, mobile: false },
  { to: "/assistente", label: "IA", icon: Sparkles, mobile: true },
] as const;

export function AppShell({ children }: { children: ReactNode }) {
  const queryClient = useQueryClient();
  const navigate = useNavigate();
  const deleteAccount = useServerFn(deleteMyAccount);
  const { data: isAdmin } = useQuery(isAdminQuery);
  const [confirmDelete, setConfirmDelete] = useState(false);
  const [deleting, setDeleting] = useState(false);

  async function signOut() {
    await queryClient.cancelQueries();
    queryClient.clear();
    await supabase.auth.signOut();
    navigate({ to: "/auth", replace: true });
  }

  async function removeAccount() {
    setDeleting(true);
    try {
      await deleteAccount();
      toast.success("Sua conta e seus dados foram excluídos.");
      await signOut();
    } catch (e) {
      toast.error(e instanceof Error ? e.message : "Não foi possível excluir a conta.");
    } finally {
      setDeleting(false);
      setConfirmDelete(false);
    }
  }

  return (
    <div className="min-h-screen pb-24 lg:pb-10">
      <header className="sticky top-0 z-30 border-b border-border bg-background/80 backdrop-blur-xl">
        <div className="mx-auto flex h-16 max-w-6xl items-center justify-between gap-2 px-4">
          <Link to="/dashboard" className="shrink-0">
            <Logo />
          </Link>
          <nav className="hidden items-center gap-0.5 lg:flex">
            {NAV.map((n) => (
              <Link
                key={n.to}
                to={n.to}
                className="rounded-lg px-2.5 py-2 text-sm font-medium text-muted-foreground transition-colors hover:text-foreground"
                activeProps={{ className: "bg-secondary/70 text-foreground" }}
              >
                {n.label}
              </Link>
            ))}
          </nav>
          <div className="flex items-center gap-1">
            <ThemeToggle />
            <InstallAppButton variant="ghost" iconOnly />
            <DropdownMenu>
              <DropdownMenuTrigger asChild>
                <Button variant="ghost" size="icon" aria-label="Menu">
                  <Menu />
                </Button>
              </DropdownMenuTrigger>
              <DropdownMenuContent align="end" className="w-56">
                <div className="lg:hidden">
                  <DropdownMenuLabel>Navegar</DropdownMenuLabel>
                  {NAV.filter((n) => !n.mobile).map((n) => (
                    <DropdownMenuItem key={n.to} asChild>
                      <Link to={n.to}>
                        <n.icon />{" "}
                        {n.label === "Fatos"
                          ? "Fatos relevantes"
                          : n.label === "Alertas"
                            ? "Metas e alertas"
                            : n.label === "IRPF"
                              ? "Relatório IRPF"
                              : n.label}
                      </Link>
                    </DropdownMenuItem>
                  ))}
                  <DropdownMenuSeparator />
                </div>
                <DropdownMenuLabel>Conta</DropdownMenuLabel>
                {isAdmin && (
                  <>
                    <DropdownMenuItem asChild>
                      <Link to="/admin">
                        <Settings2 /> Administração
                      </Link>
                    </DropdownMenuItem>
                    <DropdownMenuSeparator />
                  </>
                )}
                <DropdownMenuItem asChild>
                  <Link to="/privacidade">
                    <ShieldCheck /> Privacidade
                  </Link>
                </DropdownMenuItem>
                <BackupDialog
                  trigger={
                    <DropdownMenuItem onSelect={(e) => e.preventDefault()}>
                      <DatabaseBackup /> Backup e restauração
                    </DropdownMenuItem>
                  }
                />
                <DropdownMenuItem asChild>
                  <Link to="/termos">
                    <ScrollText /> Termos de uso
                  </Link>
                </DropdownMenuItem>
                <DropdownMenuItem
                  onSelect={() => setConfirmDelete(true)}
                  className="text-loss focus:text-loss"
                >
                  <Trash2 /> Excluir minha conta
                </DropdownMenuItem>
                <DropdownMenuSeparator />
                <DropdownMenuItem onSelect={signOut}>
                  <LogOut /> Sair
                </DropdownMenuItem>
              </DropdownMenuContent>
            </DropdownMenu>
          </div>
        </div>
      </header>

      <main className="mx-auto max-w-6xl px-4 pt-6">{children}</main>

      <nav className="fixed inset-x-0 bottom-0 z-30 border-t border-border bg-background/90 backdrop-blur-xl lg:hidden">
        <div className="mx-auto grid max-w-md grid-cols-5">
          {NAV.filter((n) => n.mobile).map((n) => (
            <Link
              key={n.to}
              to={n.to}
              className="flex flex-col items-center gap-1 py-3 text-[11px] font-medium text-muted-foreground"
              activeProps={{ className: "text-primary" }}
            >
              <n.icon className="size-5" />
              {n.label}
            </Link>
          ))}
        </div>
      </nav>

      <AlertDialog open={confirmDelete} onOpenChange={setConfirmDelete}>
        <AlertDialogContent>
          <AlertDialogHeader>
            <AlertDialogTitle>Excluir sua conta?</AlertDialogTitle>
            <AlertDialogDescription>
              Apagaremos definitivamente sua carteira, operações, proventos, metas, alertas e seu
              login. Isso não pode ser desfeito.
            </AlertDialogDescription>
          </AlertDialogHeader>
          <AlertDialogFooter>
            <AlertDialogCancel disabled={deleting}>Cancelar</AlertDialogCancel>
            <AlertDialogAction
              disabled={deleting}
              onClick={(e) => {
                e.preventDefault();
                removeAccount();
              }}
              className="bg-destructive text-destructive-foreground hover:bg-destructive/90"
            >
              {deleting ? "Excluindo…" : "Excluir definitivamente"}
            </AlertDialogAction>
          </AlertDialogFooter>
        </AlertDialogContent>
      </AlertDialog>
    </div>
  );
}
