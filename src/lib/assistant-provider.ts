// Server-side AI providers for TrackFii AI. No framework imports here, so the adapters and
// failure classification are covered by assistant-provider.test.ts. API keys are read from
// server-only environment variables (GEMINI_API_KEY and LOVABLE_API_KEY) and never leave the server.

import { normalizeApiToken } from "./quotes";

export type TextProviderId = "gemini" | "lovable";

export interface ProviderUsage {
  inputTokens: number | null;
  outputTokens: number | null;
  totalTokens: number | null;
}

export interface ProviderSuccess {
  ok: true;
  provider: TextProviderId;
  model: string;
  text: string;
  usage: ProviderUsage | null;
}

export type ProviderFailureReason =
  | "rate_limited"
  | "quota"
  | "unauthorized"
  | "timeout"
  | "network"
  | "empty"
  | "blocked"
  | "invalid_response"
  | "unavailable";

export interface ProviderFailure {
  ok: false;
  provider: TextProviderId;
  model: string;
  reason: ProviderFailureReason;
  status: number | null;
  code: string | null;
  retryable: boolean;
}

export type ProviderResult = ProviderSuccess | ProviderFailure;

export interface GeminiConfig {
  apiKey: string;
  model: string;
}

export interface AssistantProviderConfig {
  gemini: GeminiConfig | null;
  lovable: boolean;
}

export type AssistantGenerationResult =
  | {
      ok: true;
      text: string;
      provider: TextProviderId;
      model: string;
      usage: ProviderUsage | null;
      failures: ProviderFailure[];
    }
  | {
      ok: false;
      text: null;
      provider: null;
      model: null;
      usage: null;
      failures: ProviderFailure[];
    };

export const DEFAULT_GEMINI_MODEL = "gemini-2.5-flash";
export const LOVABLE_MODEL = "openai/gpt-5.4-mini";

const GEMINI_ENDPOINT = "https://generativelanguage.googleapis.com/v1beta/models";
const GEMINI_TIMEOUT_MS = 30_000;
const LOVABLE_TIMEOUT_MS = 45_000;

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null;
}

function asString(value: unknown): string | null {
  return typeof value === "string" && value.trim() !== "" ? value : null;
}

function asNumber(value: unknown): number | null {
  return typeof value === "number" && Number.isFinite(value) ? value : null;
}

