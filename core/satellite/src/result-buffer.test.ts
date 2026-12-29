import { afterEach, beforeEach, describe, expect, spyOn, test } from "bun:test";
import type { ResultMessage } from "@checkstack/satellite-common";
import {
  MAX_FRAME_BYTES,
  RESULT_ACK_TIMEOUT_MS,
  RESULT_MAX_ATTEMPTS,
  RESULT_MAX_INFLIGHT,
} from "@checkstack/satellite-common/host";
import { ResultBuffer } from "./result-buffer";

function makeResult(overrides?: Partial<ResultMessage>): ResultMessage {
  return {
    type: "result",
    configId: "config-1",
    systemId: "system-1",
    status: "healthy",
    latencyMs: 42,
    executedAt: new Date().toISOString(),
    ...overrides,
  };
}

let clock = 1000;
let now: ReturnType<typeof spyOn>;
beforeEach(() => {
  clock = 1000;
  now = spyOn(performance, "now").mockImplementation(() => clock);
});
afterEach(() => {
  now.mockRestore();
});

const configIds = (messages: ResultMessage[]) =>
  messages.map((message) => message.configId);

describe("ResultBuffer", () => {
  test("hands out results oldest first, with an id and their age", () => {
    const buffer = new ResultBuffer();
    buffer.push(makeResult({ configId: "a" }));
    clock += 500;
    buffer.push(makeResult({ configId: "b" }));
    clock += 100;

    const { messages } = buffer.take({ confirms: true });
    expect(configIds(messages)).toEqual(["a", "b"]);
    expect(messages.map((message) => message.ageMs)).toEqual([600, 100]);
    expect(messages[0].resultId).toBeString();
    expect(messages[0].resultId).not.toBe(messages[1].resultId);
  });

  test("keeps a result until it is confirmed", () => {
    const buffer = new ResultBuffer();
    buffer.push(makeResult());
    const [sent] = buffer.take({ confirms: true }).messages;
    expect(buffer.size).toBe(1);
    expect(buffer.take({ confirms: true }).messages).toEqual([]);
    buffer.confirm(sent.resultId ?? "");
    expect(buffer.size).toBe(0);
  });

  test("sends an unconfirmed result again, under the same id", () => {
    const buffer = new ResultBuffer();
    buffer.push(makeResult());
    const [first] = buffer.take({ confirms: true }).messages;

    buffer.connectionLost();
    const [second] = buffer.take({ confirms: true }).messages;
    expect(second.resultId).toBe(first.resultId);

    clock += RESULT_ACK_TIMEOUT_MS;
    const [third] = buffer.take({ confirms: true }).messages;
    expect(third.resultId).toBe(first.resultId);
    expect(third.ageMs).toBe(RESULT_ACK_TIMEOUT_MS);
  });

  test("gives a result up after too many attempts", () => {
    const buffer = new ResultBuffer();
    buffer.push(makeResult());
    for (let i = 0; i < RESULT_MAX_ATTEMPTS; i++) {
      expect(buffer.take({ confirms: true }).messages).toHaveLength(1);
      buffer.connectionLost();
    }
    expect(buffer.take({ confirms: true })).toEqual({
      messages: [],
      abandoned: 1,
    });
    expect(buffer.size).toBe(0);
  });

  test("limits how many wait for a confirmation", () => {
    const buffer = new ResultBuffer();
    for (let i = 0; i < RESULT_MAX_INFLIGHT + 5; i++) buffer.push(makeResult());
    const { messages } = buffer.take({ confirms: true });
    expect(messages).toHaveLength(RESULT_MAX_INFLIGHT);
    buffer.confirm(messages[0].resultId ?? "");
    expect(buffer.take({ confirms: true }).messages).toHaveLength(1);
  });

  test("a core that confirms nothing gets everything at once, and only once", () => {
    const buffer = new ResultBuffer();
    for (let i = 0; i < RESULT_MAX_INFLIGHT + 5; i++) buffer.push(makeResult());
    expect(buffer.take({ confirms: false }).messages).toHaveLength(
      RESULT_MAX_INFLIGHT + 5,
    );
    expect(buffer.size).toBe(0);
  });

  test("drops the oldest above its capacity and says so", () => {
    const buffer = new ResultBuffer({ capacity: 2 });
    buffer.push(makeResult({ configId: "a" }));
    buffer.push(makeResult({ configId: "b" }));
    expect(buffer.push(makeResult({ configId: "c" }))).toEqual({ dropped: 1 });
    expect(configIds(buffer.take({ confirms: true }).messages)).toEqual([
      "b",
      "c",
    ]);
  });

  test("drops the oldest above its size, but never the newest", () => {
    const buffer = new ResultBuffer({ maxBytes: 10 });
    buffer.push(makeResult({ configId: "a" }));
    buffer.push(makeResult({ configId: "b" }));
    expect(configIds(buffer.take({ confirms: true }).messages)).toEqual(["b"]);
  });

  test("replaces a result no frame can carry by the reason", () => {
    const buffer = new ResultBuffer();
    buffer.push(
      makeResult({
        result: {
          status: "healthy",
          latencyMs: 1,
          message: "x".repeat(MAX_FRAME_BYTES),
          metadata: { connected: true },
        },
      }),
    );
    const [message] = buffer.take({ confirms: true }).messages;
    expect(message.status).toBe("unhealthy");
    expect(message.result?.message).toContain("too large to send");
  });
});
