import { createOpenAICompatible } from "@ai-sdk/openai-compatible";
import {
  APICallError,
  wrapLanguageModel,
  type LanguageModelMiddleware,
} from "ai";
import { createBoundedFetch } from "@checkstack/backend-api";
import {
  DEFAULT_AI_MODEL_FAMILY,
  type AiModelFamily,
  type OpenAiCompatibleConnection,
} from "@checkstack/ai-common";

/**
 * The most a model service may answer, streamed or not. Far above any real
 * answer (a streamed token costs a few hundred bytes), so only a broken or
 * hostile endpoint reaches it.
 */
export const MAX_MODEL_ANSWER_BYTES = 64 * 1024 * 1024;

type WrappedModel = ReturnType<typeof wrapLanguageModel>;

/**
 * A read that fails in the middle of a streamed answer (the size bound, a
 * dropped connection) becomes an `error` part. Thrown, it would end the stream
 * without `streamText` ever reporting or recording it. An abort stays thrown.
 */
const readErrorsAsParts: LanguageModelMiddleware = {
  specificationVersion: "v3",
  async wrapStream({ doStream, params }) {
    const { stream, ...rest } = await doStream();
    const reader = stream.getReader();
    type Part = Awaited<ReturnType<typeof reader.read>>["value"];
    return {
      ...rest,
      stream: new ReadableStream<NonNullable<Part>>({
        async pull(controller) {
          try {
            const { done, value } = await reader.read();
            if (done) controller.close();
            else controller.enqueue(value);
          } catch (error) {
            if (params.abortSignal?.aborted) throw error;
            controller.enqueue({ type: "error", error });
            controller.close();
          }
        },
        cancel: (reason) => reader.cancel(reason),
      }),
    };
  },
};

/**
 * Resolve the connection's declared model family (defaulting to `"generic"`).
 *
 * This is the Phase-3 SEAM: downstream code can branch on the family (lighter
 * prompt wording for capable families, future caching-breakpoint placement)
 * WITHOUT inferring it from the model-id string (which is brittle). The
 * transport is identical for every family today — `@ai-sdk/openai-compatible`
 * over `/chat/completions`.
 *
 * IMPORTANT: a declared `"anthropic"` family does NOT enable native Anthropic
 * features (adaptive thinking, prompt-caching headers, `refusal` handling).
 * Those are not part of the chat-completions request shape; they require either
 * a native Anthropic provider or a gateway that forwards `anthropic-beta` /
 * `cache-control`. That is a GATEWAY capability and is intentionally out of
 * scope here — this seam only records the operator's declared intent.
 */
export function resolveModelFamily({
  connection,
}: {
  connection: OpenAiCompatibleConnection;
}): AiModelFamily {
  return connection.modelFamily ?? DEFAULT_AI_MODEL_FAMILY;
}

/**
 * Build a provider-agnostic language model from an OpenAI-compatible connection
 * (decision §14.6). The `baseURL` override is what makes this work against
 * OpenAI, Azure, OpenRouter, Ollama, vLLM, LM Studio, etc. - any endpoint that
 * speaks the OpenAI CHAT-COMPLETIONS wire format.
 *
 * Why `@ai-sdk/openai-compatible` and NOT `@ai-sdk/openai`: the strict OpenAI
 * provider (`@ai-sdk/openai` v3) defaults to OpenAI's `/responses` API, which
 * sends `reasoning` / `reasoning_text` message parts that third-party gateways
 * (OpenRouter, DeepSeek, Ollama, ...) do not implement - they reject it with
 * HTTP 400 `invalid_prompt` "Invalid Responses API request". The compatible
 * provider talks plain `/chat/completions` and omits OpenAI-only request fields,
 * which is exactly what an "OpenAI-compatible connection" needs.
 *
 * CRITICAL (security): the credential (`apiKey`) is read here, on the BACKEND,
 * and handed to the SDK provider (as a `Bearer` Authorization header). It never
 * crosses an RPC/DTO boundary to the browser - the chat UI only ever receives
 * streamed tokens + tool events.
 *
 * The requested model id is ALWAYS coerced through {@link resolveModelId}
 * against the connection's `availableModels` allowlist, so a model id from the
 * wire (untrusted) can never bypass the per-integration model/cost control. The
 * model id used by the provider is the resolved one, never the raw request.
 */
export function buildLanguageModel({
  connection,
  model,
  maxAnswerBytes = MAX_MODEL_ANSWER_BYTES,
}: {
  connection: OpenAiCompatibleConnection;
  /** Conversation-selected model id; revalidated against the connection. */
  model?: string;
  /** Lowered by tests only. */
  maxAnswerBytes?: number;
}): WrappedModel {
  const provider = createOpenAICompatible({
    name: "checkstack-openai-compatible",
    baseURL: connection.baseUrl,
    apiKey: connection.apiKey,
    // An `APICallError`, so it is shown and logged like every other error of
    // the service, and not retried.
    fetch: createBoundedFetch({
      maxResponseBytes: maxAnswerBytes,
      tooLarge: ({ response }) =>
        new APICallError({
          message: `The answer of the AI connection is larger than ${Math.round(maxAnswerBytes / (1024 * 1024))} MB and was cut off.`,
          url: response.url,
          requestBodyValues: {},
          statusCode: response.status,
          isRetryable: false,
        }),
    }),
  });
  const modelId = resolveModelId({ connection, requested: model });
  // SEAM: the declared model family is resolved here so a future branch (e.g.
  // family-specific provider options or caching hints) has a single threading
  // point. Today it does not alter the request — the transport is the same
  // chat-completions API for every family — but resolving it keeps the seam
  // wired rather than dead. See resolveModelFamily for why native Anthropic
  // features are intentionally NOT enabled by a declared family.
  void resolveModelFamily({ connection });
  // `.chatModel` pins the `/chat/completions` API (see the Responses-API note
  // above), the lingua franca every OpenAI-compatible gateway supports.
  return wrapLanguageModel({
    model: provider.chatModel(modelId),
    middleware: readErrorsAsParts,
  });
}

/**
 * `model`, asked to answer with a tool call. The service is told so, and the
 * SDK is not: given `toolChoice: "required"` itself, the SDK throws away an
 * answer without a tool call, together with its text and its token usage. The
 * caller has to see both, to use or retry the answer and to count the tokens.
 */
export function requiringToolCall({
  model,
}: {
  model: WrappedModel;
}): WrappedModel {
  return wrapLanguageModel({
    model,
    middleware: {
      specificationVersion: "v3",
      transformParams: async ({ params }) => ({
        ...params,
        toolChoice: { type: "required" },
      }),
    },
  });
}

/**
 * Resolve the effective model id for a conversation against the connection's
 * allowlist (§14.6). A requested model not in a non-empty `availableModels`
 * allowlist falls back to `defaultModel` (the model picker is constrained UI
 * side, but the model is untrusted input from the wire, so we re-check).
 */
export function resolveModelId({
  connection,
  requested,
}: {
  connection: OpenAiCompatibleConnection;
  requested?: string;
}): string {
  if (!requested) return connection.defaultModel;
  const allow = connection.availableModels;
  if (allow && allow.length > 0 && !allow.includes(requested)) {
    return connection.defaultModel;
  }
  return requested;
}
