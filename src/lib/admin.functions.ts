import { createServerFn } from "@tanstack/react-start";
import { requireSupabaseAuth } from "@/integrations/supabase/auth-middleware";

import type { SupabaseClient } from "@supabase/supabase-js";
import type { Database } from "@/integrations/supabase/types";
import { createRateLimiter } from "./rate-limit";

const adminReadLimiter = createRateLimiter({ windowMs: 10 * 60 * 1000, max: 30 });
const adminRefreshLimiter = createRateLimiter({ windowMs: 10 * 60 * 1000, max: 5 });

/** Checks the caller's own admin role row through their RLS-scoped client before any privileged read. */
async function assertAdmin(supabase: SupabaseClient<Database>, userId: string) {
  const { data, error } = await supabase.rpc("has_role", { _user_id: userId, _role: "admin" });
  if (error || data !== true) throw new Error("Acesso restrito a administradores.");
}

export interface AdminUser {
  id: string;
  email: string | null;
  provider: string;
  createdAt: string;
  lastSignIn: string | null;
  /** Last row the user created (asset, transaction, dividend, alert or goal) — real usage, unlike last sign-in. */
  lastActivity: string | null;
  assets: number;
  alerts: number;
}

export interface AdminOverview {
  users: AdminUser[];
  totals: {
    users: number;
    newLast30: number;
    activeLast7: number;
    /** Users who created or edited data in the last 7 days (ignores people who only opened the app). */
    activeByActivityLast7: number;
    assets: number;
    alerts: number;
  };
  market: { funds: number; updatedAt: string | null };
  quotesConfigured: boolean;
  logs: { id: string; source: string; ok: boolean; rows: number | null; message: string | null; created_at: string }[];
}

export const getAdminOverview = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .handler(async ({ context }): Promise<AdminOverview> => {
    await assertAdmin(context.supabase, context.userId);
    if (!adminReadLimiter.take(context.userId)) {
      throw new Error("Muitas consultas ao painel em sequência. Aguarde alguns minutos.");
    }
    const { supabaseAdmin } = await import("@/integrations/supabase/client.server");

    const [usersRes, assetsRes, alertsRes, marketRes, logsRes, txsRes, divsRes, settingsRes] = await Promise.all([
      supabaseAdmin.auth.admin.listUsers({ page: 1, perPage: 500 }),
      supabaseAdmin.from("assets").select("user_id, created_at"),
      supabaseAdmin.from("price_alerts").select("user_id, created_at"),
      supabaseAdmin.from("fii_market").select("updated_at", { count: "exact" }).order("updated_at", { ascending: false }).limit(1),
      context.supabase.from("sync_log").select("*").order("created_at", { ascending: false }).limit(40),
      // Newest first: the 1000 most recent rows already cover everyone who is active today.
      supabaseAdmin.from("transactions").select("user_id, created_at").order("created_at", { ascending: false }).limit(1000),
      supabaseAdmin.from("dividends").select("user_id, created_at").order("created_at", { ascending: false }).limit(1000),
      supabaseAdmin.from("user_settings").select("user_id, updated_at"),
    ]);
    if (usersRes.error) throw new Error("Não foi possível listar os usuários.");

    const countBy = (rows: { user_id: string }[] | null) => {
      const m = new Map<string, number>();
      for (const r of rows ?? []) m.set(r.user_id, (m.get(r.user_id) ?? 0) + 1);
      return m;
    };
    /** Latest ISO timestamp per user, keeping the greatest value seen across tables. */
    const latestBy = (rows: { user_id: string; at: string }[] | null) => {
      const m = new Map<string, string>();
      for (const r of rows ?? []) {
        const prev = m.get(r.user_id);
        if (!prev || r.at > prev) m.set(r.user_id, r.at);
      }
      return m;
    };
    const assets = countBy(assetsRes.data);
    const alerts = countBy(alertsRes.data);

    const activity = latestBy([
      ...(assetsRes.data ?? []).map((r) => ({ user_id: r.user_id, at: r.created_at })),
      ...(alertsRes.data ?? []).map((r) => ({ user_id: r.user_id, at: r.created_at })),
      ...(txsRes.data ?? []).map((r) => ({ user_id: r.user_id, at: r.created_at })),
      ...(divsRes.data ?? []).map((r) => ({ user_id: r.user_id, at: r.created_at })),
      ...(settingsRes.data ?? []).map((r) => ({ user_id: r.user_id, at: r.updated_at })),
    ]);

    const now = Date.now();
    const day = 24 * 60 * 60 * 1000;

    const users: AdminUser[] = usersRes.data.users
      .map((u) => ({
        id: u.id,
        email: u.email ?? null,
        provider: String(u.app_metadata?.provider ?? "email"),
        createdAt: u.created_at,
        lastSignIn: u.last_sign_in_at ?? null,
        lastActivity: activity.get(u.id) ?? null,
        assets: assets.get(u.id) ?? 0,
        alerts: alerts.get(u.id) ?? 0,
      }))
      .sort((a, b) => b.createdAt.localeCompare(a.createdAt));

    return {
      users,
      totals: {
        users: users.length,
        newLast30: users.filter((u) => now - new Date(u.createdAt).getTime() < 30 * day).length,
        activeLast7: users.filter((u) => u.lastSignIn && now - new Date(u.lastSignIn).getTime() < 7 * day).length,
        activeByActivityLast7: users.filter((u) => u.lastActivity && now - new Date(u.lastActivity).getTime() < 7 * day)
          .length,
        assets: assetsRes.data?.length ?? 0,
        alerts: alertsRes.data?.length ?? 0,
      },
      market: { funds: marketRes.count ?? 0, updatedAt: marketRes.data?.[0]?.updated_at ?? null },
      quotesConfigured: Boolean(process.env["BRAPI_TOKEN"] ?? process.env["BRAPI_API_KEY"]),
      logs: logsRes.data ?? [],
    };
  });

/** Forces a market indicators refresh now, ignoring the cache window. */
export const refreshMarketNow = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .handler(async ({ context }): Promise<{ funds: number; updatedAt: string }> => {
    await assertAdmin(context.supabase, context.userId);
    if (!adminRefreshLimiter.take(context.userId)) {
      throw new Error("Muitas atualizações manuais em sequência. Aguarde alguns minutos.");
    }
    const { refreshMarket } = await import("./market.server");
    try {
      const r = await refreshMarket();
      return { funds: r.rows.length, updatedAt: r.updatedAt };
    } catch (e) {
      throw new Error(`A atualização falhou: ${e instanceof Error ? e.message : "erro desconhecido"}`);
    }
  });
