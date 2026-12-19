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
 * The day header labels sit at the left edge of their day, so the last (partial)
 * day's label used to run past the end of the grid and get clipped ("Sat 2").
 * jsdom has no layout, so the contract is pinned on the structure that makes the
 * header and the grid share one width: both carry the same trailing gutter, which
 * is where the last label extends. The pixel check is the E2E
 * `schedule-timeline-layout.spec.ts`.
 */
describe("ScheduleTimeline header and grid share one width", () => {
  const renderTimeline = () =>
    render(
      <ScheduleTimeline
        rows={[{ id: "r", label: "On call", shifts, emphasis: true }]}
        from={from}
        to={to}
        timeZone="UTC"
      />,
    );

  it("reserves a trailing gutter in the header and in every row", () => {
    const { getByTestId, container } = renderTimeline();
    const header = getByTestId("schedule-timeline-header");
    expect(header.className).toContain("mr-12");
    const gutters = container.querySelectorAll('[data-testid="schedule-timeline-gutter"]');
    expect(gutters).toHaveLength(1);
    expect(gutters[0]!.className).toContain("w-12");
  });

  it("is wide enough that neighbouring day labels do not collide", () => {
    const { getByTestId } = renderTimeline();
    expect(getByTestId("schedule-timeline-content").className).toContain("min-w-[52rem]");
  });

  it("renders a label for the last partial day", () => {
    const { getAllByTestId } = renderTimeline();
    const labels = getAllByTestId("timeline-day-label").map((l) => l.textContent);
    expect(labels.at(-1)).toBe("Sat 2");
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
