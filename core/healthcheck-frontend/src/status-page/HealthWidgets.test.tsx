import "@checkstack/test-utils-frontend/setup";
import { readFileSync } from "node:fs";
import path from "node:path";
import { afterEach, describe, expect, it } from "bun:test";
import { cleanup, fireEvent, render, within } from "@testing-library/react";
import {
  BannerRenderer,
  GroupStatusRenderer,
  SystemHealthRenderer,
  UptimeRenderer,
} from "./HealthWidgets";
import {
  PUBLIC_STATUS_WORD,
  PublicStatusPill,
  publicStatusStyle,
} from "@checkstack/status-page-frontend/public-kit";
import type { PublicStatus } from "@checkstack/status-page-common";
import { healthStatusPageExtensions } from "./extensions";

afterEach(() => cleanup());

const q = (ui: React.ReactElement) => within(render(ui).container);

describe("banner renderer", () => {
  it("shows the title the resolver derived", () => {
    expect(
      q(<BannerRenderer data={{ status: "major_outage", title: "Major outage" }} />).getByText(
        "Major outage",
      ),
    ).toBeTruthy();
  });
});

describe("public statuses", () => {
  it("gives every status its own word and its own pair of sign and color", () => {
    const words = new Set<string>();
    const looks = new Set<string>();
    const all = Object.keys(PUBLIC_STATUS_WORD) as PublicStatus[];
    for (const status of all) {
      const { container } = render(<PublicStatusPill status={status} />);
      words.add(container.textContent ?? "");
      looks.add(`${container.querySelector("svg")?.innerHTML} ${publicStatusStyle({ status }).text}`);
    }
    expect(all).toHaveLength(6);
    expect(words.size).toBe(all.length);
    expect(looks.size).toBe(all.length);
  });
});

describe("system health renderer", () => {
  const data = {
    systems: [
      { label: "API", status: "operational" as const, uptimePct: 99.5 },
      { label: "DB", status: "major_outage" as const },
    ],
  };

  it("renders one row per system with its public status word", () => {
    const view = q(<SystemHealthRenderer data={data} label="Systems" />);
    expect(view.getByText("API")).toBeTruthy();
    expect(view.getByText("Operational")).toBeTruthy();
    expect(view.getByText("Major outage")).toBeTruthy();
  });

  it("shows the uptime readout only for a system that carries one", () => {
    const view = q(<SystemHealthRenderer data={data} />);
    expect(view.getAllByText("99.50% uptime")).toHaveLength(1);
  });

  it("says which time the uptime is about, and draws one sign per row", () => {
    const { container } = render(
      <SystemHealthRenderer data={{ ...data, uptimeDays: 30 }} label="Systems" />,
    );
    expect(container.textContent).toContain("Uptime in the last 30 days.");
    for (const row of container.querySelectorAll("li")) {
      expect(row.querySelectorAll("svg")).toHaveLength(1);
    }
  });
});

describe("group status renderer", () => {
  const healthy = {
    label: "Core",
    status: "operational" as const,
    systems: [
      { label: "API", status: "operational" as const },
      { label: "DB", status: "operational" as const },
    ],
    collapseWhenHealthy: true,
  };

  it("collapses to a summary while every member is operational, and expands on request", () => {
    const view = q(<GroupStatusRenderer data={healthy} />);
    expect(view.getByText("All 2 systems are operational.")).toBeTruthy();
    expect(view.queryByText("API")).toBeNull();
    fireEvent.click(view.getByRole("button", { name: /Show systems/ }));
    expect(view.getByText("API")).toBeTruthy();
  });

  it("stays open when a member is not operational", () => {
    const view = q(
      <GroupStatusRenderer
        data={{
          ...healthy,
          status: "degraded",
          systems: [
            { label: "API", status: "operational" },
            { label: "DB", status: "degraded" },
          ],
        }}
      />,
    );
    expect(view.getByText("DB")).toBeTruthy();
    expect(view.queryByRole("button", { name: /systems/ })).toBeNull();
  });

  it("uses the config label over the group's own name", () => {
    const view = q(<GroupStatusRenderer data={healthy} label="Public name" />);
    expect(view.getByText("Public name")).toBeTruthy();
  });
});

describe("uptime renderer", () => {
  it("says there is no data rather than 0.00% when there are no buckets", () => {
    const view = q(<UptimeRenderer data={{ label: "API", uptimePct: 0, bars: [] }} />);
    expect(view.getByText("There is no uptime to show for this time yet.")).toBeTruthy();
    expect(view.queryByText(/0\.00%/)).toBeNull();
  });

  it("renders the hero figure and one bar per day", () => {
    const view = q(
      <UptimeRenderer
        data={{
          label: "API",
          uptimePct: 99.5,
          bars: [
            { date: "2026-07-01T00:00:00Z", uptimePct: 100, status: "operational" },
            { date: "2026-07-02T00:00:00Z", uptimePct: 99, status: "degraded" },
          ],
        }}
      />,
    );
    expect(view.getByText(/99\.50%/)).toBeTruthy();
    expect(view.getAllByRole("img")).toHaveLength(2);
  });
});

describe("health status-page contribution", () => {
  it("keeps every persisted widget type id (statuspage namespace)", () => {
    expect(
      healthStatusPageExtensions.map((e) => e.metadata?.widgetTypeId).toSorted(),
    ).toEqual([
      "statuspage.banner",
      "statuspage.groupStatus",
      "statuspage.systemHealth",
      "statuspage.uptime",
    ]);
  });
});

describe("the preview of the builder", () => {
  it("lays rows out by the width of the block, not of the window (DEF-27)", () => {
    const source = readFileSync(path.join(import.meta.dir, "HealthWidgets.tsx"), "utf8");
    const row = source.slice(source.indexOf("const StatusRow"), source.indexOf("const NoSystems"));
    expect(row).not.toMatch(/[" ](?:sm|md|lg|min-\[)/);
    expect(row).toContain("@lg:flex-nowrap");
  });
});
