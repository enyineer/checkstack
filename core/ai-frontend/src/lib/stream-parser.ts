/**
 * DOM-free parser for the AI-SDK UI message SSE stream (Phase 4 chat).
 *
 * The backend streams the Vercel-AI-SDK UI message stream as Server-Sent
 * Events: lines of `data: <json>` separated by blank lines. This module turns a
 * byte stream into incremental, typed chat events WITHOUT touching the DOM, so
 * the streaming logic is unit-testable under `bun test` (which CI runs from the
 * repo root WITHOUT happy-dom). React components consume these events; they are
 * never tested via render.
 */
import type {
  AiChangeRow as ChangeRow,
  AiPreviewDetail as PreviewDetail,
} from "@checkstack/ai-common";

/** A confirm card emitted when a mutate/destructive tool was proposed. */
export interface ConfirmCard {
  toolName: string;
  effect: "mutate" | "destructive";
  summary: string;
  token: string;
  payload: unknown;
  /** What an update changes, in words: one row per field. */
  changes?: ChangeRow[];
  /** Readable rows of what apply will do (shown instead of the raw payload). */
  details?: PreviewDetail[];
  expiresAt: string;
}

/**
 * An "applied" card emitted when a mutate tool AUTO-APPLIED (auto mode): the
 * change already took effect, so it is read-only. Surfaced so the operator
 * ALWAYS sees what changed/created, even when no confirmation was required.
 */
export interface AppliedCard {
  toolName: string;
  summary: string;
  /** What an auto-applied update changed, in words: one row per field. */
  changes?: ChangeRow[];
  /** Readable rows of what was applied (shown instead of the raw result). */
  details?: PreviewDetail[];
  /** The applied result (e.g. the created/updated object), for display. */
  result: unknown;
}

/** One clickable answer to a {@link QuestionCard}. */
export interface QuestionOption {
  label: string;
  /** Sent back as the operator's reply when this option is clicked. */
  value: string;
}

/**
 * A question card emitted when the model asked the operator a discrete-choice
 * question via the `askOperator` tool. The UI renders the options as clickable
 * chips; clicking one sends its `value` as the operator's next message.
 */
export interface QuestionCard {
  question: string;
  options: QuestionOption[];
  /** Whether the operator may also type a free-text answer. */
  allowFreeText: boolean;
}

/**
 * Incremental events surfaced to the chat UI. Tool events carry the SDK's
 * `toolCallId` so the reducer can correlate a tool call with its later result /
 * error / confirm-card chunk and render them as one ordered, in-place part.
 */
export type ChatStreamEvent =
  | { type: "text-delta"; delta: string }
  | { type: "tool-call"; toolCallId: string; toolName: string }
  | { type: "tool-result"; toolCallId: string }
  | { type: "tool-error"; toolCallId: string; toolName?: string; message: string }
  | { type: "confirm-card"; toolCallId: string; card: ConfirmCard }
  | { type: "applied-card"; toolCallId: string; card: AppliedCard }
  | { type: "question-card"; toolCallId: string; card: QuestionCard }
  // A new agent step (model round) began. The SDK emits one `start-step` per
  // round; we surface it so the UI can show a live, server-driven progress
  // heartbeat ("Working... step N") in the gaps between tool calls, which is how
  // an operator tells a slow-but-progressing turn from a stuck one.
  | { type: "step-start" }
  // The server is shutting down (rolling deploy) and ended this stream on
  // purpose. NOT an error: the partial answer is kept and the UI offers to
  // resume, which a surviving server then answers.
  | { type: "server-restarting" }
  | { type: "error"; message: string }
  | { type: "done" };

/** True when the value is a record (object), narrowing `unknown` safely. */
function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null;
}

/** Narrow a parsed JSON value into change rows if it has the shape. */
function asChangeRows(value: unknown): ChangeRow[] | undefined {
  if (!Array.isArray(value)) return undefined;
  const rows: ChangeRow[] = [];
  for (const entry of value) {
    if (!isRecord(entry) || typeof entry.label !== "string") continue;
    rows.push({
      label: entry.label,
      ...(typeof entry.before === "string" ? { before: entry.before } : {}),
      ...(typeof entry.after === "string" ? { after: entry.after } : {}),
      ...(entry.multiline === true ? { multiline: true } : {}),
    });
  }
  return rows.length > 0 ? rows : undefined;
}

function asPreviewDetails(value: unknown): PreviewDetail[] | undefined {
  if (!Array.isArray(value)) return undefined;
  const rows: PreviewDetail[] = [];
  for (const entry of value) {
    if (
      isRecord(entry) &&
      typeof entry.label === "string" &&
      typeof entry.value === "string"
    ) {
      rows.push({
        label: entry.label,
        value: entry.value,
        ...(entry.multiline === true ? { multiline: true } : {}),
      });
    }
  }
  return rows.length > 0 ? rows : undefined;
}

