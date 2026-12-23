import { describe, expect, it, vi } from "vitest";
import {
  callGemini,
  callLovable,
  classifyGeminiFailure,
  DEFAULT_GEMINI_MODEL,
  describeGatewayError,
  extractLovableText,
  generateAssistantText,
  LOVABLE_MODEL,
  normalizeGeminiModel,
  parseGeminiResponse,
  readAssistantProviderConfig,
  type AssistantProviderConfig,
  type LovableGatewayLike,
  type ProviderResult,
} from "./assistant-provider";

function jsonResponse(body: unknown, status = 200): Response {
  return new Response(JSON.stringify(body), {
    status,
    headers: { "Content-Type": "application/json" },
  });
}

function geminiSuccess(text: string) {
  return {
    candidates: [
      {
        content: { role: "model", parts: [{ text }] },
        finishReason: "STOP",
      },
    ],
    usageMetadata: { promptTokenCount: 120, candidatesTokenCount: 45, totalTokenCount: 165 },
  };
}

describe("normalizeGeminiModel", () => {
  it("falls back to the default when empty", () => {
    expect(normalizeGeminiModel(undefined)).toBe(DEFAULT_GEMINI_MODEL);
    expect(normalizeGeminiModel("  ")).toBe(DEFAULT_GEMINI_MODEL);
  });

  it("strips the models/ prefix and unsafe characters", () => {
    expect(normalizeGeminiModel("models/gemini-2.5-pro")).toBe("gemini-2.5-pro");
    expect(normalizeGeminiModel("../gemini-2.5-flash?key=x")).toBe("gemini-2.5-flashkeyx");
  });
});

describe("readAssistantProviderConfig", () => {
  it("returns no providers when neither key is configured", () => {
    expect(readAssistantProviderConfig({})).toEqual({ gemini: null, lovable: false });
  });

  it("reads trimmed keys and optional model from the server env", () => {
    expect(
      readAssistantProviderConfig({
        GEMINI_API_KEY: ' "gem-key" ',
        GEMINI_MODEL: "models/gemini-2.5-pro",
        LOVABLE_API_KEY: "lovable-key",
      }),
    ).toEqual({
      gemini: { apiKey: "gem-key", model: "gemini-2.5-pro" },
      lovable: true,
    });
  });

  it("uses the default Gemini model when GEMINI_MODEL is absent or invalid", () => {
    expect(readAssistantProviderConfig({ GEMINI_API_KEY: "k" }).gemini?.model).toBe(
      DEFAULT_GEMINI_MODEL,
    );
    expect(
      readAssistantProviderConfig({ GEMINI_API_KEY: "k", GEMINI_MODEL: "///" }).gemini?.model,
    ).toBe(DEFAULT_GEMINI_MODEL);
  });
});

describe("parseGeminiResponse", () => {
  it("joins text parts, skips thought parts and reads usage", () => {
    const parsed = parseGeminiResponse({
      candidates: [
        {
          content: {
            parts: [
              { text: "pensando...", thought: true },
              { text: "Olá " },
              { text: "mundo" },
            ],
          },
          finishReason: "STOP",
        },
      ],
      usageMetadata: { promptTokenCount: 10, candidatesTokenCount: 4, totalTokenCount: 14 },
    });
    expect(parsed.text).toBe("Olá mundo");
    expect(parsed.finishReason).toBe("STOP");
    expect(parsed.blockedReason).toBeNull();
    expect(parsed.usage).toEqual({ inputTokens: 10, outputTokens: 4, totalTokens: 14 });
  });

  it("reports a blocked prompt", () => {
    const parsed = parseGeminiResponse({ promptFeedback: { blockReason: "SAFETY" } });
    expect(parsed.blockedReason).toBe("SAFETY");
    expect(parsed.text).toBe("");
  });

  it("tolerates malformed payloads", () => {
    expect(parseGeminiResponse(null)).toEqual({
      text: "",
      finishReason: null,
      blockedReason: null,
      usage: null,
    });
    expect(parseGeminiResponse({ candidates: "bad" }).text).toBe("");
  });
});

