import { useEffect, useRef, useState } from "react";
import { createFileRoute } from "@tanstack/react-router";
import { useMutation } from "@tanstack/react-query";
import { useServerFn } from "@tanstack/react-start";
import ReactMarkdown from "react-markdown";
import remarkGfm from "remark-gfm";
import {
  Calculator,
  Check,
  Copy,
  Database,
  RefreshCw,
  RotateCcw,
  Send,
  Sparkles,
} from "lucide-react";
import { supabase } from "@/integrations/supabase/client";
import { askAssistant, type AssistantMeta, type ChatMessage } from "@/lib/assistant.functions";
import { Button } from "@/components/ui/button";
import { Textarea } from "@/components/ui/textarea";
import { PageHeader } from "@/components/app/ui";

export const Route = createFileRoute("/_authenticated/assistente")({
  validateSearch: (s: Record<string, unknown>): { q?: string | undefined } => ({
    q: typeof s["q"] === "string" && s["q"].trim() ? s["q"].slice(0, 300) : undefined,
  }),
  head: () => ({
    meta: [
      { title: "TrackFii AI — assistente de FIIs" },
      {
        name: "description",
        content:
          "Pergunte sobre sua carteira, proventos, metas, impostos, fatos relevantes e oportunidades com o TrackFii AI.",
      },
      { property: "og:title", content: "TrackFii AI — assistente de FIIs" },
      {
        property: "og:description",
        content:
          "Pergunte sobre sua carteira, proventos, metas, impostos, fatos relevantes e oportunidades com o TrackFii AI.",
      },
    ],
  }),
  component: Assistente,
});

interface UiMessage extends ChatMessage {
  meta?: AssistantMeta;
}

const MAX_INPUT_CHARS = 2500;
const MAX_STORED_MESSAGES = 30;

const PROVIDER_LABELS: Record<string, string> = {
  gemini: "Gemini",
  lovable: "Lovable AI",
};

const SUGGESTION_GROUPS = [
  {
    label: "Diagnóstico e carteira",
    items: [
      "Faça um diagnóstico mensal completo da minha carteira",
      "Minha carteira está concentrada em algum segmento?",
      "Quais FIIs da minha carteira estão abaixo do preço-teto (DY 8%)?",
    ],
  },
  {
    label: "Renda, metas e alertas",
    items: [
      "Quanto falta para eu atingir minha meta de renda mensal?",
      "Quais proventos tenho a receber (anunciados e estimados)?",
      "Algum dos meus alertas ativos está disparado agora?",
    ],
  },
  {
    label: "Mercado e impostos",
    items: [
      "Quais são os melhores FIIs de logística descontados (P/VP < 1)?",
      "Compare HGLG11 e XPLG11 pelos indicadores disponíveis",
      "Como estão minhas vendas e IR estimado de FIIs neste ano?",
      "Teve algum fato relevante recente nos FIIs da minha carteira?",
    ],
  },
];

function storageKey(userId: string) {
  return `trackfii:ai-chat:${userId}`;
}

function loadMessages(key: string): UiMessage[] {
  if (typeof window === "undefined") return [];
  try {
    const raw = window.localStorage.getItem(key);
    if (!raw) return [];
    const parsed = JSON.parse(raw);
    if (!Array.isArray(parsed)) return [];
    return parsed
      .filter(
        (m): m is UiMessage =>
          m != null &&
          (m.role === "user" || m.role === "assistant") &&
          typeof m.content === "string" &&
          m.content.trim().length > 0,
      )
      .slice(-MAX_STORED_MESSAGES);
  } catch {
    return [];
  }
}

function saveMessages(key: string, messages: UiMessage[]) {
  if (typeof window === "undefined") return;
  try {
    window.localStorage.setItem(key, JSON.stringify(messages.slice(-MAX_STORED_MESSAGES)));
  } catch {
    // Ignore storage quota or private mode failures.
  }
}