/** Narrow a parsed JSON object into a ConfirmCard if it has the shape. */
export function asConfirmCard(value: unknown): ConfirmCard | undefined {
  if (!isRecord(value)) return undefined;
  if (value.__confirm !== true) return undefined;
  const { toolName, effect, summary, token, payload, expiresAt } = value;
  if (
    typeof toolName !== "string" ||
    (effect !== "mutate" && effect !== "destructive") ||
    typeof summary !== "string" ||
    typeof token !== "string" ||
    typeof expiresAt !== "string"
  ) {
    return undefined;
  }
  return {
    toolName,
    effect,
    summary,
    token,
    payload,
    changes: asChangeRows(value.changes),
    details: asPreviewDetails(value.details),
    expiresAt,
  };
}

/** Narrow a parsed JSON object into an AppliedCard (auto-applied result). */
export function asAppliedCard(value: unknown): AppliedCard | undefined {
  if (!isRecord(value)) return undefined;
  if (value.__applied !== true) return undefined;
  const { toolName, summary, result } = value;
  if (typeof toolName !== "string" || typeof summary !== "string") {
    return undefined;
  }
  return {
    toolName,
    summary,
    result,
    changes: asChangeRows(value.changes),
    details: asPreviewDetails(value.details),
  };
}

/** Narrow a parsed JSON object into a QuestionCard (askOperator output). */
export function asQuestionCard(value: unknown): QuestionCard | undefined {
  if (!isRecord(value)) return undefined;
  if (value.__question !== true) return undefined;
  if (typeof value.question !== "string") return undefined;
  if (!Array.isArray(value.options)) return undefined;
  const options: QuestionOption[] = [];
  for (const entry of value.options) {
    if (
      isRecord(entry) &&
      typeof entry.label === "string" &&
      typeof entry.value === "string"
    ) {
      options.push({ label: entry.label, value: entry.value });
    }
  }
  if (options.length === 0) return undefined;
  return {
    question: value.question,
    options,
    allowFreeText: value.allowFreeText === true,
  };
}

/** Read a chunk's `toolCallId` (empty string when absent — defensive). */
function asToolCallId(chunk: Record<string, unknown>): string {
  return typeof chunk.toolCallId === "string" ? chunk.toolCallId : "";
}

/** Read a chunk's `errorText`, falling back to a generic message. */
function asErrorText(chunk: Record<string, unknown>, fallback: string): string {
  return typeof chunk.errorText === "string" ? chunk.errorText : fallback;
}

/**
 * Map a single decoded AI-SDK UI-message-stream chunk to a chat event.
 *
 * The AI SDK chunk shapes used here (v6 UI message stream):
 *  - `{ type: "text-delta", delta }` / `{ type: "text", text }` -> text
 *  - `{ type: "tool-input-start" | "tool-input-available", toolCallId, toolName }`
 *    -> a tool was called (de-duplicated by id in the reducer).
 *  - `{ type: "tool-output-available", toolCallId, output }` -> a tool result; a
 *    confirm-card return value is detected via `asConfirmCard`, otherwise it is a
 *    plain read result that just marks the tool call done.
 *  - `{ type: "tool-output-error", toolCallId, errorText }` -> a tool's `execute`
 *    THREW. Without this branch a failing read tool (e.g. `listCapabilities`)
 *    produced a silent EMPTY bubble: the SDK never routes a tool error through
 *    the stream's `onError` (that is for stream/provider failures), so it would
 *    be dropped entirely.
 *  - `{ type: "tool-input-error", toolCallId, toolName, errorText }` -> the model
 *    produced invalid tool arguments; surfaced the same way.
 *  - `{ type: "error", errorText }` -> a stream/provider error.
 * Unknown chunk types yield `undefined` (ignored).
 */
