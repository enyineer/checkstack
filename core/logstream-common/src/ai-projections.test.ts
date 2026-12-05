import { describe, it, expect } from "bun:test";
import {
  projectLogEventsForModel,
  projectPatternsForModel,
  type LeanLogEvent,
  type LeanLogPattern,
} from "./ai-projections";

const fullEvent = (over: Record<string, unknown> = {}) => ({
  id: "42",
  streamId: "stream-1",
  ts: new Date("2026-07-14T10:00:00.000Z"),
  observedAt: new Date("2026-07-14T10:00:01.000Z"),
  severityNumber: 17,
  severityText: "ERROR",
  band: "error" as const,
  body: "boom",
  attributes: { "http.method": "GET", big: "x".repeat(5000) },
  resource: { "service.name": "checkout-api" },
  patternId: "pat-1",
  traceId: "trace-1",
  spanId: "span-1",
  ...over,
});

describe("projectLogEventsForModel", () => {
  it("drops attributes/resource and opaque ids, keeps time/band/body + handles", () => {
    const out = projectLogEventsForModel({
      events: [fullEvent()],
      nextCursor: { ts: new Date(), id: "42" },
    }) as { events: LeanLogEvent[]; returned: number };

    expect(out.returned).toBe(1);
    const e = out.events[0]!;
    expect(e).toEqual({
      ts: "2026-07-14T10:00:00.000Z",
      band: "error",
      severityText: "ERROR",
      body: "boom",
      patternId: "pat-1",
      traceId: "trace-1",
    });
    // The heavy / opaque fields never reach the model.
    expect(e).not.toHaveProperty("attributes");
    expect(e).not.toHaveProperty("resource");
    expect(e).not.toHaveProperty("id");
    expect(e).not.toHaveProperty("streamId");
    expect(e).not.toHaveProperty("spanId");
    // The opaque cursor is dropped too.
    expect(out).not.toHaveProperty("nextCursor");
  });

  it("clamps a long body to 300 chars and flags truncation", () => {
    const out = projectLogEventsForModel({
      events: [fullEvent({ body: "a".repeat(1000) })],
    }) as { events: LeanLogEvent[] };
    const e = out.events[0]!;
    expect(e.body).toHaveLength(300);
    expect(e.truncated).toBe(true);
  });

  it("omits optional handles when absent and does not flag a short body", () => {
    const out = projectLogEventsForModel({
      events: [
        fullEvent({ patternId: null, traceId: null, severityText: null, body: "ok" }),
      ],
    }) as { events: LeanLogEvent[] };
    const e = out.events[0]!;
    expect(e.body).toBe("ok");
    expect(e).not.toHaveProperty("truncated");
    expect(e).not.toHaveProperty("patternId");
    expect(e).not.toHaveProperty("traceId");
    expect(e).not.toHaveProperty("severityText");
  });

  it("accepts an ISO-string ts (transport-serialized output)", () => {
    const out = projectLogEventsForModel({
      events: [fullEvent({ ts: "2026-07-14T10:00:00.000Z" })],
    }) as { events: LeanLogEvent[] };
    expect(out.events[0]!.ts).toBe("2026-07-14T10:00:00.000Z");
  });

  it("returns the output unchanged when the shape does not match (defensive)", () => {
    const weird = { totallyDifferent: true };
    expect(projectLogEventsForModel(weird)).toBe(weird);
  });
});

describe("projectPatternsForModel", () => {
  const pattern = (over: Record<string, unknown> = {}) => ({
    id: "pat-1",
    streamId: "stream-1",
    template: "retry <*> failed",
    tokenCount: 3,
    firstSeenAt: new Date("2026-07-01T00:00:00.000Z"),
    lastSeenAt: new Date("2026-07-14T10:00:00.000Z"),
    sampleBody: "x".repeat(2048),
    totalCount: 1200,
    severityMax: 17,
    band: "error" as const,
    origin: "mined",
    hidden: false,
    mute: null,
    ...over,
  });

  it("drops the sample body and flattens an active mute", () => {
    const out = projectPatternsForModel([
      pattern(),
      pattern({
        id: "pat-2",
        hidden: true,
        mute: {
          mutedAt: new Date("2026-07-10T00:00:00.000Z"),
          mutedBy: { type: "user", id: "u1", name: "Ada" },
          reason: "noisy retry",
          until: new Date("2026-07-17T00:00:00.000Z"),
        },
      }),
    ]) as { patterns: LeanLogPattern[]; returned: number };

    expect(out.returned).toBe(2);
    expect(out.patterns[0]).toEqual({
      id: "pat-1",
      template: "retry <*> failed",
      totalCount: 1200,
      band: "error",
      origin: "mined",
      lastSeenAt: "2026-07-14T10:00:00.000Z",
    });
    expect(out.patterns[1]).toMatchObject({
      hidden: true,
      mute: {
        mutedAt: "2026-07-10T00:00:00.000Z",
        mutedBy: "Ada",
        reason: "noisy retry",
        until: "2026-07-17T00:00:00.000Z",
      },
    });
  });

  it("passes an unexpected shape through unchanged", () => {
    const weird = { notAList: true };
    expect(projectPatternsForModel(weird)).toBe(weird);
  });
});
