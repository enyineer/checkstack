import "@checkstack/test-utils-frontend/setup";
import { afterEach, beforeEach, describe, expect, it } from "bun:test";
import { fireEvent, within } from "@testing-library/react";
import { renderPlugin } from "@checkstack/test-utils-frontend";
import {
  createFrontendPlugin,
  createSlotExtension,
  pluginRegistry,
} from "@checkstack/frontend-api";
import {
  TriageGroupActionsSlot,
  TriageGroupDetailSlot,
  TriageSummarySlot,
  type GetIssuesOutput,
  type TriageGroupContext,
  type TriageSummaryContext,
} from "@checkstack/triage-common";
import {
  FIXTURE_NOW,
  makeGroup,
  makeIssue,
  makeIssuesOutput,
} from "../testing/fixtures";
import { TriageQueue } from "./TriageQueue";

const summaryContext: TriageSummaryContext = {
  scope: "all",
  environmentId: undefined,
};

const threeSystems = makeIssuesOutput({
  groups: [
    makeGroup({
      systemId: "a",
      systemName: "checkout-api",
      worstSeverity: "critical",
      issues: [
        makeIssue({ id: "a1", systemId: "a", title: "HTTP check" }),
        makeIssue({ id: "a2", systemId: "a", title: "Latency SLO" }),
      ],
      downstreamSystemIds: ["x"],
    }),
    makeGroup({
      systemId: "b",
      systemName: "billing",
      status: "degraded",
      worstSeverity: "warn",
      ownerTeam: null,
      acknowledgement: {
        byUserId: "u1",
        byName: "Nico",
        at: FIXTURE_NOW.toISOString(),
        note: null,
      },
      issues: [makeIssue({ id: "b1", systemId: "b", title: "Error rate" })],
    }),
    makeGroup({
      systemId: "c",
      systemName: "search",
      status: null,
      worstSeverity: "info",
      issues: [makeIssue({ id: "c1", systemId: "c", title: "Minor incident" })],
    }),
  ],
  healthy: { count: 18 },
});

const renderQueue = ({ data }: { data: GetIssuesOutput }) =>
  renderPlugin({
    ui: (
      <TriageQueue
        data={data}
        grantedRules={[]}
        now={FIXTURE_NOW}
        systemsHref="/systems"
        summaryContext={summaryContext}
      />
    ),
  });

const rowOf = (view: Awaited<ReturnType<typeof renderQueue>>, id: string) => {
  const row = view.container.querySelector(`[data-system-id="${id}"]`);
  if (!(row instanceof HTMLElement)) throw new Error(`no row ${id}`);
  return row;
};

beforeEach(() => pluginRegistry.reset());
afterEach(() => pluginRegistry.reset());