describe("classifyGeminiFailure", () => {
  it("maps rate limits, auth failures and transient errors", () => {
    expect(classifyGeminiFailure(429)).toEqual({ reason: "rate_limited", retryable: true });
    expect(classifyGeminiFailure(400, "RESOURCE_EXHAUSTED").reason).toBe("rate_limited");
    expect(classifyGeminiFailure(401)).toEqual({ reason: "unauthorized", retryable: false });
    expect(classifyGeminiFailure(403)).toEqual({ reason: "unauthorized", retryable: false });
    expect(classifyGeminiFailure(503)).toEqual({ reason: "unavailable", retryable: true });
    expect(classifyGeminiFailure(400)).toEqual({ reason: "unavailable", retryable: false });
  });
});

describe("callGemini", () => {
  it("sends the key in a header, uses the right endpoint and returns text with usage", async () => {
    const fetchImpl = vi.fn(async () => jsonResponse(geminiSuccess("Resposta do Gemini")));
    const result = await callGemini({
      apiKey: "secret-key",
      model: "gemini-2.5-flash",
      instructions: "Instruções",
      content: "Pergunta",
      fetchImpl: fetchImpl as unknown as typeof fetch,
    });

    expect(result).toEqual({
      ok: true,
      provider: "gemini",
      model: "gemini-2.5-flash",
      text: "Resposta do Gemini",
      usage: { inputTokens: 120, outputTokens: 45, totalTokens: 165 },
    });
    const [url, init] = fetchImpl.mock.calls[0] as unknown as [string, RequestInit];
    expect(url).toBe(
      "https://generativelanguage.googleapis.com/v1beta/models/gemini-2.5-flash:generateContent",
    );
    expect(url).not.toContain("secret-key");
    expect((init.headers as Record<string, string>)["x-goog-api-key"]).toBe("secret-key");
    const body = JSON.parse(String(init.body)) as Record<string, unknown>;
    expect(body["system_instruction"]).toEqual({ parts: [{ text: "Instruções" }] });
    expect(body["contents"]).toEqual([
      { role: "user", parts: [{ text: "Pergunta" }] },
    ]);
  });

  it("classifies HTTP failures without leaking the key", async () => {
    const fetchImpl = vi.fn(async () =>
      jsonResponse(
        { error: { status: "RESOURCE_EXHAUSTED", message: "Quota exceeded" } },
        429,
      ),
    );
    const result = await callGemini({
      apiKey: "secret-key",
      model: "gemini-2.5-flash",
      instructions: "i",
      content: "c",
      fetchImpl: fetchImpl as unknown as typeof fetch,
    });
    expect(result).toMatchObject({
      ok: false,
      provider: "gemini",
      reason: "rate_limited",
      status: 429,
      code: "RESOURCE_EXHAUSTED",
      retryable: true,
    });
    expect(JSON.stringify(result)).not.toContain("secret-key");
  });

  it("treats 400 API key errors as unauthorized", async () => {
    const fetchImpl = vi.fn(async () =>
      jsonResponse(
        { error: { status: "INVALID_ARGUMENT", message: "API key not valid. Please pass a valid API key." } },
        400,
      ),
    );
    const result = await callGemini({
      apiKey: "bad",
      model: "gemini-2.5-flash",
      instructions: "i",
      content: "c",
      fetchImpl: fetchImpl as unknown as typeof fetch,
    });
    expect(result).toMatchObject({
      ok: false,
      reason: "unauthorized",
      status: 400,
      retryable: false,
    });
  });

  it("returns empty or blocked failures for unusable answers", async () => {
    const emptyFetch = vi.fn(async () => jsonResponse({ candidates: [] }));
    await expect(
      callGemini({
        apiKey: "k",
        model: "gemini-2.5-flash",
        instructions: "i",
        content: "c",
        fetchImpl: emptyFetch as unknown as typeof fetch,
      }),
    ).resolves.toMatchObject({ ok: false, reason: "empty", retryable: false });

    const blockedFetch = vi.fn(async () =>
      jsonResponse({ promptFeedback: { blockReason: "SAFETY" } }),
    );
    await expect(
      callGemini({
        apiKey: "k",
        model: "gemini-2.5-flash",
        instructions: "i",
        content: "c",
        fetchImpl: blockedFetch as unknown as typeof fetch,
      }),
    ).resolves.toMatchObject({ ok: false, reason: "blocked", code: "SAFETY" });
  });

  it("maps network errors to a retryable failure", async () => {
    const fetchImpl = vi.fn(async () => {
      throw new TypeError("fetch failed");
    });
    const result = await callGemini({
      apiKey: "k",
      model: "gemini-2.5-flash",
      instructions: "i",
      content: "c",
      fetchImpl: fetchImpl as unknown as typeof fetch,
    });
    expect(result).toMatchObject({ ok: false, reason: "network", retryable: true });
  });
});

