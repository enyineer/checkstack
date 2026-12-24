import "@checkstack/test-utils-frontend/setup";
import { afterEach, describe, expect, it } from "bun:test";
import { cleanup, renderPlugin } from "@checkstack/test-utils-frontend";
import type { TraceSpan } from "@checkstack/tracestream-common";
import { SpanDetailPanel } from "./SpanDetailPanel";

afterEach(() => cleanup());

const span: TraceSpan = {
  id: "row-1",
  traceId: "5b8aa5a2d2c872e8321cf37308d69df2",
  spanId: "051581bf3cb55c13",
  parentSpanId: null,
  name: "GET /checkout",
  kind: "server",
  serviceName: "checkout",
  startTs: new Date("2026-12-16T12:00:05.100Z"),
  endTs: new Date("2026-12-16T12:00:05.451Z"),
  durationMs: 351,
  statusCode: "ok",
  statusMessage: null,
  attributes: null,
  resourceAttributes: null,
  events: null,
  links: null,
};

describe("SpanDetailPanel", () => {
  it("tells start and end of a short span apart (LATE-46)", async () => {
    const view = await renderPlugin({ ui: <SpanDetailPanel span={span} /> });
    const text = view.container.textContent ?? "";
    expect(text).toContain("05.100");
    expect(text).toContain("05.451");
    expect(text).toContain("Step ID");
    expect(text).not.toMatch(/\bspan id\b/i);
  });
});
