import "@checkstack/test-utils-frontend/setup";
import { afterEach, describe, expect, it } from "bun:test";
import { cleanup, render } from "@testing-library/react";
import { ScheduleTimeline } from "./ScheduleTimeline";

afterEach(() => cleanup());

const from = new Date("2026-12-19T16:00:00Z");
const to = new Date("2027-01-02T16:00:00Z");
const shifts = [
  { start: from, end: new Date("2026-12-21T09:00:00Z"), user: { userId: "u1", name: "Tomas" } },
  { start: new Date("2026-12-21T09:00:00Z"), end: to, user: { userId: "u2", name: "Alex Rivera" } },
];

/**
 * The bars used to end 3rem before the edge of the box, because the header and
 * the rows kept that room for the name of the last (partial) day. Now they fill
 * the box, and a day too short for its name shows only its line, so no name is
 * ever cut ("Sat 2" once rendered as "Sat"). jsdom has no layout: the pixel
 * check is the E2E `schedule-timeline-layout.spec.ts`.
 */
describe("ScheduleTimeline fills its box", () => {
  const renderTimeline = (now?: Date) =>
    render(
      <ScheduleTimeline
        rows={[{ id: "r", label: "On call", shifts, emphasis: true }]}
        from={from}
        to={to}
        timeZone="UTC"
        now={now}
      />,
    );

  it("keeps no empty strip at the end of the header or a row", () => {
    const { getByTestId, container } = renderTimeline();
    expect(getByTestId("schedule-timeline-header").className).not.toMatch(/\bmr-/);
    expect(container.querySelector('[data-testid="schedule-timeline-gutter"]')).toBeNull();
  });

  it("is wide enough that neighboring day labels do not collide", () => {
    const { getByTestId } = renderTimeline();
    expect(getByTestId("schedule-timeline-content").className).toContain("min-w-[52rem]");
  });

  it("leaves out the name of a last day that has no room for it", () => {
    const { getAllByTestId } = renderTimeline();
    const labels = getAllByTestId("timeline-day-label").map((l) => l.textContent);
    expect(labels.at(-1)).toBe("Fri 1");
    expect(labels).toHaveLength(13);
  });

  it("marks now and names the zone the days are in", () => {
    const { getByTestId, container } = renderTimeline(new Date("2026-12-26T16:00:00Z"));
    expect(getByTestId("timeline-now").style.left).toBe("50%");
    expect(container.textContent).toContain("Days and handoffs in UTC.");
    cleanup();
    expect(renderTimeline(new Date("2027-02-01T00:00:00Z")).queryByTestId("timeline-now")).toBeNull();
  });
});

// Regression (fin/11): the line went through the letters of the name under it.
describe("the now line", () => {
  it("passes behind the names, which carry their own background", () => {
    const { getByTestId, getAllByTestId } = render(
      <ScheduleTimeline
        rows={[{ id: "r", label: "On call", shifts, emphasis: true }]}
        from={from}
        to={to}
        timeZone="UTC"
        now={new Date("2026-12-21T12:00:00Z")}
      />,
    );
    const layer = (element: HTMLElement) => Number(/\bz-(\d+)\b/.exec(element.className)?.[1] ?? 0);
    const line = layer(getByTestId("timeline-now"));
    for (const name of getAllByTestId("timeline-name")) {
      expect(layer(name)).toBeGreaterThan(line);
      expect(name.className).toContain("bg-surface-inset");
      // A stacking context on the bar itself would trap the name below the line.
      expect(name.closest("li")!.className).not.toMatch(/\bz-\d/);
    }
  });
});

describe("every block exposes its full person and time", () => {
  it("names the person and the times in the title and the accessible name", () => {
    const { getAllByRole } = render(
      <ScheduleTimeline
        rows={[{ id: "r", label: "On call", shifts, emphasis: true }]}
        from={from}
        to={to}
        timeZone="UTC"
      />,
    );
    const items = getAllByRole("listitem");
    expect(items).toHaveLength(2);
    for (const item of items) {
      const name = item.getAttribute("aria-label")!;
      expect(item.getAttribute("title")).toBe(name);
      expect(name).toMatch(/^(Tomas|Alex Rivera), .+ to .+/);
    }
  });
});