describe("Lovable gateway helpers", () => {
  it("extracts output_text and refusal content like the previous implementation", () => {
    expect(
      extractLovableText([
        {
          type: "message",
          content: [
            { type: "output_text", text: "Olá " },
            { type: "refusal", refusal: "não posso" },
          ],
        },
        { type: "other", content: [{ type: "output_text", text: "ignorar" }] },
      ]),
    ).toBe("Olá não posso");
    expect(extractLovableText(null)).toBe("");
  });

  it("classifies gateway errors by structured fields", () => {
    expect(
      describeGatewayError({ httpStatus: 402, code: "payment_required", retryable: false }),
    ).toEqual({
      ok: false,
      provider: "lovable",
      model: LOVABLE_MODEL,
      reason: "quota",
      status: 402,
      code: "payment_required",
      retryable: false,
    });
    expect(describeGatewayError({ code: "rate_limited", httpStatus: 429 })).toMatchObject({
      reason: "rate_limited",
      status: 429,
    });
    expect(describeGatewayError(new Error("boom"))).toMatchObject({
      reason: "unavailable",
      status: null,
      code: null,
    });
  });

  it("calls the injected gateway and extracts the answer", async () => {
    const generateResponse = vi.fn(async () => ({
      output: [{ type: "message", content: [{ type: "output_text", text: "Resposta Lovable" }] }],
    }));
    const gateway: LovableGatewayLike = { generateResponse };
    const result = await callLovable({
      instructions: "i",
      content: "c",
      gateway,
    });
    expect(result).toEqual({
      ok: true,
      provider: "lovable",
      model: LOVABLE_MODEL,
      text: "Resposta Lovable",
      usage: null,
    });
    expect(generateResponse).toHaveBeenCalledWith(
      {
        model: LOVABLE_MODEL,
        instructions: "i",
        input: [{ role: "user", content: "c" }],
      },
      expect.objectContaining({ signal: expect.any(AbortSignal) }),
    );
  });

  it("returns quota failure when the gateway throws 402 and empty when output has no text", async () => {
    const quotaGateway: LovableGatewayLike = {
      generateResponse: vi.fn(async () => {
        throw { httpStatus: 402, code: "payment_required", retryable: false };
      }),
    };
    await expect(
      callLovable({ instructions: "i", content: "c", gateway: quotaGateway }),
    ).resolves.toMatchObject({ ok: false, reason: "quota", status: 402 });

    const emptyGateway: LovableGatewayLike = {
      generateResponse: vi.fn(async () => ({ output: [] })),
    };
    await expect(
      callLovable({ instructions: "i", content: "c", gateway: emptyGateway }),
    ).resolves.toMatchObject({ ok: false, reason: "empty" });
  });
});

