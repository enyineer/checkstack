import { useCallback, useRef, useState } from "react";
import { useApi, fetchApiRef } from "@checkstack/frontend-api";
import { pluginMetadata, type ChatPageContext } from "@checkstack/ai-common";
import { extractErrorMessage } from "@checkstack/common";
import {
  appendUserMessage,
  startAssistantMessage,
  applyStreamEvent,
  finishAssistantMessage,
  type ChatMessage,
} from "./chat-state";
import { readChatStream } from "./stream-parser";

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
  const aborter = useRef<AbortController | undefined>(undefined);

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
      const controller = new AbortController();
      aborter.current = controller;
      try {
        const response = await fetchApi
          .forPlugin(pluginMetadata.pluginId)
          .fetch("/chat", {
            method: "POST",
            headers: { "content-type": "application/json" },
            // Stamp the operator's timezone on every turn (user message AND
            // confirm-card decision) so the model resolves bare times correctly.
            body: JSON.stringify({ timeZone: browserTimeZone(), ...body }),
            signal: controller.signal,
          });
        if (!response.ok || !response.body) {
          const detail = await response.text().catch(() => "");
          throw new Error(detail || `Chat failed (${response.status})`);
        }
        for await (const event of readChatStream(response.body)) {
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
        const message = extractErrorMessage(error_, "Chat turn failed");
        setError(message);
        setMessages((prev) =>
          applyStreamEvent({ messages: prev, event: { type: "error", message } }),
        );
      } finally {
        setMessages((prev) => finishAssistantMessage({ messages: prev }));
        setStreaming(false);
        aborter.current = undefined;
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

  const stop = useCallback(() => {
    aborter.current?.abort();
  }, []);

  const clearError = useCallback(() => {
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
    stop,
    clearError,
  };
}
