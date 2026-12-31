import { describe, expect, test } from "bun:test";
import {
  buildMaintenanceNotificationBody,
  maintenanceNotificationDetails,
} from "./notification-body";

const WINDOW = {
  startAt: new Date("2026-08-01T22:00:00.000Z"),
  endAt: new Date("2026-08-02T02:30:00.000Z"),
};

describe("maintenanceNotificationDetails", () => {
  test("sends the window as moments, so each reader sees it in their own zone", () => {
    expect(maintenanceNotificationDetails(WINDOW)).toEqual({
      times: [
        {
          label: "When",
          start: "2026-08-01T22:00:00.000Z",
          end: "2026-08-02T02:30:00.000Z",
        },
      ],
    });
  });

  test("accepts ISO strings (the wire form) as well as Dates", () => {
    expect(
      maintenanceNotificationDetails({
        startAt: "2026-08-01T22:00:00.000Z",
        endAt: "2026-08-02T02:30:00.000Z",
      }),
    ).toEqual(maintenanceNotificationDetails(WINDOW));
  });

  test("omits the window when an end is missing or cannot be read", () => {
    expect(
      maintenanceNotificationDetails({ startAt: WINDOW.startAt, endAt: undefined }),
    ).toBeUndefined();
    expect(
      maintenanceNotificationDetails({ startAt: null, endAt: WINDOW.endAt }),
    ).toBeUndefined();
    expect(
      maintenanceNotificationDetails({ startAt: "not-a-date", endAt: WINDOW.endAt }),
    ).toBeUndefined();
  });
});

describe("buildMaintenanceNotificationBody", () => {
  test("says what happened and what is planned, and never a finished time", () => {
    const body = buildMaintenanceNotificationBody({
      maintenanceTitle: "Database upgrade",
      actionText: "scheduled",
      description: "Upgrading Postgres to 17. Expect ~10 minutes of downtime.",
      updateMessageSuffix: "",
    });

    expect(body).toContain('Maintenance **"Database upgrade"** has been scheduled.');
    expect(body).not.toContain("UTC");
    expect(body).not.toContain("When");
    expect(body).toContain("Upgrading Postgres to 17");
  });

  test("degrades to the original one-liner when there is nothing extra", () => {
    // The pre-existing behavior must survive for a maintenance with no
    // description and no usable window.
    const body = buildMaintenanceNotificationBody({
      maintenanceTitle: "Quick restart",
      actionText: "started",
      updateMessageSuffix: "",
    });

    expect(body).toBe('Maintenance **"Quick restart"** has been started.');
  });

  test("omits the description line when it is blank rather than leaving a gap", () => {
    const body = buildMaintenanceNotificationBody({
      maintenanceTitle: "Quick restart",
      actionText: "started",
      description: "   \n\n  ",
      updateMessageSuffix: "",
    });

    expect(body).toBe('Maintenance **"Quick restart"** has been started.');
  });

  test("treats a null description as absent", () => {
    const body = buildMaintenanceNotificationBody({
      maintenanceTitle: "Quick restart",
      actionText: "started",
      description: null,
      updateMessageSuffix: "",
    });

    expect(body).not.toContain("null");
  });

  test("preserves authored markdown in the description", () => {
    // Escaping here would show raw `[text](url)` source in an email - the exact
    // bug the shared sanitizer was written to avoid.
    const body = buildMaintenanceNotificationBody({
      maintenanceTitle: "Migration",
      actionText: "scheduled",
      description: "See the [runbook](https://example.com/runbook).",
      updateMessageSuffix: "",
    });

    expect(body).toContain("[runbook](https://example.com/runbook)");
  });

  test("strips control characters from the description", () => {
    // Escapes rather than literal bytes: a raw NUL/ESC in a source file is
    // invisible in a diff and gets mangled by tooling.
    const body = buildMaintenanceNotificationBody({
      maintenanceTitle: "Migration",
      actionText: "scheduled",
      description: "Danger\u0000zone\u001B[31m",
      updateMessageSuffix: "",
    });

    expect(body).toContain("Dangerzone[31m");
    expect(body).not.toContain("\u0000");
    expect(body).not.toContain("\u001B");
  });

  test("bounds a very long description", () => {
    const body = buildMaintenanceNotificationBody({
      maintenanceTitle: "Migration",
      actionText: "scheduled",
      description: "x".repeat(5000),
      updateMessageSuffix: "",
    });

    expect(body.length).toBeLessThan(1000);
    expect(body).toContain("...");
  });

  test("keeps the update-message suffix last", () => {
    const body = buildMaintenanceNotificationBody({
      maintenanceTitle: "Migration",
      actionText: "updated",
      description: "Planned work",
      updateMessageSuffix: "\n\nRunning 20 minutes late.",
    });

    expect(body.endsWith("Running 20 minutes late.")).toBe(true);
  });

  test("separates every block with a blank line so markdown renders it", () => {
    const body = buildMaintenanceNotificationBody({
      maintenanceTitle: "Migration",
      actionText: "scheduled",
      description: "Planned work",
      updateMessageSuffix: "",
    });

    // Single newlines are not paragraph breaks in markdown; without the blank
    // line the sentence and the description would run together.
    expect(body.split("\n\n")).toHaveLength(2);
  });
});
