/**
 * Tracks the chat responses that are streaming on THIS pod so a graceful
 * shutdown can end them cleanly instead of cutting them after the request
 * drain.
 *
 * A turn is a long-lived Server-Sent Events response (the AI SDK UI message
 * stream). On shutdown each active stream gets one final event telling the
 * client the server is going away, then `[DONE]`, and the model call is
 * aborted. A turn keeps running when its reader leaves, so the shutdown also
 * waits until every turn has stored the steps it finished. The client keeps the partial answer it already received and offers
 * to resume (it sends a follow-up turn, which a surviving pod serves). The
 * operator's message was persisted before the stream started, so nothing is
 * lost.
 *
 * Pod-local by nature (it tracks sockets this pod physically holds); the
 * durable conversation lives in Postgres.
 */

/** Chunk type the client recognizes as "the server is restarting, resume". */
export const SERVER_SHUTDOWN_CHUNK_TYPE = "data-server-shutdown";

const encoder = new TextEncoder();

/** The closing SSE frames: the shutdown notice, then the stream terminator. */
export const SHUTDOWN_STREAM_TAIL = encoder.encode(
  `data: ${JSON.stringify({
    type: SERVER_SHUTDOWN_CHUNK_TYPE,
    data: { resume: true },
  })}\n\ndata: [DONE]\n\n`,
);

interface ActiveStream {
  end: () => Promise<void>;
}

export interface ActiveChatStreams {
  /**
   * Wraps a streaming response so it can be ended on shutdown. Responses
   * without a body are returned unchanged. When shutdown has already begun the
   * returned response immediately delivers the shutdown notice.
   */
  track: (response: Response) => Response;
  /** Ends every active stream with the shutdown notice. Returns how many. */
  endAll: () => Promise<number>;
  /** Aborts when the shutdown begins: the model calls behind the streams stop. */
  signal: AbortSignal;
  /** Makes `endAll` wait for a turn's work, which outlives its response. */
  trackTurn: (turn: Promise<unknown>) => void;
  /** Number of streams currently being served (for tests and logs). */
  size: () => number;
}

export function createActiveChatStreams(): ActiveChatStreams {
  const active = new Set<ActiveStream>();
  const turns = new Set<Promise<unknown>>();
  const shutdown = new AbortController();
  let closing = false;

  const track = (response: Response): Response => {
    const upstream = response.body;
    if (!upstream) return response;
    const reader = upstream.getReader();
    let ended = false;
    let controllerRef: ReadableStreamDefaultController<Uint8Array> | undefined;

    const entry: ActiveStream = {
      end: async () => {
        if (ended) return;
        ended = true;
        active.delete(entry);
        try {
          controllerRef?.enqueue(SHUTDOWN_STREAM_TAIL);
          controllerRef?.close();
        } catch {
          // The client already went away.
        }
        // Releases the upstream response; `signal` stops the model call.
        await reader.cancel("server shutting down").catch(() => {});
      },
    };

    const body = new ReadableStream<Uint8Array>({
      start(controller) {
        controllerRef = controller;
        active.add(entry);
        if (closing) void entry.end();
      },
      async pull(controller) {
        try {
          const { done, value } = await reader.read();
          if (ended) return;
          if (done) {
            ended = true;
            active.delete(entry);
            controller.close();
          } else {
            controller.enqueue(value);
          }
        } catch (error) {
          if (ended) return;
          ended = true;
          active.delete(entry);
          controller.error(error);
        }
      },
      async cancel(reason) {
        ended = true;
        active.delete(entry);
        await reader.cancel(reason).catch(() => {});
      },
    });

    return new Response(body, {
      status: response.status,
      statusText: response.statusText,
      headers: response.headers,
    });
  };

  return {
    track,
    signal: shutdown.signal,
    trackTurn: (turn) => {
      turns.add(turn);
      void turn.finally(() => turns.delete(turn)).catch(() => {});
    },
    size: () => active.size,
    endAll: async () => {
      closing = true;
      const streams = [...active];
      // The streams end first, so a reader gets the notice, not the abort.
      await Promise.all(streams.map((stream) => stream.end()));
      // No reason of our own: the AI SDK only treats the standard AbortError as
      // a stop, and any other reason as a failed step.
      shutdown.abort();
      await Promise.allSettled(turns);
      return streams.length;
    },
  };
}
