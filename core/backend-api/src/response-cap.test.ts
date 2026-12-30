import { describe, expect, it } from "bun:test";
import { readTruncatedText, withBoundedBody } from "./response-cap";

const endless = () => {
  let canceled = false;
  const response = new Response(
    new ReadableStream<Uint8Array>({
      pull(controller) {
        controller.enqueue(new Uint8Array(64).fill(97));
      },
      cancel() {
        canceled = true;
      },
    }),
  );
  return { response, canceled: () => canceled };
};

describe("response size limits", () => {
  it("fails a read past the limit and stops the sender", async () => {
    const { response, canceled } = endless();
    await expect(
      withBoundedBody({ response, maxBytes: 200 }).text(),
    ).rejects.toThrow("too large");
    expect(canceled()).toBe(true);
  });

  it("passes a body within the limit through", async () => {
    const response = withBoundedBody({
      response: new Response("ok", { status: 201 }),
      maxBytes: 2,
    });
    expect(response.status).toBe(201);
    expect(await response.text()).toBe("ok");
  });

  it("cuts a recorded body at the limit", async () => {
    const { response, canceled } = endless();
    const read = await readTruncatedText({ response, maxBytes: 100 });
    expect(read).toEqual({ text: "a".repeat(100), truncated: true });
    expect(canceled()).toBe(true);
    expect(
      await readTruncatedText({ response: new Response("hé"), maxBytes: 100 }),
    ).toEqual({ text: "hé", truncated: false });
  });
});
