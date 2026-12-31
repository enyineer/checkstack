import { describe, expect, it } from "bun:test";
import { readSignalsFilters } from "@checkstack/telemetry-common";
import { buildSignalsTraceHref } from "./signals-trace-link";

describe("buildSignalsTraceHref", () => {
  it("opens the Traces tab on the stream + trace with a padded absolute window", () => {
    const href = buildSignalsTraceHref({
      streamId: "s1",
      traceId: "abc",
      startTs: new Date("2026-03-01T10:00:00.000Z"),
      endTs: new Date("2026-03-01T10:00:05.000Z"),
    });
    const [path, query] = href.split("?");
    expect(path).toBe("/signals/traces");
    const params = new URLSearchParams(query);
    expect(params.get("from")).toBe("2026-03-01T09:59:00.000Z");
    expect(params.get("to")).toBe("2026-03-01T10:01:05.000Z");
    const filters = readSignalsFilters({ params });
    expect(filters.stream).toEqual(["s1"]);
    expect(filters.trace).toBe("abc");
  });
});
