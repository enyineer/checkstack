import { describe, expect, it } from "bun:test";
import {
  buildSignalsLogsHref,
} from "./explore-link";

describe("buildSignalsLogsHref", () => {
  it("opens the Signals Logs tab on the stream and trace over an absolute window", () => {
    expect(
      buildSignalsLogsHref({
        streamId: "s1",
        traceId: "abc",
        from: new Date("2026-03-01T10:00:00.000Z"),
        to: new Date("2026-03-01T10:05:00.000Z"),
      }),
    ).toBe(
      "/signals/logs?from=2026-03-01T10%3A00%3A00.000Z&to=2026-03-01T10%3A05%3A00.000Z&stream=s1&trace=abc",
    );
  });
});