describe("TriageQueue", () => {
  it("renders one row per system with status, chips, since and owner", async () => {
    const view = await renderQueue({ data: threeSystems });
    expect(view.getAllByRole("columnheader").map((h) => h.textContent)).toEqual([
      "Status",
      "System",
      "Problems",
      "Since",
      "Owner",
      "Details",
    ]);
    const checkout = within(rowOf(view, "a"));
    expect(checkout.getByText("Down")).toBeTruthy();
    expect(checkout.getByRole("link", { name: "checkout-api" })).toBeTruthy();
    expect(checkout.getByText("HTTP check")).toBeTruthy();
    expect(checkout.getByText("+1 downstream")).toBeTruthy();
    expect(checkout.getByText("34m")).toBeTruthy();
    expect(checkout.getByText("Payments")).toBeTruthy();
    expect(within(rowOf(view, "b")).getByText("Acked by Nico")).toBeTruthy();
  });

  it("starts collapsed with three systems and expands a row on click", async () => {
    const view = await renderQueue({ data: threeSystems });
    expect(view.queryByRole("list", { name: "Problems of checkout-api" })).toBeNull();

    // Clicking the row (not one of its links) expands it inline.
    fireEvent.click(within(rowOf(view, "a")).getByText("Latency SLO"));
    const issues = view.getByRole("list", { name: "Problems of checkout-api" });
    expect(within(issues).getAllByRole("listitem")).toHaveLength(2);
    expect(view.getByRole("link", { name: "Open system" })).toBeTruthy();
    expect(view.getByRole("button", { name: "Acknowledge" })).toBeTruthy();
    expect(view.getByText("Also affects 1 downstream system")).toBeTruthy();

    const chevron = view.getByRole("button", {
      name: "Hide details of checkout-api",
    });
    expect(chevron.getAttribute("aria-expanded")).toBe("true");
    expect(chevron.getAttribute("aria-controls")).toBe("triage-row-details-a");
    expect(view.container.querySelector("#triage-row-details-a")).not.toBeNull();

    // The chevron is a real button that collapses it again.
    fireEvent.click(chevron);
    expect(view.queryByRole("list", { name: "Problems of checkout-api" })).toBeNull();
    expect(
      view
        .getByRole("button", { name: "Show details of checkout-api" })
        .getAttribute("aria-expanded"),
    ).toBe("false");
  });

  it("starts expanded when only one or two systems need attention", async () => {
    const view = await renderQueue({
      data: { ...threeSystems, groups: threeSystems.groups.slice(0, 2) },
    });
    expect(view.getByRole("list", { name: "Problems of checkout-api" })).toBeTruthy();
    expect(view.getByRole("list", { name: "Problems of billing" })).toBeTruthy();
  });

  it("filters the rows to a bucket from the summary strip and back", async () => {
    const view = await renderQueue({ data: threeSystems });
    const strip = view.getByRole("group", { name: "Health summary" });
    expect(strip.textContent).toContain("1critical");
    expect(
      within(strip)
        .getByRole("link", { name: /18\s*healthy/ })
        .getAttribute("href"),
    ).toBe("/systems");

    const degraded = within(strip).getByRole("button", {
      name: "Show only degraded systems",
    });
    fireEvent.click(degraded);
    expect(degraded.getAttribute("aria-pressed")).toBe("true");
    expect(view.container.querySelector('[data-system-id="a"]')).toBeNull();
    expect(view.container.querySelector('[data-system-id="b"]')).not.toBeNull();
    expect(view.getByText(/Showing 1 degraded system of 3\./)).toBeTruthy();

    fireEvent.click(degraded);
    expect(view.container.querySelector('[data-system-id="a"]')).not.toBeNull();
  });

  it("renders plugin fillers in the summary strip and the expanded row", async () => {
    const seen: string[] = [];
    const Summary = ({ scope }: TriageSummaryContext) => <span>Extra {scope}</span>;
    const Action = ({ group }: TriageGroupContext) => {
      seen.push(group.systemId);
      return <button type="button">Page on-call for {group.systemName}</button>;
    };
    const Detail = ({ group }: TriageGroupContext) => (
      <p>Runbook of {group.systemName}</p>
    );
    pluginRegistry.register(
      createFrontendPlugin({
        metadata: { pluginId: "extra" },
        extensions: [
          createSlotExtension(TriageSummarySlot, { id: "extra.summary", component: Summary }),
          createSlotExtension(TriageGroupActionsSlot, { id: "extra.action", component: Action }),
          createSlotExtension(TriageGroupDetailSlot, { id: "extra.detail", component: Detail }),
        ],
      }),
    );

    const view = await renderQueue({ data: threeSystems });
    expect(await view.findByText("Extra all")).toBeTruthy();
    // Collapsed rows mount no per-row filler.
    expect(seen).toEqual([]);

    fireEvent.click(view.getByRole("button", { name: "Show details of billing" }));
    expect(
      await view.findByRole("button", { name: "Page on-call for billing" }),
    ).toBeTruthy();
    expect(view.getByText("Runbook of billing")).toBeTruthy();
    expect(view.queryByText("Runbook of checkout-api")).toBeNull();
  });
});
