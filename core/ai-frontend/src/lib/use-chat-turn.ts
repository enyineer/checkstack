import { useCallback, useRef, useState } from "react";
import { useApi, fetchApiRef } from "@checkstack/frontend-api";
import { pluginMetadata, type ChatPageContext } from "@checkstack/ai-common";
import { userFacingErrorText } from "@checkstack/common";
import {
  appendUserMessage,
  startAssistantMessage,
  applyStreamEvent,
  finishAssistantMessage,
  canRetryTurn,
  dropFailedAnswer,
  type ChatMessage,
} from "./chat-state";
import { readChatStream } from "./stream-parser";
import { chatResponseError } from "./chat-error.logic";

/**
 * Generate a client-side message id. `crypto.randomUUID` needs a secure
 * context (it is missing on plain-HTTP LAN origins); `getRandomValues` is
 * available everywhere, so it is the CSPRNG fallback.
 */
function newId(): string {
  const cryptoApi: Crypto = globalThis.crypto;
  if (typeof cryptoApi.randomUUID === "function") return cryptoApi.randomUUID();
  const bytes = cryptoApi.getRandomValues(new Uint8Array(16));
  return Array.from(bytes, (byte) => byte.toString(16).padStart(2, "0")).join("");
}

/**
 * The operator's IANA timezone (e.g. "Europe/Berlin"), sent with every turn so
 * the backend prompt can resolve bare times like "22:00" into the right offset.
 * The browser is the authoritative source of the user's wall clock. Returns
 * undefined where `Intl` is unavailable (the backend then falls back to UTC).
 */
function browserTimeZone(): string | undefined {
  try {
    return Intl.DateTimeFormat().resolvedOptions().timeZone || undefined;
  } catch {
    return undefined;
  }
}

/**
 * React hook that drives ONE streaming chat turn against /api/ai/chat. The
 * heavy lifting (SSE parsing, state folding) lives in DOM-free, unit-tested
 * modules (`stream-parser`, `chat-state`); this hook only wires them to React
 * state and the platform `fetch` (which carries auth + base URL). Credentials
 * never reach the browser — the response is a token/tool-event stream only.
 */
export function useChatTurn({
  initialMessages = [],
}: {
  initialMessages?: ChatMessage[];
} = {}) {
  const fetchApi = useApi(fetchApiRef);
  const [messages, setMessages] = useState<ChatMessage[]>(initialMessages);
  const [streaming, setStreaming] = useState(false);
  const [error, setError] = useState<string | undefined>();
  // True when the server ended the last turn on purpose because it is
  // restarting (not a failure): the UI offers to resume the answer.
  const [interrupted, setInterrupted] = useState(false);
  // The turn whose events the screen shows. Another chat may be opened while an
  // answer is still coming in: the server finishes and stores it, but its events
  // no longer belong on the screen.
  const currentTurn = useRef(0);
  const lastBody = useRef<Record<string, unknown> | undefined>(undefined);

  // Shared streaming driver: POST `body` to /chat, start a fresh assistant
  // message (optionally appending a user message first), and fold the SSE
  // events into it. Used by both `send` (a user turn) and `sendDecision` (a
  // confirm-card acknowledgment, which has no user bubble).
  const runStream = useCallback(
    async ({
      body,
      userText,
    }: {
      body: Record<string, unknown>;
      userText?: string;
    }) => {
      currentTurn.current += 1;
      const turn = currentTurn.current;
      const isCurrent = () => currentTurn.current === turn;
      lastBody.current = body;
      setError(undefined);
      setInterrupted(false);
      setStreaming(true);
      setMessages((prev) => {
        const base =
          userText === undefined
            ? prev
            : appendUserMessage({ messages: prev, id: newId(), text: userText });
        return startAssistantMessage({ messages: base, id: newId() });
      });
      try {
        const response = await fetchApi
          .forPlugin(pluginMetadata.pluginId)
          .fetch("/chat", {
            method: "POST",
            headers: { "content-type": "application/json" },
            // Stamp the operator's timezone on every turn (user message AND
            // confirm-card decision) so the model resolves bare times correctly.
            body: JSON.stringify({ timeZone: browserTimeZone(), ...body }),
          });
        if (!response.ok || !response.body) {
          throw await chatResponseError({ response });
        }
        for await (const event of readChatStream(response.body)) {
          if (!isCurrent()) continue;
          // An in-stream error (the server's onError surfaced a provider/stream
          // failure, e.g. a 400 `invalid_prompt`) arrives as a normal stream
          // event, NOT a thrown exception, so the catch below never runs. Lift
          // it into the durable `error` state so a post-turn message refetch
          // (which re-hydrates from the persisted transcript that never captured
          // this failed turn) cannot wipe it from view.
          if (event.type === "error") setError(event.message);
          if (event.type === "server-restarting") setInterrupted(true);
          setMessages((prev) => applyStreamEvent({ messages: prev, event }));
        }
      } catch (error_) {
        if (!isCurrent()) return;
        const message = userFacingErrorText({
          error: error_,
          fallback: "The assistant did not answer. Try again in a moment.",
        });
        setError(message);
        setMessages((prev) =>
          applyStreamEvent({ messages: prev, event: { type: "error", message } }),
        );
      } finally {
        if (isCurrent()) {
          setMessages((prev) => finishAssistantMessage({ messages: prev }));
          setStreaming(false);
        }
      }
    },
    [fetchApi],
  );

  const send = useCallback(
    ({
      conversationId,
      connectionId,
      model,
      text,
      skillId,
      pageContext,
    }: {
      conversationId: string;
      connectionId: string;
      model?: string;
      text: string;
      skillId?: string;
      /** The page the operator is looking at (Assistant panel only). */
      pageContext?: ChatPageContext;
    }) =>
      runStream({
        body: {
          conversationId,
          connectionId,
          model,
          message: text,
          skillId,
          pageContext,
        },
        userText: text,
      }),
    [runStream],
  );

  // Stream the model's acknowledgment after the operator applies/declines a
  // confirm card. The actual apply ran via `applyTool`; this only makes the
  // model react (no user bubble is added).
  const sendDecision = useCallback(
    ({
      conversationId,
      connectionId,
      model,
      token,
      decision,
    }: {
      conversationId: string;
      connectionId: string;
      model?: string;
      token: string;
      decision: "apply" | "decline";
    }) =>
      runStream({
        body: {
          conversationId,
          connectionId,
          model,
          decision: { token, kind: decision },
        },
      }),
    [runStream],
  );

  // Ask the same question again after a failure. The question is stored and on
  // the screen already, so neither the server nor the chat gets it twice.
  const retry = useCallback(async () => {
    const body = lastBody.current;
    if (!body) return;
    setMessages((prev) => dropFailedAnswer({ messages: prev }));
    await runStream({ body: { ...body, retry: true } });
  }, [runStream]);

  // Leave the current chat: a turn that is still running no longer reaches the
  // screen, and the next chat starts without its error.
  const detach = useCallback(() => {
    currentTurn.current += 1;
    lastBody.current = undefined;
    setStreaming(false);
    setError(undefined);
    setInterrupted(false);
  }, []);

  return {
    messages,
    setMessages,
    streaming,
    error,
    interrupted,
    send,
    sendDecision,
    retry,
    canRetry: canRetryTurn({ messages }),
    detach,
  };
}
