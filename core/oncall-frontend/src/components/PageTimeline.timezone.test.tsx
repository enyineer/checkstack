import "@checkstack/test-utils-frontend/setup";
import { afterEach, describe, expect, it } from "bun:test";
import { cleanup, render } from "@testing-library/react";
import { setTimeZonePreference } from "@checkstack/ui";
import type { PageTimelineEvent } from "@checkstack/oncall-common";
import { PageTimeline } from "./PageTimeline";

afterEach(() => {
  cleanup();
  setTimeZonePreference({ preference: "local" });
});

const event: PageTimelineEvent = {
  id: "e1",
  at: new Date("2026-03-04T23:30:15Z"),
  type: "resolved",
  level: null,
  cycle: null,
  user: null,
  channel: null,
  detail: null,
};

/**
 * Every time on the page timeline renders in the user's DISPLAY time zone
 * (Settings > Appearance), not the browser's. 23:30:15 UTC is still 4 March in
 * UTC but already 12:30 PM on 5 March in Auckland.
 */
describe("PageTimeline time zone", () => {
  const shown = (): string =>
    render(<PageTimeline events={[event]} />).container.querySelector("time")!.textContent ?? "";

  it("shows the event time in the display zone, with seconds", () => {
    setTimeZonePreference({ preference: "UTC" });
    const utc = shown();
    cleanup();
    setTimeZonePreference({ preference: "Pacific/Auckland" });
    const auckland = shown();
    expect(utc).toContain("Mar 4");
    expect(utc).toContain("11:30:15");
    expect(auckland).toContain("Mar 5");
    expect(auckland).toContain("12:30:15");
  });
});
