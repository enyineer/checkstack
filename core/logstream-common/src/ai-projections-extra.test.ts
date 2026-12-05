import { describe, it, expect } from "bun:test";
import { projectTraceCorrelationForModel } from "./ai-projections";

describe("projectTraceCorrelationForModel", () => {
  it("returns lean lines per stream and passes unknown shapes through", () => {
    const out = projectTraceCorrelationForModel({
      matches: [
        {
          id: "s1",
          streamName: "api",
          events: [
            {
              ts: new Date("2026-01-01T00:00:00Z"),
              band: "error",
              body: "x".repeat(500),
              traceId: "t",
            },
          ],
        },
      ],
    }) as {
      matches: {
        streamId: string;
        events: { body: string; truncated?: boolean }[];
      }[];
    };
    expect(out.matches[0].streamId).toBe("s1");
    expect(out.matches[0].events[0].body.length).toBe(300);
    expect(out.matches[0].events[0].truncated).toBe(true);
    expect(projectTraceCorrelationForModel("nope")).toBe("nope");
  });
});