/** Strips a "models/" prefix and unsafe path characters from GEMINI_MODEL. */
export function normalizeGeminiModel(raw: string | null | undefined): string {
  const cleaned = String(raw ?? "")
    .trim()
    .replace(/^models\//i, "")
    .replace(/[^A-Za-z0-9._-]/g, "")
    .replace(/^[._-]+/, "");
  return cleaned || DEFAULT_GEMINI_MODEL;
}

/**
 * Reads the AI provider settings from server-only env vars. The Gemini free tier needs its own
 * GEMINI_API_KEY; GEMINI_MODEL is optional. The Lovable gateway stays available as fallback when
 * LOVABLE_API_KEY is present.
 */
export function readAssistantProviderConfig(
  env: Record<string, string | undefined> = process.env,
): AssistantProviderConfig {
  const geminiKey = normalizeApiToken(env["GEMINI_API_KEY"]);
  const lovableKey = normalizeApiToken(env["LOVABLE_API_KEY"]);
  return {
    gemini: geminiKey
      ? { apiKey: geminiKey, model: normalizeGeminiModel(env["GEMINI_MODEL"]) }
      : null,
    lovable: Boolean(lovableKey),
  };
}

export function buildGeminiRequestBody(instructions: string, content: string) {
  return {
    system_instruction: { parts: [{ text: instructions }] },
    contents: [{ role: "user", parts: [{ text: content }] }],
    generationConfig: {
      temperature: 0.3,
      maxOutputTokens: 4096,
    },
  };
}

export interface ParsedGeminiResponse {
  text: string;
  finishReason: string | null;
  blockedReason: string | null;
  usage: ProviderUsage | null;
}

/** Extracts text and usage from a Generative Language API response without trusting its shape. */
export function parseGeminiResponse(payload: unknown): ParsedGeminiResponse {
  const root = isRecord(payload) ? payload : null;
  const usageRoot = root && isRecord(root["usageMetadata"]) ? root["usageMetadata"] : null;
  const inputTokens = usageRoot ? asNumber(usageRoot["promptTokenCount"]) : null;
  const outputTokens = usageRoot ? asNumber(usageRoot["candidatesTokenCount"]) : null;
  const totalTokens = usageRoot ? asNumber(usageRoot["totalTokenCount"]) : null;
  const usage =
    inputTokens == null && outputTokens == null && totalTokens == null
      ? null
      : { inputTokens, outputTokens, totalTokens };

  const feedback = root && isRecord(root["promptFeedback"]) ? root["promptFeedback"] : null;
  const blockedReason = feedback ? asString(feedback["blockReason"]) : null;

  const candidates = root && Array.isArray(root["candidates"]) ? root["candidates"] : [];
  const first = candidates.length > 0 && isRecord(candidates[0]) ? candidates[0] : null;
  const content = first && isRecord(first["content"]) ? first["content"] : null;
  const parts = content && Array.isArray(content["parts"]) ? content["parts"] : [];
  const text = parts
    .map((part) => (isRecord(part) ? part : null))
    .filter((part): part is Record<string, unknown> => part != null && part["thought"] !== true)
    .map((part) => asString(part["text"]) ?? "")
    .join("")
    .trim();
  const finishReason = first ? asString(first["finishReason"]) : null;

  return { text, finishReason, blockedReason, usage };
}

function geminiApiError(payload: unknown): { status: string | null; message: string | null } {
  if (!isRecord(payload) || !isRecord(payload["error"])) {
    return { status: null, message: null };
  }
  const error = payload["error"];
  return { status: asString(error["status"]), message: asString(error["message"]) };
}

export function classifyGeminiFailure(
  httpStatus: number | null,
  apiStatus: string | null = null,
): { reason: ProviderFailureReason; retryable: boolean } {
  const normalized = apiStatus?.toUpperCase() ?? "";
  if (httpStatus === 429 || normalized === "RESOURCE_EXHAUSTED") {
    return { reason: "rate_limited", retryable: true };
  }
  if (httpStatus === 402) return { reason: "quota", retryable: false };
  if (
    httpStatus === 401 ||
    httpStatus === 403 ||
    normalized === "UNAUTHENTICATED" ||
    normalized === "PERMISSION_DENIED"
  ) {
    return { reason: "unauthorized", retryable: false };
  }
  if (httpStatus === 408 || httpStatus === 504 || normalized === "DEADLINE_EXCEEDED") {
    return { reason: "timeout", retryable: true };
  }
  if ((httpStatus != null && httpStatus >= 500) || normalized === "UNAVAILABLE") {
    return { reason: "unavailable", retryable: true };
  }
  return { reason: "unavailable", retryable: false };
}

function isTimeoutError(error: unknown): boolean {
  if (!(error instanceof Error)) return false;
  return error.name === "TimeoutError" || error.name === "AbortError";
}

export interface GeminiCallParams {
  apiKey: string;
  model: string;
  instructions: string;
  content: string;
  timeoutMs?: number;
  fetchImpl?: typeof fetch;
}

/**
 * Calls the Google Gemini free-tier API directly with fetch. The key goes in the x-goog-api-key
 * header (not the URL) so it does not end up in request URLs or logs.
 */
export async function callGemini(params: GeminiCallParams): Promise<ProviderResult> {
  const model = normalizeGeminiModel(params.model);
  const fetchImpl = params.fetchImpl ?? fetch;
  const url = `${GEMINI_ENDPOINT}/${encodeURIComponent(model)}:generateContent`;

  let response: Response;
  try {
    response = await fetchImpl(url, {
      method: "POST",
      headers: {
        "Content-Type": "application/json",
        "x-goog-api-key": params.apiKey,
      },
      body: JSON.stringify(buildGeminiRequestBody(params.instructions, params.content)),
      signal: AbortSignal.timeout(params.timeoutMs ?? GEMINI_TIMEOUT_MS),
    });
  } catch (error) {
    return {
      ok: false,
      provider: "gemini",
      model,
      reason: isTimeoutError(error) ? "timeout" : "network",
      status: null,
      code: null,
      retryable: true,
    };
  }

  let bodyText = "";
  try {
    bodyText = await response.text();
  } catch {
    bodyText = "";
  }
  let payload: unknown = null;
  try {
    payload = bodyText ? JSON.parse(bodyText) : null;
  } catch {
    payload = null;
  }

  if (!response.ok) {
    const api = geminiApiError(payload);
    const classified = classifyGeminiFailure(response.status, api.status);
    const invalidKey =
      response.status === 400 && /api[ _-]?key/i.test(api.message ?? "") ? "unauthorized" : null;
    return {
      ok: false,
      provider: "gemini",
      model,
      reason: invalidKey ?? classified.reason,
      status: response.status,
      code: api.status,
      retryable: invalidKey ? false : classified.retryable,
    };
  }

  const parsed = parseGeminiResponse(payload);
  if (parsed.blockedReason) {
    return {
      ok: false,
      provider: "gemini",
      model,
      reason: "blocked",
      status: response.status,
      code: parsed.blockedReason,
      retryable: false,
    };
  }
  if (!parsed.text) {
    return {
      ok: false,
      provider: "gemini",
      model,
      reason: "empty",
      status: response.status,
      code: parsed.finishReason,
      retryable: false,
    };
  }
  return {
    ok: true,
    provider: "gemini",
    model,
    text: parsed.text,
    usage: parsed.usage,
  };
}

/** Mirrors the previous Response API extraction so the Lovable fallback keeps the same output. */
export function extractLovableText(output: unknown): string {
  if (!Array.isArray(output)) return "";
  return output
    .flatMap((item) => {
      if (!isRecord(item) || item["type"] !== "message") return [];
      const content = Array.isArray(item["content"]) ? item["content"] : [];
      return content.map((part) => {
        if (!isRecord(part)) return "";
        if (part["type"] === "output_text") return asString(part["text"]) ?? "";
        if (part["type"] === "refusal") return asString(part["refusal"]) ?? "";
        return "";
      });
    })
    .join("")
    .trim();
}

const GATEWAY_CODE_REASONS: Record<string, ProviderFailureReason> = {
  payment_required: "quota",
  rate_limited: "rate_limited",
  authentication_error: "unauthorized",
  permission_denied: "unauthorized",
  timeout: "timeout",
  network_error: "network",
  cancelled: "unavailable",
  configuration_error: "unavailable",
  invalid_response: "invalid_response",
  request_rejected: "unavailable",
  operation_failed: "unavailable",
  unknown: "unavailable",
};

/** Classifies a GatewayError by its structured fields; never logs or returns the API key. */
export function describeGatewayError(
  error: unknown,
  model: string = LOVABLE_MODEL,
): ProviderFailure {
  const rec = isRecord(error) ? error : null;
  const status = rec ? (asNumber(rec["httpStatus"]) ?? asNumber(rec["status"])) : null;
  const code = rec ? asString(rec["code"]) : null;
  const retryable = rec ? rec["retryable"] === true : false;
  const reason =
    (code ? GATEWAY_CODE_REASONS[code] : undefined) ??
    classifyGeminiFailure(status).reason;
  return {
    ok: false,
    provider: "lovable",
    model,
    reason,
    status,
    code,
    retryable,
  };
}

export interface LovableGatewayLike {
  generateResponse: (
    payload: {
      model: typeof LOVABLE_MODEL;
      instructions: string;
      input: { role: "user"; content: string }[];
    },
    options?: { signal?: AbortSignal },
  ) => Promise<{ output: unknown }>;
}

export interface LovableCallParams {
  instructions: string;
  content: string;
  timeoutMs?: number;
  gateway?: LovableGatewayLike;
}

/** Lovable AI gateway fallback (Responses API). The SDK reads LOVABLE_API_KEY on the server. */
export async function callLovable(params: LovableCallParams): Promise<ProviderResult> {
  let gateway = params.gateway;
  if (!gateway) {
    try {
      const mod = await import("@lovable.dev/ai-gateway");
      gateway = {
        generateResponse: (payload, options) => mod.generateResponse(payload, options),
      };
    } catch {
      return {
        ok: false,
        provider: "lovable",
        model: LOVABLE_MODEL,
        reason: "unavailable",
        status: null,
        code: "missing_sdk",
        retryable: false,
      };
    }
  }

  try {
    const res = await gateway.generateResponse(
      {
        model: LOVABLE_MODEL,
        instructions: params.instructions,
        input: [{ role: "user", content: params.content }],
      },
      { signal: AbortSignal.timeout(params.timeoutMs ?? LOVABLE_TIMEOUT_MS) },
    );
    const text = extractLovableText(res.output);
    if (!text) {
      return {
        ok: false,
        provider: "lovable",
        model: LOVABLE_MODEL,
        reason: "empty",
        status: null,
        code: null,
        retryable: false,
      };
    }
    return { ok: true, provider: "lovable", model: LOVABLE_MODEL, text, usage: null };
  } catch (error) {
    return describeGatewayError(error);
  }
}

async function safelyAttempt(
  provider: TextProviderId,
  model: string,
  run: () => Promise<ProviderResult>,
): Promise<ProviderResult> {
  try {
    return await run();
  } catch {
    return {
      ok: false,
      provider,
      model,
      reason: "unavailable",
      status: null,
      code: null,
      retryable: true,
    };
  }
}

export interface GenerateAssistantTextParams {
  instructions: string;
  content: string;
  config: AssistantProviderConfig;
  onFailure?: (failure: ProviderFailure) => void;
  callGeminiImpl?: typeof callGemini;
  callLovableImpl?: typeof callLovable;
}

/**
 * Tries Gemini first (free key) and the Lovable gateway as fallback. Returns ok:false when every
 * configured provider fails, so the caller can build a deterministic local summary instead of
 * surfacing a provider billing error to the user.
 */
export async function generateAssistantText(
  params: GenerateAssistantTextParams,
): Promise<AssistantGenerationResult> {
  const failures: ProviderFailure[] = [];
  const noteFailure = (failure: ProviderFailure) => {
    failures.push(failure);
    try {
      params.onFailure?.(failure);
    } catch {
      // Logging must never break the fallback chain.
    }
  };

  if (params.config.gemini) {
    const model = normalizeGeminiModel(params.config.gemini.model);
    const result = await safelyAttempt("gemini", model, () =>
      (params.callGeminiImpl ?? callGemini)({
        apiKey: params.config.gemini!.apiKey,
        model,
        instructions: params.instructions,
        content: params.content,
      }),
    );
    if (result.ok) {
      return {
        ok: true,
        text: result.text,
        provider: result.provider,
        model: result.model,
        usage: result.usage,
        failures,
      };
    }
    noteFailure(result);
  }

  if (params.config.lovable) {
    const result = await safelyAttempt("lovable", LOVABLE_MODEL, () =>
      (params.callLovableImpl ?? callLovable)({
        instructions: params.instructions,
        content: params.content,
      }),
    );
    if (result.ok) {
      return {
        ok: true,
        text: result.text,
        provider: result.provider,
        model: result.model,
        usage: result.usage,
        failures,
      };
    }
    noteFailure(result);
  }

  return {
    ok: false,
    text: null,
    provider: null,
    model: null,
    usage: null,
    failures,
  };
}
