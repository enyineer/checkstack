import { describe, expect, it } from "bun:test";
import { TransportStageError } from "@checkstack/backend-api";
import { HTTP_BODY_MEMORY_CAP_BYTES, readBodyCapped } from "./body-reader";
import { toStageError } from "./strategy";

/** A response whose body arrives in `chunks` pieces of `chunkSize` bytes. */
function chunkedResponse({
  chunkSize,
  chunks,
}: {
  chunkSize: number;
  chunks: number;
}): Response {
  let sent = 0;
  const stream = new ReadableStream<Uint8Array>({
    pull(controller) {
      if (sent >= chunks) {
        controller.close();
        return;
      }
      sent += 1;
      controller.enqueue(new Uint8Array(chunkSize).fill(0x61)); // "a"
    },
  });
  return new Response(stream);
}

describe("readBodyCapped", () => {
  it("reads a small body whole with its exact UTF-8 byte count", async () => {
    const body = await readBodyCapped({ response: new Response("héllo ✓") });
    expect(body.text).toBe("héllo ✓");
    // h(1) é(2) l l o (3) space(1) ✓(3) = 10 bytes, not 7 UTF-16 units.
    expect(body.byteLength).toBe(10);
    expect(body.truncated).toBe(false);
  });

  it("caps a large body in memory while counting every byte", async () => {
    const response = chunkedResponse({ chunkSize: 64 * 1024, chunks: 100 });
    const body = await readBodyCapped({ response, limit: 1024 * 1024 });
    expect(body.byteLength).toBe(100 * 64 * 1024);
    expect(body.truncated).toBe(true);
    expect(body.text.length).toBe(1024 * 1024);
  });

  it("defaults to a 5 MiB cap", () => {
    expect(HTTP_BODY_MEMORY_CAP_BYTES).toBe(5 * 1024 * 1024);
  });

  it("returns an empty body for a response without one", async () => {
    const body = await readBodyCapped({
      response: new Response(null, { status: 204 }),
    });
    expect(body).toEqual({ text: "", byteLength: 0, truncated: false });
  });
});

describe("toStageError", () => {
  it("names DNS for a pre-flight failure", () => {
    const error = toStageError({
      error: new Error("getaddrinfo ENOTFOUND nope.invalid"),
      phase: "dns",
      aborted: false,
    });
    expect(error).toBeInstanceOf(TransportStageError);
    expect(error.stage).toBe("dns");
  });

  it("classifies a refused connection as connect", () => {
    const cause = Object.assign(new Error("connect ECONNREFUSED 127.0.0.1:1"), {
      code: "ECONNREFUSED",
    });
    const error = toStageError({ error: cause, phase: "request", aborted: false });
    expect(error.stage).toBe("connect");
  });

  it("classifies a certificate failure as tls", () => {
    const cause = Object.assign(new Error("unable to verify the first certificate"), {
      code: "UNABLE_TO_VERIFY_LEAF_SIGNATURE",
    });
    const error = toStageError({ error: cause, phase: "request", aborted: false });
    expect(error.stage).toBe("tls");
  });

  it("keeps the stage a timeout happened in", () => {
    const waiting = toStageError({
      error: new Error("The operation was aborted"),
      phase: "request",
      aborted: true,
    });
    expect(waiting.stage).toBe("request");
    expect(waiting.message).toContain("timed out");

    const reading = toStageError({
      error: new Error("The operation was aborted"),
      phase: "response",
      aborted: true,
    });
    expect(reading.stage).toBe("response");
  });

  it("passes a TransportStageError through unchanged", () => {
    const original = new TransportStageError({ stage: "dns", message: "blocked" });
    expect(toStageError({ error: original, phase: "request", aborted: false })).toBe(
      original,
    );
  });
});
