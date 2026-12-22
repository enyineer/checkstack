import "@checkstack/test-dom-setup";
import { afterEach, describe, expect, it } from "bun:test";
import { act, cleanup, render } from "@testing-library/react";
import { setTimeZonePreference } from "../formatting/time-zone";
import { DateTimeText } from "./DateTimeText";

afterEach(() => cleanup());

describe("DateTimeText", () => {
  const value = new Date("2026-03-04T09:05:00Z");

  it("never wraps and carries the full date as its tooltip", () => {
    const { container } = render(<DateTimeText value={value} mode="datetime" />);
    const time = container.querySelector("time")!;
    expect(time.className).toContain("whitespace-nowrap");
    expect(time.getAttribute("title")).toBeTruthy();
    expect(time.getAttribute("datetime")).toBe(value.toISOString());
  });

  it("is relative by default, with the exact time on hover", () => {
    const { container } = render(<DateTimeText value={new Date(Date.now() - 5 * 60_000)} />);
    const time = container.querySelector("time")!;
    expect(time.textContent).toContain("5 minutes ago");
    expect(time.getAttribute("title")).not.toContain("ago");
  });

  it("renders nothing for an absent or invalid value", () => {
    expect(render(<DateTimeText value={null} />).container.querySelector("time")).toBeNull();
    expect(render(<DateTimeText value="nope" />).container.querySelector("time")).toBeNull();
  });
});

describe("DateTimeText modes and time zone", () => {
  const value = new Date("2026-03-04T23:30:15Z");

  afterEach(() => setTimeZonePreference({ preference: "local" }));

  it("renders absolute modes in the user's display zone", () => {
    setTimeZonePreference({ preference: "UTC" });
    const utc = render(<DateTimeText value={value} mode="datetime" />).container.querySelector("time")!.textContent;
    cleanup();
    setTimeZonePreference({ preference: "Pacific/Auckland" });
    const auckland = render(<DateTimeText value={value} mode="datetime" />).container.querySelector("time")!.textContent;
    expect(utc).toContain("Mar 4");
    expect(utc).toContain("11:30");
    // 23:30 UTC is already the next day, 12:30 PM, in Auckland.
    expect(auckland).toContain("Mar 5");
    expect(auckland).toContain("12:30");
  });

  it("follows a change of the preference while mounted", () => {
    setTimeZonePreference({ preference: "UTC" });
    const { container } = render(<DateTimeText value={value} mode="time" />);
    const before = container.querySelector("time")!.textContent;
    act(() => setTimeZonePreference({ preference: "Pacific/Auckland" }));
    expect(container.querySelector("time")!.textContent).not.toBe(before);
  });

  it("shows seconds only in datetime-seconds", () => {
    setTimeZonePreference({ preference: "UTC" });
    const seconds = render(<DateTimeText value={value} mode="datetime-seconds" />).container.querySelector("time")!;
    expect(seconds.textContent).toContain("15");
    expect(seconds.textContent).toMatch(/11:30:15/);
    cleanup();
    const plain = render(<DateTimeText value={value} mode="datetime" />).container.querySelector("time")!;
    expect(plain.textContent).not.toMatch(/11:30:15/);
  });

  it("shows only the date or only the time", () => {
    setTimeZonePreference({ preference: "UTC" });
    expect(render(<DateTimeText value={value} mode="date" />).container.querySelector("time")!.textContent).not.toMatch(/11:30/);
    cleanup();
    expect(render(<DateTimeText value={value} mode="time" />).container.querySelector("time")!.textContent).not.toContain("Mar");
  });
});
