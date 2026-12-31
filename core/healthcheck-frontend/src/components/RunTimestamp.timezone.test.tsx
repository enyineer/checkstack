import "@checkstack/test-utils-frontend/setup";
import { afterEach, describe, expect, it } from "bun:test";
import { cleanup, render } from "@testing-library/react";
import { setTimeZonePreference } from "@checkstack/ui";
import { RunTimestamp } from "./HealthCheckRunsTable";

afterEach(() => {
  cleanup();
  setTimeZonePreference({ preference: "local" });
});

/**
 * The runs table and the run history list stamp every run through
 * `RunTimestamp`. It renders in the display time zone (Settings > Appearance),
 * for the visible text AND the exact-time tooltip. 23:30:15 UTC is still
 * 4 March in UTC but already 12:30 PM on 5 March in Auckland.
 */
describe("RunTimestamp time zone", () => {
  const timestamp = new Date("2026-03-04T23:30:15Z");

  it("renders the run time in the display zone, tooltip with seconds", () => {
    setTimeZonePreference({ preference: "UTC" });
    const inUtc = render(<RunTimestamp timestamp={timestamp} />).container.firstElementChild!;
    const utcText = inUtc.textContent ?? "";
    const utcTitle = inUtc.getAttribute("title") ?? "";
    cleanup();
    setTimeZonePreference({ preference: "Pacific/Auckland" });
    const inAuckland = render(<RunTimestamp timestamp={timestamp} />).container.firstElementChild!;
    expect(utcText).toContain("Mar 4");
    expect(utcText).toContain("11:30");
    expect(utcTitle).toContain("11:30:15");
    expect(inAuckland.textContent).toContain("Mar 5");
    expect(inAuckland.textContent).toContain("12:30");
    expect(inAuckland.getAttribute("title")).toContain("12:30:15");
  });
});
