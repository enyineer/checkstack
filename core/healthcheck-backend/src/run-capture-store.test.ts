import { describe, expect, it } from "bun:test";
import { CAPTURE_KEY } from "./collector-post-process";
import { isHealthyCapture, liftRunCaptures } from "./run-capture-store";

const capture = {
  sections: [{ kind: "body" as const, field: "body", text: "hello", byteLength: 5 }],
};

describe("liftRunCaptures", () => {
  it("removes every collector's _capture from the run and returns the captures", () => {
    const { result, captures } = liftRunCaptures({
      status: "unhealthy",
      metadata: {
        connected: true,
        collectors: {
          a: { _collectorId: "http", statusCode: 500, [CAPTURE_KEY]: capture },
          b: { _collectorId: "tcp", connected: true },
        },
      },
    });
    expect(JSON.stringify(result)).not.toContain(CAPTURE_KEY);
    expect(result).toEqual({
      status: "unhealthy",
      metadata: {
        connected: true,
        collectors: {
          a: { _collectorId: "http", statusCode: 500 },
          b: { _collectorId: "tcp", connected: true },
        },
      },
    });
    expect(captures).toEqual({ a: capture });
  });

  it("drops a malformed (e.g. forged satellite) capture but still strips it", () => {
    const { result, captures } = liftRunCaptures({
      metadata: {
        collectors: { a: { [CAPTURE_KEY]: { sections: "<script>" }, ok: true } },
      },
    });
    expect(result).toEqual({ metadata: { collectors: { a: { ok: true } } } });
    expect(captures).toBeUndefined();
  });

  it("passes a run without collectors or captures through unchanged", () => {
    const run = { status: "healthy", metadata: { collectors: { a: { ok: true } } } };
    expect(liftRunCaptures(run)).toEqual({ result: run, captures: undefined });
    const bare = { status: "unhealthy", metadata: { connected: false } };
    expect(liftRunCaptures(bare)).toEqual({ result: bare, captures: undefined });
  });
});

describe("isHealthyCapture", () => {
  it("treats only healthy as the replace-in-place healthy capture", () => {
    expect(isHealthyCapture("healthy")).toBe(true);
    // Degraded is a failing verdict: its capture is kept like an unhealthy one.
    expect(isHealthyCapture("degraded")).toBe(false);
    expect(isHealthyCapture("unhealthy")).toBe(false);
  });
});
