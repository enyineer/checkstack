import { describe, test, expect } from "bun:test";
import {
  presentImportance,
  summarizeDeliveryAttempts,
} from "./notificationDisplay.logic";

describe("presentImportance", () => {
  test("maps critical to down with its label", () => {
    expect(presentImportance({ importance: "critical" })).toEqual({
      label: "Critical",
      status: "down",
    });
  });

  test("maps warning to degraded with its label", () => {
    expect(presentImportance({ importance: "warning" })).toEqual({
      label: "Warning",
      status: "degraded",
    });
  });

  test("maps info to neutral with its label", () => {
    expect(presentImportance({ importance: "info" })).toEqual({
      label: "Info",
      status: "neutral",
    });
  });
});

describe("summarizeDeliveryAttempts", () => {
  test("counts successes and failures across the page", () => {
    expect(
      summarizeDeliveryAttempts({
        attempts: [
          { status: "success" },
          { status: "failure" },
          { status: "success" },
          { status: "failure" },
          { status: "failure" },
        ],
      }),
    ).toEqual({ successes: 2, failures: 3 });
  });

  test("returns zeroes for an empty page", () => {
    expect(summarizeDeliveryAttempts({ attempts: [] })).toEqual({
      successes: 0,
      failures: 0,
    });
  });
});
