<!-- LOVABLE:BEGIN -->
> [!IMPORTANT]
> This project is connected to [Lovable](https://lovable.dev). Avoid rewriting
> published git history — force pushing, or rebasing/amending/squashing commits
> that are already pushed — as it rewrites history on Lovable's side and the
> user will likely lose their project history.
>
> Commits you push to the connected branch sync back to Lovable and show up in
> the editor, so keep the branch in a working state.

## What Lovable manages

Rules outside this block are the project's own. Change the pieces below in
Lovable, not by hand. With the [Lovable MCP](https://mcp.lovable.dev)
connected, `send_message` asks Lovable to do it; otherwise ask the user to
use the editor.

- **Database.** Do not add or edit `supabase/migrations/` or `drizzle/`.
  Ask Lovable to change the schema.
- **Generated files.** Do not edit a file whose header says it is automatically
  generated.
- **AI gateway.** Keep model calls on Lovable's gateway, and keep
  `LOVABLE_API_KEY` out of browser code.
- **Connectors.** Lovable provides native connectors. `list_connectors` shows
  which are enabled; `add_connector` only returns the dashboard link. When a
  connector is enabled, calls go through the connector gateway and need
  `LOVABLE_API_KEY`. When Lovable does not provide one, users can bring their
  own key and store it in Secrets.
- **Secrets.** Lovable manages them. Do not put secret values in the repo.
<!-- LOVABLE:END -->

<!-- AGENT-MEMORY:BEGIN -->
## Architecture rules
- Portfolio math (average price, dividend projections, goals, alert triggers) lives in pure functions in `src/lib/fii.ts` with tests in `src/lib/fii.test.ts`; UI only consumes them — keeps money rules testable.
- User data (assets, transactions, dividends, user_settings, price_alerts) is read/written from the browser Supabase client under RLS scoped to `auth.uid()`; signed-in pages live under `src/routes/_authenticated/` (client-only gate) — no server needed for CRUD.
- Live B3 quotes come only from the `getQuotes` server function (`src/lib/quotes.functions.ts`): the official B3 quote endpoint (`cotacao.b3.com.br/mds/api/v1/instrumentQuotation/{TICKER}`, free, no token, real-time during the session) answers first; Yahoo Finance (free, ~15 min delay, no quota) is the fallback for tickers B3 cannot answer, then brapi with the `BRAPI_TOKEN`/`BRAPI_API_KEY` secret, and the last close cached in `fii_market` is the last resort. Quotes are cached in memory per ticker (45 s for B3 while B3 is open so the 60 s client refresh gets a new price, 5 min for delayed fallbacks while open, 30 min outside trading hours) and brapi is paused for 30 min after a 401/403/429, so a missing or exhausted key no longer zeroes the portfolio. The UI labels each price by provider and freshness via `quoteTrust` (B3 is "tempo real" only while open with a recent timestamp, otherwise "fechamento"/"atrasada"; Yahoo is never "ao vivo") and shows the provider warning. Refresh cadence comes from `quoteRefreshMs` in `src/lib/fii.ts` (B3 hours); alert tickers are quoted too.
- "Proventos a receber" combines dividends announced with a future pay date (`getRecentDividends` in `src/lib/market.functions.ts`, Fundamentus, 30 min per-ticker cache) with a projection in `estimatedUpcomingDividends` (`src/lib/fii.ts`) that uses the fund's last payment and interval; position size is the quantity held on the data com (`quantityHeldAt`).
- The Resumo "Proventos por mês" chart and the three income cards (renda mensal estimada, proventos 12m, yield on cost) pull the funds' public payment history for the last 12 months (`useFundIncome` → `useDividendHistory`, shared `recent-dividends` query) and multiply each payment by the current position (`monthlyFundDividends` in `src/lib/fii.ts`) — position-only imports have no historical trades. `useIncomeSummary` (`src/hooks/use-income.ts`) is the single source for Resumo, Metas, Proventos and the assistant: fund history applied to the current position, registered dividends as fallback when there is no public history. The Carteira cards use the same source per position (`fundDividendsPerShare` in `usePortfolio`, registered dividends only as fallback) for "Proventos 12m" and the price ceiling. The Proventos page still lists the dividends the user registered; `getRecentDividends` shares the 30 min per-ticker cache with `fetchFundDividends` in `src/lib/market.server.ts`.
- B3 imports parse the file in the browser (`src/lib/b3-import.ts`, pure functions with tests; `.xlsx` via `read-excel-file/browser` loaded on demand, `.csv` via `parseCsvRows`) and then write normal `transactions` rows from `ImportB3Dialog` (`src/components/app/ImportB3Dialog.tsx`); position snapshots only insert the missing quantity (idempotent) and never sell automatically. The fund segment for new assets comes from `resolveImportSegments` (market segment first, then the B3 product name, else "Outros"); existing assets keep the segment the user chose. `SEGMENTS` in `src/lib/fii.ts` is the single list of standard categories ("Papel – CRI / Recebíveis", "Tijolo – …", "Fiagro – …", etc. plus "Outros"); `normalizeSegment`/`segmentFromText` map old labels and market/B3 spellings, and the Carteira "Identificar tipos" button rewrites stored rows to the standard label.
- The admin panel (`/admin`, `src/lib/admin.functions.ts`) is gated by `has_role(auth.uid(), 'admin')` on the server before any service-role read; "última atividade" is the newest `created_at`/`updated_at` across assets, transactions, dividends, price_alerts and user_settings (last sign-in alone only proves the session opened). Search/sort/pagination run in the browser over at most 500 users.
- Installability is manifest-only (`public/manifest.webmanifest` + icons, install button via `beforeinstallprompt`); no service worker or offline cache — avoids stale previews.
- The app is dark-only; all colors are tokens in `src/styles.css` (no light/dark toggle).
- FII market indicators come from Fundamentus HTML (parsed by pure functions in `src/lib/fundamentus.ts`, fixtures in `src/lib/__fixtures__`), cached in the shared `fii_market` table and refreshed by `getMarket` at most every 30 min; material facts come from Fundamentus per fund and B3 Fundos.NET for the market feed — free sources, since brapi free plan has no DY/P/VP/dividends.
- Radar score, its weights, eligibility and indicator-alert rules live in `src/lib/fii.ts` (tests in `src/lib/score.test.ts`); UI only displays them.
- "Novo provento" and "novo fato relevante" alerts (`kind` dividend/fact in `price_alerts`, `target_price` 0) use `getTickerEvents` (Fundamentus, per fund) and `isEventAlertTriggered` in `src/lib/fii.ts`; `seen_event`/`seen_at` silence an event the user marked as seen, and `useAlertEvents` only fetches events for active event alerts. `useAlertEvaluator` in `src/hooks/use-alert-eval.ts` evaluates quotes, indicators and events in one place for Resumo and Metas.
- Price ceiling (`priceCeiling`) uses the 12m dividend per share divided by the target DY, and total return (`totalReturn`) adds dividends received to the market value; both are pure functions in `src/lib/fii.ts`. The target DY is a browser preference (`src/hooks/use-target-yield.ts`, localStorage) shown in Carteira, Radar, Metas and the FII page via `src/components/app/price-ceiling.tsx` — no schema change.
- TrackFii AI runs in `askAssistant` (`src/lib/assistant.functions.ts`) via `@lovable.dev/ai-gateway` Responses API; the server builds the portfolio/market context itself so the client never sends data it could forge.
- Resumo (dashboard) has five KPI cards (invested, current value, total return, DY 12m, monthly income) and 3/6/12-month filters. The patrimony evolution reuses the real monthly Yahoo closes already fetched by `getBenchmark` (`history` in `benchmark.functions.ts`); `src/lib/dashboard.ts` builds the series, skips funds without a close that month instead of interpolating, and derives the invested-cost line from transactions. Income series for the window comes from `useIncomeSummary(p, months)`, whose 12m totals keep their meaning.
- Quote confidence is classified by `quoteTrust` (`src/lib/quote-trust.ts`, tests in `quote-trust.test.ts`) from the provider, the provider timestamp and B3 hours: Yahoo is always "atrasada" (~15 min delay), brapi is "tempo real" only while B3 is open and the quote is ≤5 min old, and Fundamentus close/manual/average cost are never live. `usePortfolio` exposes `priceTrust`, `priceOrigin` and `priceUpdatedAt`; `PriceBadge` and `QuotesStatus` show the provider, the delay and how many prices came from each feed.
- Writes are validated in the browser by pure functions in `src/lib/validation.ts` (tests): `validateTrade` checks ticker, quantity, price, fees, a real non-future date and, when the history is available, that a sell does not exceed `quantityHeldAt` on that date; `validateDividend` checks ticker, positive amount and date. Dialogs list every message instead of throwing the first one; B3 imports validate rows without the position rule because the file may start after the position was opened.
- Backup/restore is a browser-only, versioned JSON (`src/lib/backup.ts`, tests) used by `BackupDialog` in the account menu. Export reads the user's rows under RLS and downloads a file; restore first downloads a pre-restore backup, then merges rows missing by key (assets/settings upsert, transactions/dividends/alerts inserted in batches of 500). Parsing rejects the whole file on any invalid row, and the file is never uploaded.
- Server functions that call external services or the AI gateway throttle per user with `createRateLimiter` (`src/lib/rate-limit.ts`, tests): assistant 10/10 min and 60/24 h, admin 30/10 min (read) and 5/10 min (refresh), quotes 60/10 min (cached quotes are still served), market refresh 10/10 min, detail/dividends/facts lookups (Fundamentus and B3 FNET) 120/10 min and benchmark 12/10 min. State is per worker and resets on deploy.
- Simulador de aporte na Carteira (aba "Simulador", `src/components/app/ContributionSimulator.tsx`) usa funções puras em `src/lib/fii.ts` com testes em `fii.test.ts`: `contributionWeights` (proporcional, igual ou só fundos até o preço teto), `planContribution` (compra em cotas inteiras seguindo os pesos, com sobra e renda adicional dos proventos 12m) e `monthsToGoal`/`monthlyContributionForGoal` (prazo e aporte necessário para a meta, sem reinvestir proventos). A tela só simula e nunca grava no Supabase.
- Always commit validated changes and push them to `origin/main` (without rewriting history) so GitHub and Lovable stay continuously synchronized.
<!-- AGENT-MEMORY:END -->
