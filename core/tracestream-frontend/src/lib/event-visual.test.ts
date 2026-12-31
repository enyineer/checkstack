import { describe, expect, it } from "bun:test";
import { TRACE_IMPORTANT_EVENT_TYPES } from "@checkstack/tracestream-common";
import { importantEventVisual } from "./event-visual";

describe("importantEventVisual", () => {
  it("returns a visual with an icon, status and label for every event type", () => {
    for (const type of TRACE_IMPORTANT_EVENT_TYPES) {
      const visual = importantEventVisual(type);
      expect(visual.icon).toBeDefined();
      expect(visual.label.length).toBeGreaterThan(0);
      expect(visual.status).toBeTruthy();
    }
  });

  it("maps recovery to up and silence to degraded", () => {
    expect(importantEventVisual("silence_recovered").status).toBe("up");
    expect(importantEventVisual("silence").status).toBe("degraded");
  });

  it("marks an error spike as down, matching the logstream spike visual", () => {
    const visual = importantEventVisual("error_spike");
    expect(visual.status).toBe("down");
    expect(visual.label).toBe("Error spike");
  });
});