function Assistente() {
  const { q } = Route.useSearch();
  const ask = useServerFn(askAssistant);
  const [userKey, setUserKey] = useState<string | null>(null);
  const [messages, setMessages] = useState<UiMessage[]>([]);
  const [input, setInput] = useState(q ?? "");
  const [error, setError] = useState<string | null>(null);
  const [copiedIdx, setCopiedIdx] = useState<number | null>(null);
  const endRef = useRef<HTMLDivElement>(null);

  useEffect(() => {
    let active = true;
    supabase.auth.getUser().then(({ data }) => {
      if (!active || !data.user) return;
      const key = storageKey(data.user.id);
      setUserKey(key);
      setMessages(loadMessages(key));
    });
    return () => {
      active = false;
    };
  }, []);

  useEffect(() => {
    if (q) setInput(q);
  }, [q]);

  useEffect(() => {
    if (userKey) saveMessages(userKey, messages);
  }, [userKey, messages]);

  const send = useMutation({
    mutationFn: (history: ChatMessage[]) => ask({ data: { messages: history } }),
    onSuccess: (res) => {
      if (res.answer) {
        setMessages((m) => [
          ...m,
          res.meta
            ? { role: "assistant", content: res.answer!, meta: res.meta }
            : { role: "assistant", content: res.answer! },
        ]);
      }
      setError(res.error);
    },
    onError: () => setError("O assistente não respondeu agora. Tente novamente."),
  });

  useEffect(() => {
    endRef.current?.scrollIntoView({ behavior: "smooth", block: "end" });
  }, [messages, send.isPending]);

  function toPayload(list: UiMessage[]): ChatMessage[] {
    return list.map((m) => ({ role: m.role, content: m.content }));
  }

  function submit(text: string) {
    const t = text.trim();
    if (!t || send.isPending) return;
    const next: UiMessage[] = [...messages, { role: "user", content: t }];
    setMessages(next);
    setInput("");
    setError(null);
    send.mutate(toPayload(next));
  }

  function retryLast() {
    if (send.isPending || messages.length === 0) return;
    if (messages[messages.length - 1]?.role !== "user") return;
    setError(null);
    send.mutate(toPayload(messages));
  }

  function clearConversation() {
    setMessages([]);
    setError(null);
    if (userKey) {
      try {
        window.localStorage.removeItem(userKey);
      } catch {
        // Ignore storage errors.
      }
    }
  }

  async function copyAnswer(text: string, idx: number) {
    try {
      await navigator.clipboard.writeText(text);
      setCopiedIdx(idx);
      setTimeout(() => setCopiedIdx((cur) => (cur === idx ? null : cur)), 1800);
    } catch {
      // Clipboard API can fail in restricted contexts.
    }
  }

  const canRetry = Boolean(error && messages[messages.length - 1]?.role === "user");

  return (
    <div className="flex min-h-[calc(100vh-10rem)] flex-col">
      <PageHeader
        title="TrackFii AI"
        subtitle="Analista completo da sua carteira: proventos, metas, alertas, preço-teto, fatos e IR"
        action={
          <div className="flex flex-wrap items-center gap-2">
            <Button
              variant="soft"
              size="sm"
              onClick={() =>
                submit(
                  "Faça um diagnóstico mensal completo da minha carteira: resumo, concentração, evolução e próximos proventos, progresso da meta, alertas disparados, preço-teto e fatos relevantes.",
                )
              }
              disabled={send.isPending}
            >
              <Sparkles className="size-4" /> Diagnóstico mensal
            </Button>
            <Button
              variant="soft"
              size="sm"
              onClick={() =>
                submit(
                  "Simule quanto preciso aportar por mês ou no total para atingir minha meta de renda, usando os dados da minha carteira e os FIIs mais bem avaliados no radar.",
                )
              }
              disabled={send.isPending}
            >
              <Calculator className="size-4" /> Simular aporte
            </Button>
            {messages.length > 0 && (
              <Button variant="ghost" size="sm" onClick={clearConversation}>
                <RotateCcw /> Nova conversa
              </Button>
            )}
          </div>
        }
      />

      <div className="flex-1 space-y-4">
        {messages.length === 0 && (
          <div className="surface-highlight p-5">
            <p className="flex items-center gap-2 font-semibold">
              <Sparkles className="size-5 text-primary" /> Analise tudo com os dados reais da sua
              conta
            </p>
            <p className="mt-2 text-sm text-muted-foreground">
              Agora consulto sua carteira, proventos pagos e a receber, meta de renda, alertas
              ativos, preço-teto, vendas/IR estimado, fatos relevantes e filtros de todo o mercado
              (por segmento, desconto em P/VP, DY e score). A conversa fica salva apenas no seu
              navegador. Se a IA estiver indisponível, o app gera um resumo automático com os seus
              dados.
            </p>
            <div className="mt-4 space-y-3">
              {SUGGESTION_GROUPS.map((group) => (
                <div key={group.label}>
                  <p className="mb-1.5 text-[11px] font-semibold uppercase tracking-wide text-muted-foreground">
                    {group.label}
                  </p>
                  <div className="flex flex-wrap gap-2">
                    {group.items.map((s) => (
                      <button
                        key={s}
                        type="button"
                        onClick={() => submit(s)}
                        className="rounded-full border border-border bg-background/40 px-3 py-1.5 text-left text-xs transition-colors hover:border-primary hover:text-primary"
                      >
                        {s}
                      </button>
                    ))}
                  </div>
                </div>
              ))}
            </div>
          </div>
        )}

        {messages.map((m, i) =>
          m.role === "user" ? (
            <div
              key={i}
              className="ml-auto max-w-[85%] whitespace-pre-wrap rounded-2xl rounded-br-sm bg-primary px-4 py-2.5 text-sm text-primary-foreground"
            >
              {m.content}
            </div>
          ) : (
            <div key={i} className="surface max-w-full overflow-x-auto p-4">
              <div className="text-sm leading-relaxed [&_blockquote]:my-2 [&_blockquote]:border-l-2 [&_blockquote]:border-primary/50 [&_blockquote]:pl-3 [&_blockquote]:text-muted-foreground [&_code]:rounded [&_code]:bg-muted [&_code]:px-1 [&_code]:py-0.5 [&_code]:text-xs [&_h1]:mt-3 [&_h1]:text-base [&_h1]:font-semibold [&_h2]:mt-3 [&_h2]:text-sm [&_h2]:font-semibold [&_h3]:mt-2 [&_h3]:text-sm [&_h3]:font-semibold [&_li]:my-0.5 [&_ol]:list-decimal [&_ol]:pl-5 [&_p]:my-2 [&_strong]:text-foreground [&_table]:my-2 [&_table]:w-full [&_td]:border-t [&_td]:border-border [&_td]:px-2 [&_td]:py-1 [&_th]:px-2 [&_th]:py-1 [&_th]:text-left [&_th]:text-xs [&_th]:text-muted-foreground [&_ul]:list-disc [&_ul]:pl-5">
                <ReactMarkdown remarkPlugins={[remarkGfm]}>{m.content}</ReactMarkdown>
              </div>
              <div className="mt-3 flex flex-wrap items-center justify-between gap-2 border-t border-border pt-2.5 text-[11px] text-muted-foreground">
                <div className="flex flex-wrap items-center gap-1.5">
                  {m.meta?.sources && m.meta.sources.length > 0 && (
                    <>
                      <Database className="size-3 shrink-0" />
                      {m.meta.sources.map((src) => (
                        <span
                          key={src}
                          className="rounded-full bg-muted px-2 py-0.5 text-[10px] font-medium"
                        >
                          {src}
                        </span>
                      ))}
                      {m.meta.provider && (
                        <span
                          className="rounded-full border border-border px-2 py-0.5 text-[10px] font-medium"
                          title={
                            m.meta.model
                              ? `Provedor usado nesta resposta: ${m.meta.model}`
                              : "Resposta gerada localmente, sem provedor externo de IA"
                          }
                        >
                          {m.meta.provider === "local"
                            ? "Resumo local (sem IA)"
                            : `IA: ${PROVIDER_LABELS[m.meta.provider] ?? m.meta.provider}`}
                        </span>
                      )}
                      {m.meta.elapsedMs > 0 && (
                        <span className="ml-1 tabular-nums">
                          · {(m.meta.elapsedMs / 1000).toFixed(1)}s
                        </span>
                      )}
                    </>
                  )}
                </div>
                <Button
                  variant="ghost"
                  size="sm"
                  className="h-7 px-2 text-xs"
                  onClick={() => copyAnswer(m.content, i)}
                >
                  {copiedIdx === i ? (
                    <>
                      <Check className="size-3.5 text-gain" /> Copiado
                    </>
                  ) : (
                    <>
                      <Copy className="size-3.5" /> Copiar
                    </>
                  )}
                </Button>
              </div>
            </div>
          ),
        )}

        {send.isPending && (
          <div className="surface inline-flex items-center gap-2 p-4 text-sm text-muted-foreground">
            <Sparkles className="size-4 animate-pulse text-primary" /> Consultando carteira,
            proventos, metas, fatos e mercado…
          </div>
        )}

        {error && (
          <div className="flex flex-wrap items-center justify-between gap-3 rounded-xl border border-loss/30 bg-loss/10 p-3 text-sm">
            <span>{error}</span>
            {canRetry && (
              <Button variant="soft" size="sm" onClick={retryLast} disabled={send.isPending}>
                <RefreshCw className="size-3.5" /> Tentar novamente
              </Button>
            )}
          </div>
        )}
        <div ref={endRef} className="scroll-mb-36 md:scroll-mb-24" />
      </div>

      <form
        className="sticky bottom-20 mt-4 rounded-2xl border border-border bg-background/95 p-2 backdrop-blur lg:bottom-4"
        onSubmit={(e) => {
          e.preventDefault();
          submit(input);
        }}
      >
        <div className="flex items-end gap-2">
          <Textarea
            aria-label="Sua pergunta"
            rows={1}
            maxLength={MAX_INPUT_CHARS}
            placeholder="Pergunte sobre sua carteira, proventos, metas, alertas, IR ou FIIs…"
            className="max-h-40 min-h-10 resize-none border-0 bg-transparent focus-visible:ring-0"
            value={input}
            onChange={(e) => setInput(e.target.value)}
            onKeyDown={(e) => {
              if (e.key === "Enter" && !e.shiftKey) {
                e.preventDefault();
                submit(input);
              }
            }}
          />
          <Button
            type="submit"
            variant="hero"
            size="icon"
            aria-label="Enviar"
            disabled={send.isPending || !input.trim()}
          >
            <Send />
          </Button>
        </div>
        <div className="mt-1 flex items-center justify-between px-2 text-[10px] text-muted-foreground">
          <span>Enter envia · Shift+Enter quebra linha</span>
          {input.length > 1800 && (
            <span className="tabular-nums">
              {input.length}/{MAX_INPUT_CHARS}
            </span>
          )}
        </div>
      </form>
      <p className="mt-2 text-center text-[11px] text-muted-foreground">
        Usa dados da sua carteira autenticada e indicadores públicos do TrackFii. Não é recomendação
        de investimento; confirme decisões fiscais com um contador.
      </p>
    </div>
  );
}
