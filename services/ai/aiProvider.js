import { env } from "../../config/env.js";
import AppError from "../../utils/AppError.js";

const createProviderError = (code, message = "AI provider is temporarily unavailable.") => {
  const error = new AppError(503, message);
  error.aiErrorCode = code;
  return error;
};

const classifyHttpFailure = (status) => {
  if (status === 401 || status === 403) return "invalid-api-key";
  if (status === 404) return "model-not-found";
  if (status === 429) return "rate-limited";
  if (status >= 500) return "provider-error";
  return "request-rejected";
};

const logAiDiagnostic = ({ provider, model, code, status }) => {
  const statusPart = status ? ` status=${status}` : "";
  console.error(
    `AI provider failure: provider=${provider || "unknown"} model=${model || "unset"} code=${code}${statusPart}`
  );
};

export const requestAiCompletion = async ({
  messages,
  temperature = 0,
  maxTokens = 200,
  responseFormat,
  provider = env.AI_PROVIDER,
  apiKey = env.AI_API_KEY,
  baseUrl = env.AI_BASE_URL,
  model = env.AI_MODEL,
  timeoutMs = env.AI_MODERATION_TIMEOUT_MS,
  signal,
  fetchImpl = globalThis.fetch
} = {}) => {
  const normalizedProvider =
    typeof provider === "string" ? provider.trim().toLowerCase() : "";

  if (typeof apiKey !== "string" || !apiKey.trim()) {
    logAiDiagnostic({ provider: normalizedProvider, model, code: "missing-api-key" });
    throw createProviderError("missing-api-key");
  }

  if (
    !Array.isArray(messages) ||
    messages.length === 0 ||
    !messages.every(
      (message) =>
        message &&
        ["system", "user", "assistant"].includes(message.role) &&
        typeof message.content === "string"
    ) ||
    !Number.isFinite(temperature) ||
    !Number.isSafeInteger(maxTokens) ||
    maxTokens < 1 ||
    !["openai", "gemini"].includes(normalizedProvider) ||
    typeof baseUrl !== "string" ||
    !baseUrl.trim() ||
    typeof model !== "string" ||
    !model.trim() ||
    !Number.isSafeInteger(timeoutMs) ||
    timeoutMs < 1 ||
    typeof fetchImpl !== "function"
  ) {
    logAiDiagnostic({ provider: normalizedProvider, model, code: "invalid-configuration" });
    throw createProviderError("invalid-configuration");
  }

  let endpoint;
  try {
    const providerUrl = new URL(baseUrl);
    if (
      !["http:", "https:"].includes(providerUrl.protocol) ||
      providerUrl.username ||
      providerUrl.password ||
      providerUrl.search ||
      providerUrl.hash
    ) {
      throw new Error("Invalid AI provider URL");
    }
    const base = providerUrl.toString().replace(/\/+$/, "");
    endpoint =
      normalizedProvider === "gemini"
        ? `${base}/models/${encodeURIComponent(model)}:generateContent`
        : `${base}/chat/completions`;
  } catch {
    logAiDiagnostic({ provider: normalizedProvider, model, code: "invalid-url" });
    throw createProviderError("invalid-url");
  }

  const systemMessages = messages
    .filter(({ role }) => role === "system")
    .map(({ content }) => content);
  const conversationalMessages = messages
    .filter(({ role }) => role !== "system")
    .map(({ role, content }) => ({
      role: role === "assistant" ? "model" : "user",
      parts: [{ text: content }]
    }));
  if (conversationalMessages.length === 0) {
    logAiDiagnostic({ provider: normalizedProvider, model, code: "invalid-configuration" });
    throw createProviderError("invalid-configuration");
  }

  const requestBody =
    normalizedProvider === "gemini"
      ? {
          ...(systemMessages.length > 0
            ? {
                systemInstruction: {
                  parts: [{ text: systemMessages.join("\n") }]
                }
              }
            : {}),
          contents: conversationalMessages,
          generationConfig: {
            temperature,
            maxOutputTokens: maxTokens,
            ...(responseFormat?.type === "json_object"
              ? { responseMimeType: "application/json" }
              : {})
          }
        }
      : {
          model,
          temperature,
          max_tokens: maxTokens,
          ...(responseFormat ? { response_format: responseFormat } : {}),
          messages
        };

  const controller = new AbortController();
  const abortRequest = () => controller.abort(signal?.reason);
  if (signal?.aborted) {
    abortRequest();
  } else {
    signal?.addEventListener("abort", abortRequest, { once: true });
  }
  const timeout = setTimeout(() => controller.abort(), timeoutMs);

  try {
    const response = await fetchImpl(endpoint, {
      method: "POST",
      headers: {
        ...(normalizedProvider === "gemini"
          ? { "x-goog-api-key": apiKey }
          : { authorization: `Bearer ${apiKey}` }),
        "content-type": "application/json"
      },
      body: JSON.stringify(requestBody),
      signal: controller.signal
    });

    if (!response?.ok) {
      const code = classifyHttpFailure(response?.status || 0);
      logAiDiagnostic({
        provider: normalizedProvider,
        model,
        code,
        status: response?.status
      });
      throw createProviderError(code);
    }

    const payload = await response.json();
    const content =
      normalizedProvider === "gemini"
        ? payload?.candidates?.[0]?.content?.parts
            ?.map((part) => part?.text)
            .filter((text) => typeof text === "string")
            .join("")
        : payload?.choices?.[0]?.message?.content;
    if (typeof content !== "string" || !content.trim()) {
      logAiDiagnostic({ provider: normalizedProvider, model, code: "invalid-response" });
      throw createProviderError("invalid-response");
    }

    return content.trim();
  } catch (error) {
    if (error instanceof AppError) {
      throw error;
    }
    const isTimeout = error?.name === "AbortError";
    const code = isTimeout ? "timeout" : "provider-error";
    logAiDiagnostic({ provider: normalizedProvider, model, code });
    throw createProviderError(code);
  } finally {
    clearTimeout(timeout);
    signal?.removeEventListener("abort", abortRequest);
  }
};
