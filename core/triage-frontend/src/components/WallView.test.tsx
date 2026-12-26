import "@checkstack/test-utils-frontend/setup";
import { afterEach, describe, expect, it } from "bun:test";
import { cleanup, render } from "@testing-library/react";
import type { WallSnapshot } from "@checkstack/triage-common";
import { NO_VALUE } from "@checkstack/ui";
import { FIXTURE_NOW, minutesAgo } from "../testing/fixtures";
import { WallView } from "./WallView";

afterEach(() => cleanup());

const snapshot: WallSnapshot = {
  title: "My teams",
  generatedAt: FIXTURE_NOW.toISOString(),
  window: { from: minutesAgo(360), to: FIXTURE_NOW.toISOString(), buckets: 1 },
  kpis: { down: 0, degraded: 0, maintenance: 0, up: 2, nodata: 0 },
  tiles: [],
  truncated: false,
  incomplete: false,
};

describe("WallView", () => {
  it("shows a dash, never a zero, while its data loads (DEF-39)", () => {
    const view = render(
      <WallView snapshot={snapshot} lastUpdatedAt={undefined} pausedAt={null} />,
    );
    const values = [...view.container.querySelectorAll("dd")].map((dd) => dd.textContent);
    expect(values).toEqual([NO_VALUE, NO_VALUE, NO_VALUE]);
  });

  it("brings its own clock on a wall link, and none inside the kiosk frame (AI-21)", () => {
    const alone = render(
      <WallView snapshot={snapshot} lastUpdatedAt={FIXTURE_NOW} pausedAt={null} />,
    );
    expect(alone.container.querySelectorAll("time")).toHaveLength(1);
    cleanup();
    const framed = render(
      <WallView snapshot={snapshot} lastUpdatedAt={FIXTURE_NOW} pausedAt={null} framed />,
    );
    expect(framed.container.querySelectorAll("time")).toHaveLength(0);
    expect(framed.queryByText(/Updated/)).toBeNull();
    // What is wrong is still said.
    framed.rerender(
      <WallView snapshot={snapshot} lastUpdatedAt={FIXTURE_NOW} pausedAt={FIXTURE_NOW} framed />,
    );
    expect(framed.getByText(/no fresh data/)).toBeTruthy();
  });

  it("says what is missing in words of the wall, never as sources", () => {
    const partial = { ...snapshot, incomplete: true };
    const alone = render(
      <WallView snapshot={partial} lastUpdatedAt={FIXTURE_NOW} pausedAt={null} />,
    );
    expect(alone.container.textContent).toContain("Some problems may be missing.");
    expect(alone.container.textContent).not.toContain("sources");
    cleanup();
    const framed = render(
      <WallView snapshot={partial} lastUpdatedAt={FIXTURE_NOW} pausedAt={null} framed />,
    );
    expect(framed.getByText("Some problems may be missing.")).toBeTruthy();
  });
});
