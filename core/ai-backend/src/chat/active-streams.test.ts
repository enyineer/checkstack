import { describe, expect, it } from "bun:test";
import {
  createActiveChatStreams,
  SERVER_SHUTDOWN_CHUNK_TYPE,
} from "./active-streams";

const encoder = new TextEncoder();

/** A response that streams the given frames and then waits for `finish()`. */
function openStream() {
  let controller!: ReadableStreamDefaultController<Uint8Array>;
  let cancelled: unknown;
  const body = new ReadableStream<Uint8Array>({
    start(c) {
      controller = c;
    },
    cancel(reason) {
      cancelled = reason ?? "cancelled";
    },
  });
  return {
    response: new Response(body, {
      headers: { "content-type": "text/event-stream" },
    }),
    push: (text: string) => controller.enqueue(encoder.encode(text)),
    finish: () => controller.close(),
    wasCancelled: () => cancelled !== undefined,
  };
}

async function readAll(response: Response): Promise<string> {
  return await response.text();
}

describe("createActiveChatStreams", () => {
  it("passes a normal stream through untouched and forgets it when it ends", async () => {
    const streams = createActiveChatStreams();
    const upstream = openStream();
    const tracked = streams.track(upstream.response);
    expect(tracked.headers.get("content-type")).toBe("text/event-stream");
    expect(streams.size()).toBe(1);

    upstream.push('data: {"type":"text-delta","delta":"hi"}\n\n');
    upstream.finish();
    expect(await readAll(tracked)).toBe(
      'data: {"type":"text-delta","delta":"hi"}\n\n',
    );
    expect(streams.size()).toBe(0);
  });

  it("ends an active stream with the shutdown notice and [DONE], keeping what was already sent", async () => {
    const streams = createActiveChatStreams();
    const upstream = openStream();
    const tracked = streams.track(upstream.response);
    upstream.push('data: {"type":"text-delta","delta":"par"}\n\n');

    const reading = readAll(tracked);
    await new Promise((resolve) => setTimeout(resolve, 10));
    expect(await streams.endAll()).toBe(1);

    const text = await reading;
    expect(text).toContain('"delta":"par"');
    expect(text).toContain(SERVER_SHUTDOWN_CHUNK_TYPE);
    expect(text.endsWith("data: [DONE]\n\n")).toBe(true);
    // The model call behind the stream was cancelled.
    expect(upstream.wasCancelled()).toBe(true);
    expect(streams.size()).toBe(0);
  });

  it("is idempotent and ends a stream that arrives after shutdown began", async () => {
    const streams = createActiveChatStreams();
    expect(await streams.endAll()).toBe(0);
    expect(await streams.endAll()).toBe(0);

    const late = openStream();
    const text = await readAll(streams.track(late.response));
    expect(text).toContain(SERVER_SHUTDOWN_CHUNK_TYPE);
    expect(text.endsWith("data: [DONE]\n\n")).toBe(true);
    expect(late.wasCancelled()).toBe(true);
  });

  it("returns a body-less response unchanged", () => {
    const streams = createActiveChatStreams();
    const response = new Response(null, { status: 204 });
    expect(streams.track(response)).toBe(response);
  });

  it("forgets a stream the client cancelled", async () => {
    const streams = createActiveChatStreams();
    const upstream = openStream();
    const tracked = streams.track(upstream.response);
    await tracked.body!.cancel();
    expect(streams.size()).toBe(0);
    expect(upstream.wasCancelled()).toBe(true);
  });

  it("aborts the turns on shutdown and waits until they are stored", async () => {
    const streams = createActiveChatStreams();
    const steps: string[] = [];
    streams.trackTurn(
      new Promise<void>((resolve) => {
        streams.signal.addEventListener("abort", () => {
          steps.push("aborted");
          setTimeout(() => {
            steps.push("stored");
            resolve();
          }, 10);
        });
      }),
    );
    await streams.endAll();
    expect(steps).toEqual(["aborted", "stored"]);
  });
});