export function chunkToEvent(chunk: unknown): ChatStreamEvent | undefined {
  if (!isRecord(chunk)) return undefined;
  const type = chunk.type;

  // A new agent step began. Used purely for the progress heartbeat; carries no
  // payload we need.
  if (type === "start-step") {
    return { type: "step-start" };
  }

  // The backend ended the stream because it is shutting down (a custom AI-SDK
  // data part sent right before `[DONE]`).
  if (type === "data-server-shutdown") {
    return { type: "server-restarting" };
  }

  if (type === "text-delta" && typeof chunk.delta === "string") {
    return { type: "text-delta", delta: chunk.delta };
  }
  if (type === "text" && typeof chunk.text === "string") {
    return { type: "text-delta", delta: chunk.text };
  }
  if (
    (type === "tool-input-available" ||
      type === "tool-input-start" ||
      type === "tool-call") &&
    typeof chunk.toolName === "string"
  ) {
    return {
      type: "tool-call",
      toolCallId: asToolCallId(chunk),
      toolName: chunk.toolName,
    };
  }
  // The model produced invalid tool arguments (input never became available).
  if (type === "tool-input-error") {
    return {
      type: "tool-error",
      toolCallId: asToolCallId(chunk),
      toolName: typeof chunk.toolName === "string" ? chunk.toolName : undefined,
      message: asErrorText(chunk, "The assistant asked for this in a way that does not work."),
    };
  }
  // Tool result chunks: a confirm card, otherwise a plain read result.
  if (
    type === "tool-output-available" ||
    type === "tool-result" ||
    type === "tool-output"
  ) {
    const output =
      "output" in chunk ? chunk.output : "result" in chunk ? chunk.result : undefined;
    const card = asConfirmCard(output);
    if (card) {
      return { type: "confirm-card", toolCallId: asToolCallId(chunk), card };
    }
    const applied = asAppliedCard(output);
    if (applied) {
      return { type: "applied-card", toolCallId: asToolCallId(chunk), card: applied };
    }
    const question = asQuestionCard(output);
    if (question) {
      return {
        type: "question-card",
        toolCallId: asToolCallId(chunk),
        card: question,
      };
    }
    return { type: "tool-result", toolCallId: asToolCallId(chunk) };
  }
  // A tool's `execute` threw (e.g. an authz/read failure inside the tool).
  if (type === "tool-output-error") {
    return {
      type: "tool-error",
      toolCallId: asToolCallId(chunk),
      message: asErrorText(chunk, "This step failed without saying why."),
    };
  }
  if (type === "error") {
    const message =
      typeof chunk.errorText === "string"
        ? chunk.errorText
        : typeof chunk.error === "string"
          ? chunk.error
          : "The answer stopped without saying why.";
    return { type: "error", message };
  }
  return undefined;
}

/**
 * Split a buffer of SSE text into complete `data:` JSON payloads, returning the
 * parsed payloads plus the unconsumed remainder (an incomplete trailing event).
 * SSE events are separated by a blank line; each event has one or more
 * `data: ...` lines. The `[DONE]` sentinel is surfaced as `done`.
 */
export function parseSseBuffer(buffer: string): {
  payloads: Array<unknown | "[DONE]">;
  rest: string;
} {
  const payloads: Array<unknown | "[DONE]"> = [];
  // Events end at a blank line (\n\n). Keep the trailing partial event in `rest`.
  const parts = buffer.split("\n\n");
  const rest = parts.pop() ?? "";
  for (const event of parts) {
    for (const line of event.split("\n")) {
      const trimmed = line.trimStart();
      if (!trimmed.startsWith("data:")) continue;
      const data = trimmed.slice("data:".length).trim();
      if (data === "[DONE]") {
        payloads.push("[DONE]");
        continue;
      }
      if (!data) continue;
      try {
        payloads.push(JSON.parse(data));
      } catch {
        // Ignore malformed JSON lines (defensive).
      }
    }
  }
  return { payloads, rest };
}

/**
 * Consume a ReadableStream of SSE bytes, yielding {@link ChatStreamEvent}s. Pure
 * w.r.t. the DOM — it only needs a `ReadableStream<Uint8Array>` (as returned by
 * `fetch().body`) and `TextDecoder`, both available in node/bun and the browser.
 */
export async function* readChatStream(
  stream: ReadableStream<Uint8Array>,
): AsyncGenerator<ChatStreamEvent> {
  const reader = stream.getReader();
  const decoder = new TextDecoder();
  let buffer = "";
  try {
    for (;;) {
      const { value, done } = await reader.read();
      if (done) break;
      buffer += decoder.decode(value, { stream: true });
      const { payloads, rest } = parseSseBuffer(buffer);
      buffer = rest;
      for (const payload of payloads) {
        if (payload === "[DONE]") {
          yield { type: "done" };
          continue;
        }
        const event = chunkToEvent(payload);
        if (event) yield event;
      }
    }
    // Flush any trailing complete event left in the buffer.
    const { payloads } = parseSseBuffer(buffer + "\n\n");
    for (const payload of payloads) {
      if (payload === "[DONE]") {
        yield { type: "done" };
        continue;
      }
      const event = chunkToEvent(payload);
      if (event) yield event;
    }
  } finally {
    reader.releaseLock();
  }
}
