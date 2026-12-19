import "@checkstack/test-dom-setup";
import { afterEach, describe, expect, it } from "bun:test";
import { cleanup, render } from "@testing-library/react";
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
