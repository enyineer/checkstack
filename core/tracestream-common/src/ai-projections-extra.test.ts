import { describe, it, expect } from "bun:test";
import { projectFindTraceByIdForModel } from "./ai-projections";

describe("projectFindTraceByIdForModel", () => {
  it("flattens each match and passes unknown shapes through", () => {
    const out = projectFindTraceByIdForModel({
      matches: [
        {
          id: "s1",
          streamName: "prod",
          summary: {
            traceId: "t1",
            rootServiceName: "api",
            rootSpanName: "GET /",
            startTs: new Date("2026-01-01T00:00:00Z"),
            lastSpanAt: new Date("2026-01-01T00:00:01Z"),
            durationMs: 12,
            spanCount: 3,
            errorSpanCount: 1,
            hasError: true,
            retained: true,
          },
        },
      ],
    }) as { matches: Record<string, unknown>[] };
    expect(out.matches[0].streamId).toBe("s1");
    expect(out.matches[0].traceId).toBe("t1");
    expect(out.matches[0].retained).toBeUndefined();
    expect(projectFindTraceByIdForModel(5)).toBe(5);
  });
});