describe("generateAssistantText", () => {
  const geminiQuota: ProviderResult = {
    ok: false,
    provider: "gemini",
    model: DEFAULT_GEMINI_MODEL,
    reason: "quota",
    status: 429,
    code: "RESOURCE_EXHAUSTED",
    retryable: true,
  };
  const lovableSuccess: ProviderResult = {
    ok: true,
    provider: "lovable",
    model: LOVABLE_MODEL,
    text: "Resposta Lovable",
    usage: null,
  };
  const bothConfigured: AssistantProviderConfig = {
    gemini: { apiKey: "gemini-key", model: DEFAULT_GEMINI_MODEL },
    lovable: true,
  };

  it("returns the Gemini answer without calling Lovable when Gemini succeeds", async () => {
    const callGeminiImpl = vi.fn(async (): Promise<ProviderResult> => ({
      ok: true,
      provider: "gemini",
      model: DEFAULT_GEMINI_MODEL,
      text: "Resposta Gemini",
      usage: { inputTokens: 1, outputTokens: 2, totalTokens: 3 },
    }));
    const callLovableImpl = vi.fn(async (): Promise<ProviderResult> => lovableSuccess);
    const result = await generateAssistantText({
      instructions: "i",
      content: "c",
      config: bothConfigured,
      callGeminiImpl,
      callLovableImpl,
    });
    expect(result).toMatchObject({
      ok: true,
      text: "Resposta Gemini",
      provider: "gemini",
      model: DEFAULT_GEMINI_MODEL,
    });
    expect(callLovableImpl).not.toHaveBeenCalled();
  });

  it("falls back to Lovable when Gemini fails and reports the failure", async () => {
    const onFailure = vi.fn();
    const callLovableImpl = vi.fn(async (): Promise<ProviderResult> => lovableSuccess);
    const result = await generateAssistantText({
      instructions: "i",
      content: "c",
      config: bothConfigured,
      callGeminiImpl: vi.fn(async () => geminiQuota),
      callLovableImpl,
      onFailure,
    });
    expect(result).toMatchObject({
      ok: true,
      text: "Resposta Lovable",
      provider: "lovable",
      model: LOVABLE_MODEL,
    });
    expect(result.failures).toEqual([geminiQuota]);
    expect(onFailure).toHaveBeenCalledWith(geminiQuota);
  });

  it("returns ok:false with both failures so the caller can use the local summary", async () => {
    const lovableQuota: ProviderResult = {
      ok: false,
      provider: "lovable",
      model: LOVABLE_MODEL,
      reason: "quota",
      status: 402,
      code: "payment_required",
      retryable: false,
    };
    const result = await generateAssistantText({
      instructions: "i",
      content: "c",
      config: bothConfigured,
      callGeminiImpl: vi.fn(async () => geminiQuota),
      callLovableImpl: vi.fn(async () => lovableQuota),
    });
    expect(result).toEqual({
      ok: false,
      text: null,
      provider: null,
      model: null,
      usage: null,
      failures: [geminiQuota, lovableQuota],
    });
  });

  it("skips unconfigured providers and survives thrown errors", async () => {
    const none = await generateAssistantText({
      instructions: "i",
      content: "c",
      config: { gemini: null, lovable: false },
    });
    expect(none).toMatchObject({ ok: false, failures: [] });

    const callGeminiImpl = vi.fn(async (): Promise<ProviderResult> => {
      throw new Error("unexpected");
    });
    const callLovableImpl = vi.fn(async (): Promise<ProviderResult> => lovableSuccess);
    const { gemini: _gemini, ...rest } = bothConfigured;
    const result = await generateAssistantText({
      instructions: "i",
      content: "c",
      config: { gemini: bothConfigured.gemini, lovable: rest.lovable },
      callGeminiImpl,
      callLovableImpl,
      onFailure: () => {
        throw new Error("logger failed");
      },
    });
    expect(result).toMatchObject({ ok: true, provider: "lovable" });
    expect(result.failures[0]).toMatchObject({
      provider: "gemini",
      reason: "unavailable",
      retryable: true,
    });
  });
});
