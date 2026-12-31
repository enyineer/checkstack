import { APICallError, RetryError } from "ai";
import { extractErrorMessage } from "@checkstack/common";
import {
  CALL_DETAIL_LIMITS,
  redactCredentials,
  clipDetailText,
  type CallTurnDetails,
  type CallTurnDrop,
  type CallTurnProblem,
  type CallTurnRequest,
  type CallTurnTool,
} from "@checkstack/voice-backend-api";
import { scrubContent } from "../chat/scrub-content";
import { SpendCapExceededError } from "../rate-limit/spend-ledger";
import { ToolBudgetExceededError } from "../rate-limit/tool-budget";

/**
 * Collects what one run of the call assistant really did: its requests, its
 * tools, what the model wrote and why that was not used, and the real cause of
 * a failure. Everything is redacted and cut to size as it goes in, so whatever
 * is read at any moment (also while the run is still going) is safe to store.
 */
export interface CallTrace {
  connection(args: { name?: string; model?: string }): void;
  /** A secret to remove from every text, e.g. the connection's key. */
  secret(value: string | undefined): void;
  requestStarted(): void;
  requestFinished(args: {
    finishReason?: string;
    inputTokens?: number;
    outputTokens?: number;
    /** The output tokens spent on hidden reasoning, when the server says. */
    reasoningTokens?: number;
    text?: string;
    answer?: unknown;
  }): void;
  requestFailed(error: unknown): void;
  toolStarted(args: {
    id: string;
    name: string;
    /** Read before the model was asked, not because it asked. */
    beforeAnswer?: boolean;
  }): void;
  toolFinished(args: { id: string; name: string; error?: unknown }): void;
  dropped(drop: CallTurnDrop): void;
  /** The run failed as a whole: keep why. The first cause stands. */
  failed(error: unknown): void;
  read(): CallTurnDetails;
}

/** What kind of failure an error is, with its HTTP status when it has one. */
export function describeError(error: unknown): CallTurnProblem {
  if (error instanceof SpendCapExceededError)
    return { kind: "spend-cap", message: error.message };
  if (error instanceof ToolBudgetExceededError)
    return { kind: "tool-budget", message: error.message };
  if (RetryError.isInstance(error)) {
    const last = describeError(error.lastError);
    return {
      ...last,
      message: `${last.message} (after ${error.errors.length} tries)`,
    };
  }
  if (APICallError.isInstance(error)) {
    const status = error.statusCode;
    let message = extractErrorMessage(error);
    // Some servers give only the status text as message: the body says more.
    const body = error.responseBody?.trim();
    if (body && !body.includes(message)) message = `${message}: ${body}`;
    else if (body && message.length < 40) message = body;
    if (status === undefined) {
      const cause = extractErrorMessage(error.cause, "");
      if (cause !== "" && !message.includes(cause))
        message = `${message}: ${cause}`;
      return { kind: "connection", message };
    }
    return { kind: "request", message, status };
  }
  const name = isError(error) ? error.name : "";
  if (name === "TimeoutError" || name === "AbortError")
    return { kind: "timeout", message: extractErrorMessage(error) };
  return { kind: "setup", message: extractErrorMessage(error) };
}

/** A thrown value that carries a name (an `Error`, also from another realm). */
function isError(error: unknown): error is { name: string } {
  return (
    typeof error === "object" &&
    error !== null &&
    "name" in error &&
    typeof error.name === "string"
  );
}

