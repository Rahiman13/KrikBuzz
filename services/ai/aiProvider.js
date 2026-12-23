import { env } from "../../config/env.js";
import AppError from "../../utils/AppError.js";

const providerUnavailable = () =>
  new AppError(503, "AI provider is temporarily unavailable.");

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
    !["openai", "gemini"].includes(provider) ||
    typeof apiKey !== "string" ||
    !apiKey.trim() ||
    typeof baseUrl !== "string" ||
    !baseUrl.trim() ||
    typeof model !== "string" ||
    !model.trim() ||
    !Number.isSafeInteger(timeoutMs) ||
    timeoutMs < 1 ||
    typeof fetchImpl !== "function"
  ) {
    throw providerUnavailable();
  }

  let endpoint;
  const normalizedProvider = provider.trim().toLowerCase();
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
    throw providerUnavailable();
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
    throw providerUnavailable();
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
      throw providerUnavailable();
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
      throw providerUnavailable();
    }

    return content.trim();
  } catch (error) {
    if (error instanceof AppError) {
      throw error;
    }
    throw providerUnavailable();
  } finally {
    clearTimeout(timeout);
    signal?.removeEventListener("abort", abortRequest);
  }
};