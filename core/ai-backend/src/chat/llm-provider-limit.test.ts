/**
 * The size bound of a model's answer, over real HTTP: a streamed answer still
 * arrives piece by piece, and one that is too large ends with a clear error.
 */
import { afterAll, describe, expect, test } from "bun:test";
import { generateText, streamText } from "ai";
import { buildLanguageModel } from "./llm-provider";
import { formatModelError } from "./model-error.logic";

const piece = (content: string) =>
  `data: ${JSON.stringify({ id: "1", object: "chat.completion.chunk", choices: [{ index: 0, delta: { content } }] })}\n\n`;
const end = `data: ${JSON.stringify({ id: "1", choices: [{ index: 0, delta: {}, finish_reason: "stop" }] })}\n\ndata: [DONE]\n\n`;

/** What the server sends after the first piece; the streaming test holds it back. */
let gate: Promise<void> = Promise.resolve();
let rest = "";

const server = Bun.serve({
  port: 0,
  hostname: "127.0.0.1",
  async fetch(request) {
    const body = (await request.json()) as { stream?: boolean };
    if (!body.stream) {
      return Response.json({
        id: "1",
        object: "chat.completion",
        choices: [
          { index: 0, message: { role: "assistant", content: `Hello${rest}` }, finish_reason: "stop" },
        ],
      });
    }
    const encoder = new TextEncoder();
    return new Response(
      new ReadableStream({
        async start(controller) {
          controller.enqueue(encoder.encode(piece("Hello")));
          await gate;
          controller.enqueue(encoder.encode(piece(rest) + end));
          controller.close();
        },
      }),
      { headers: { "content-type": "text/event-stream" } },
    );
  },
});
afterAll(() => server.stop(true));

const model = (maxAnswerBytes?: number) =>
  buildLanguageModel({
    connection: { baseUrl: `http://127.0.0.1:${server.port}/v1`, apiKey: "k", defaultModel: "m" },
    maxAnswerBytes,
  });
const TOO_LARGE = /larger than 1 MB and was cut off/;
const ONE_MB = 1024 * 1024;

describe("size bound of a model answer", () => {
  test("a streamed answer arrives before the service has finished", async () => {
    let finish = () => {};
    gate = new Promise<void>((resolve) => (finish = resolve));
    rest = " there";
    const result = streamText({ model: model(ONE_MB), prompt: "hi" });
    let text = "";
    for await (const delta of result.textStream) {
      text += delta;
      finish();
    }
    expect(text).toBe("Hello there");
  });

  test("an answer in one piece is read", async () => {
    rest = " there";
    const { text } = await generateText({ model: model(), prompt: "hi" });
    expect(text).toBe("Hello there");
  });

  test("a streamed answer over the limit ends with a clear error", async () => {
    gate = Promise.resolve();
    rest = "x".repeat(2 * ONE_MB);
    const errors: unknown[] = [];
    const result = streamText({ model: model(ONE_MB), prompt: "hi", onError: () => {} });
    for await (const part of result.fullStream) {
      if (part.type === "error") errors.push(part.error);
    }
    expect(errors).toHaveLength(1);
    expect(formatModelError({ error: errors[0] }).userMessage).toMatch(TOO_LARGE);
  });

  test("an answer in one piece over the limit fails the same way, once", async () => {
    rest = "x".repeat(2 * ONE_MB);
    const failure = await generateText({ model: model(ONE_MB), prompt: "hi" }).catch(
      (error: unknown) => error,
    );
    expect(formatModelError({ error: failure }).userMessage).toMatch(TOO_LARGE);
  });
});