export function createCallTrace({
  now = Date.now,
}: { now?: () => number } = {}): CallTrace {
  const startedAt = now();
  const secrets: string[] = [];
  let connection: CallTurnDetails["connection"];
  const requests: CallTurnRequest[] = [];
  const tools: CallTurnTool[] = [];
  const dropped: CallTurnDrop[] = [];
  let problem: CallTurnProblem | undefined;
  /** When the running request started, and the time its tools took. */
  let request: { since: number; toolMs: number } | undefined;
  const running = new Map<
    string,
    { name: string; since: number; beforeAnswer?: boolean }
  >();

  const clean = (text: string, max: number) =>
    clipDetailText({ text: redactCredentials({ text, secrets }), max });
  const elapsed = () =>
    request ? Math.max(0, now() - request.since - request.toolMs) : 0;
  const addRequest = (detail: CallTurnRequest) => {
    if (requests.length < CALL_DETAIL_LIMITS.requests) requests.push(detail);
  };
  const addTool = (detail: CallTurnTool) => {
    if (tools.length < CALL_DETAIL_LIMITS.tools) tools.push(detail);
  };
  const cleanProblem = (found: CallTurnProblem): CallTurnProblem => ({
    ...found,
    message: clean(found.message, CALL_DETAIL_LIMITS.errorChars),
  });

  return {
    connection(value) {
      connection = value;
    },
    secret(value) {
      if (value) secrets.push(value);
    },
    requestStarted() {
      request = { since: now(), toolMs: 0 };
    },
    requestFinished({
      finishReason,
      inputTokens,
      outputTokens,
      reasoningTokens,
      text,
      answer,
    }) {
      const written =
        answer === undefined
          ? undefined
          : typeof answer === "string"
            ? answer
            : JSON.stringify(
                typeof answer === "object" &&
                  answer !== null &&
                  !Array.isArray(answer)
                  ? scrubContent(Object.fromEntries(Object.entries(answer)))
                  : answer,
              );
      addRequest({
        ms: elapsed(),
        ...(finishReason ? { finishReason } : {}),
        ...(inputTokens === undefined ? {} : { inputTokens }),
        ...(outputTokens === undefined ? {} : { outputTokens }),
        // Zero is what the SDK reports for a server that says nothing.
        ...(reasoningTokens ? { reasoningTokens } : {}),
        ...(text?.trim() ? { text: clean(text, CALL_DETAIL_LIMITS.textChars) } : {}),
        ...(written === undefined
          ? {}
          : { answer: clean(written, CALL_DETAIL_LIMITS.textChars) }),
      });
      request = undefined;
    },
    requestFailed(error) {
      if (!request) return;
      const { message, status } = cleanProblem(describeError(error));
      addRequest({
        ms: elapsed(),
        error: { message, ...(status === undefined ? {} : { status }) },
      });
      request = undefined;
    },
    toolStarted({ id, name, beforeAnswer }) {
      running.set(id, { name, since: now(), beforeAnswer });
    },
    toolFinished({ id, name, error }) {
      const started = running.get(id);
      const since = started?.since;
      running.delete(id);
      const ms = since === undefined ? 0 : Math.max(0, now() - since);
      if (request) request.toolMs += ms;
      addTool({
        name,
        ms,
        ok: error === undefined,
        ...(started?.beforeAnswer ? { beforeAnswer: true } : {}),
        ...(error === undefined
          ? {}
          : {
              error: clean(
                extractErrorMessage(error, String(error)),
                CALL_DETAIL_LIMITS.errorChars,
              ),
            }),
      });
    },
    dropped({ rule, match }) {
      if (dropped.length >= CALL_DETAIL_LIMITS.drops) return;
      dropped.push({
        rule,
        ...(match ? { match: clean(match, 200) } : {}),
      });
    },
    failed(error) {
      problem ??= cleanProblem(describeError(error));
    },
    read() {
      const stillRunning = [...running.values()].map(
        ({ name, since, beforeAnswer }) => ({
          name,
          ms: Math.max(0, now() - since),
          ...(beforeAnswer ? { beforeAnswer } : {}),
        }),
      );
      return {
        ...(connection ? { connection } : {}),
        totalMs: Math.max(0, now() - startedAt),
        requests: [
          ...requests,
          ...(request && stillRunning.length === 0
            ? [{ ms: elapsed(), running: true }]
            : []),
        ].slice(0, CALL_DETAIL_LIMITS.requests),
        tools: [...tools, ...stillRunning].slice(0, CALL_DETAIL_LIMITS.tools),
        dropped: [...dropped],
        ...(problem ? { problem } : {}),
      };
    },
  };
}
