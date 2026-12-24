import { testPluginMetadata } from "@checkstack/common";
import "@checkstack/test-utils-frontend/setup";
import { afterEach, beforeEach, describe, expect, it } from "bun:test";
import { useState } from "react";
import { act, fireEvent, within } from "@testing-library/react";
import { renderPlugin } from "@checkstack/test-utils-frontend";
import {
  HomeVerdictWarningSlot,
  createFrontendPlugin,
  createSlotExtension,
  useReportEnvironmentDirectory,
} from "@checkstack/frontend-api";
import { hostPluginRegistry } from "@checkstack/frontend-api/host";
import {
  TriageGroupActionsSlot,
  TriageGroupDetailSlot,
  TriageOwnerAssignSlot,
  TriageSummarySlot,
  type GetIssuesOutput,
  type TriageOwnerAssignContext,
  type TriageTone,
  type TriageGroupContext,
  type TriageSummaryContext,
} from "@checkstack/triage-common";
import {
  FIXTURE_NOW,
  makeGroup,
  makeIssue,
  makeIssuesOutput,
} from "../testing/fixtures";
import { useExpandedRows } from "../hooks/useExpandedRows";
import { HomeVerdictBar } from "./HomeVerdictBar";
import { buildAttentionRows } from "../logic/attention-rows.logic";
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
      downstream: [{ systemId: "x", status: "down", since: null }],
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
  healthy: { count: 18, noData: 0 },
});

const ENVIRONMENTS = [{ id: "e1", name: "prod" }];

/** The verdict bar and the queue as the Home page wires them (shared tone filter). */
const Harness = ({
  data,
  onShowAll,
}: {
  data: GetIssuesOutput;
  onShowAll: () => void;
}) => {
  const [tone, setTone] = useState<TriageTone | null>(null);
  useReportEnvironmentDirectory({ environments: ENVIRONMENTS });
  const rows = buildAttentionRows({ data });
  // Owned by the page in the app (see `useExpandedRows`).
  const expansion = useExpandedRows({
    rowCount: rows.open.length + rows.handled.length,
  });
  return (
    <>
      <HomeVerdictBar
        state="ready"
        data={data}
        rows={rows}
        activeTone={tone}
        onToneChange={setTone}
        systemsHref="/systems"
        slotContext={summaryContext}
        onRetry={() => {}}
        onShowAll={onShowAll}
      />
      <TriageQueue
        data={data}
        rows={rows}
        toneFilter={tone}
        onClearFilter={() => setTone(null)}
        grantedRules={[]}
        now={FIXTURE_NOW}
        expansion={expansion}
      />
    </>
  );
};

const renderQueue = ({
  data,
  onShowAll = () => {},
}: {
  data: GetIssuesOutput;
  onShowAll?: () => void;
}) => renderPlugin({ ui: <Harness data={data} onShowAll={onShowAll} /> });

const rowOf = (view: Awaited<ReturnType<typeof renderQueue>>, id: string) => {
  const row = view.container.querySelector(`[data-system-id="${id}"]`);
  if (!(row instanceof HTMLElement)) throw new Error(`no row ${id}`);
  return row;
};

const rowIds = (view: Awaited<ReturnType<typeof renderQueue>>) =>
  [...view.container.querySelectorAll("tr[data-system-id]")].map((row) =>
    row.getAttribute("data-system-id"),
  );

const press = (key: string, init: KeyboardEventInit = {}) =>
  act(() => {
    document.dispatchEvent(new KeyboardEvent("keydown", { key, bubbles: true, ...init }));
  });

beforeEach(() => hostPluginRegistry.reset());
afterEach(() => hostPluginRegistry.reset());

describe("TriageQueue", () => {
  it("renders one row per system with state, chips, since, owner and a primary button", async () => {
    const view = await renderQueue({ data: threeSystems });
    expect(view.getAllByRole("columnheader").map((h) => h.textContent)).toEqual([
      "Status",
      "Name",
      "Problems",
      "Owning team",
      "Since",
      "Actions",
      "Details",
    ]);
    const checkout = within(rowOf(view, "a"));
    expect(checkout.getByText("Down")).toBeTruthy();
    expect(checkout.getByRole("link", { name: "checkout-api" })).toBeTruthy();
    expect(checkout.getByText("HTTP check")).toBeTruthy();
    expect(checkout.getByText("+1 downstream")).toBeTruthy();
    expect(checkout.getByText("34 min")).toBeTruthy();
    expect(checkout.getByText("Payments")).toBeTruthy();
    expect(
      checkout.getByRole("link", { name: "View system: checkout-api" }).getAttribute("href"),
    ).toBe("/systems/s1");
  });

  it("folds what somebody is handling into a closed group at the end, at full contrast", async () => {
    const view = await renderQueue({ data: threeSystems });
    expect(rowIds(view)).toEqual(["a", "c"]);
    const group = view.getByRole("button", { name: "Being handled (1)" });
    expect(group.getAttribute("aria-expanded")).toBe("false");
    fireEvent.click(group);
    expect(rowIds(view)).toEqual(["a", "c", "b"]);
    expect(within(rowOf(view, "b")).getByText("Nico is handling it")).toBeTruthy();
    // AI-10: a faded row reads as switched off, but its buttons work.
    for (const row of view.container.querySelectorAll("[data-row-id]")) {
      const dimmed = [row, ...row.querySelectorAll("*")].filter((element) =>
        /(^|\s)opacity-/.test(element.getAttribute("class") ?? ""),
      );
      expect(dimmed).toEqual([]);
    }
  });

  it("leads with the open problem and names the issue's environment", async () => {
    const data = makeIssuesOutput({
      groups: [
        makeGroup({
          systemId: "a",
          issues: [
            makeIssue({
              id: "a1",
              systemId: "a",
              title: "Latency above normal",
              environmentId: "e1",
              problemHref: "/problems/p1",
            }),
          ],
        }),
      ],
    });
    const view = await renderQueue({ data });
    const row = within(rowOf(view, "a"));
    expect(row.getByText("Latency above normal (prod)")).toBeTruthy();
    const open = row.getByRole("link", { name: "View problem: checkout-api" });
    expect(open.getAttribute("href")).toBe("/problems/p1");
  });

  it("leaves out a start nobody knows, instead of the word 'unknown'", async () => {
    const data = makeIssuesOutput({
      groups: [makeGroup({ systemId: "a", since: null, issues: [makeIssue({ since: null })] })],
    });
    const view = await renderQueue({ data });
    expect(rowOf(view, "a").textContent).not.toContain("unknown");
  });

  it("says Payments (editor), No owning team, and offers Assign only through the catalog's slot", async () => {
    const Assign = ({ systemId, visibleSystemIds }: TriageOwnerAssignContext) => (
      <a href={`/systems/${systemId}/settings`}>
        Assign ({visibleSystemIds.length} visible)
      </a>
    );
    hostPluginRegistry.register(
      createFrontendPlugin({
        metadata: testPluginMetadata({ pluginId: "assign" }),
        extensions: [
          createSlotExtension(TriageOwnerAssignSlot, { id: "assign.link", component: Assign }),
        ],
      }),
    );
    const data = makeIssuesOutput({
      groups: [
        makeGroup({ systemId: "a", ownerTeam: { id: "t", name: "Payments" }, ownerSource: "editor" }),
        makeGroup({ systemId: "b", ownerTeam: null, ownerSource: null }),
        makeGroup({ systemId: "c", ownerTeam: { id: "t", name: "Checkout" }, ownerSource: "owner" }),
      ],
    });
    const view = await renderQueue({ data });
    expect(within(rowOf(view, "a")).getByText("Payments (editor)")).toBeTruthy();
    expect(within(rowOf(view, "c")).getByText("Checkout")).toBeTruthy();
    const none = within(rowOf(view, "b"));
    expect(none.getByText("No owning team")).toBeTruthy();
    expect(none.getByRole("link", { name: /Assign \(3 visible\)/ })).toBeTruthy();
    // An owned row never offers Assign.
    expect(within(rowOf(view, "a")).queryByRole("link", { name: /Assign/ })).toBeNull();
  });

  it("says only 'No owning team' when nobody fills the Assign slot (caller cannot manage)", async () => {
    const data = makeIssuesOutput({ groups: [makeGroup({ systemId: "b", ownerTeam: null })] });
    const view = await renderQueue({ data });
    const row = within(rowOf(view, "b"));
    expect(row.getByText("No owning team")).toBeTruthy();
    expect(row.queryByText(/Assign/)).toBeNull();
  });

  it("starts collapsed with three systems and expands a row on click", async () => {
    const view = await renderQueue({ data: threeSystems });
    expect(view.queryByRole("list", { name: "Problems of checkout-api" })).toBeNull();

    // Clicking the row (not one of its links) expands it inline.
    fireEvent.click(within(rowOf(view, "a")).getByText("HTTP check"));
    const issues = view.getByRole("list", { name: "Problems of checkout-api" });
    expect(within(issues).getAllByRole("listitem")).toHaveLength(2);
    expect(view.getByRole("button", { name: /Acknowledge/ })).toBeTruthy();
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
  });

  it("starts expanded when only one or two systems need attention", async () => {
    const view = await renderQueue({
      data: { ...threeSystems, groups: threeSystems.groups.slice(0, 2) },
    });
    fireEvent.click(view.getByRole("button", { name: "Being handled (1)" }));
    expect(view.getByRole("list", { name: "Problems of checkout-api" })).toBeTruthy();
    expect(view.getByRole("list", { name: "Problems of billing" })).toBeTruthy();
  });

  it("filters the rows to a bucket from the verdict counts and back", async () => {
    const view = await renderQueue({ data: threeSystems });
    const bar = view.getByRole("group", { name: "Health verdict" });
    // b is handled: the sentence says what nobody has yet, the counts cover all.
    expect(bar.textContent).toContain("1 system down, 1 to watch");
    expect(bar.textContent).toContain("Down1");
    expect(bar.textContent).toContain("Degraded1");
    expect(bar.textContent).toContain("Watch1");
    expect(
      within(bar).getByRole("link", { name: /18\s*Up/ }).getAttribute("href"),
    ).toBe("/systems");

    const degraded = within(bar).getByRole("button", {
      name: "Show only degraded",
    });
    fireEvent.click(degraded);
    expect(degraded.getAttribute("aria-pressed")).toBe("true");
    expect(view.container.querySelector('[data-system-id="a"]')).toBeNull();
    expect(view.getByRole("button", { name: "Being handled (1)" })).toBeTruthy();
    expect(view.getByText("Showing 1 of 3: only degraded")).toBeTruthy();

    fireEvent.click(degraded);
    expect(view.container.querySelector('[data-system-id="a"]')).not.toBeNull();
  });

  it("renders plugin fillers in the verdict bar and the expanded row", async () => {
    const seen: string[] = [];
    const Summary = ({ scope }: TriageSummaryContext) => <span>Extra {scope}</span>;
    const Lag = () => <span>queue lag 4m</span>;
    const Action = ({ group }: TriageGroupContext) => {
      seen.push(group.systemId);
      return <button type="button">Alert the people on call for {group.systemName}</button>;
    };
    const Detail = ({ group }: TriageGroupContext) => (
      <p>Runbook of {group.systemName}</p>
    );
    hostPluginRegistry.register(
      createFrontendPlugin({
        metadata: testPluginMetadata({ pluginId: "extra" }),
        extensions: [
          createSlotExtension(TriageSummarySlot, { id: "extra.summary", component: Summary }),
          createSlotExtension(HomeVerdictWarningSlot, { id: "extra.lag", component: Lag }),
          createSlotExtension(TriageGroupActionsSlot, { id: "extra.action", component: Action }),
          createSlotExtension(TriageGroupDetailSlot, { id: "extra.detail", component: Detail }),
        ],
      }),
    );

    const view = await renderQueue({ data: threeSystems });
    expect(await view.findByText("Extra all")).toBeTruthy();
    expect(view.getByText("queue lag 4m")).toBeTruthy();
    // Collapsed rows mount no per-row filler.
    expect(seen).toEqual([]);

    fireEvent.click(view.getByRole("button", { name: "Being handled (1)" }));
    fireEvent.click(view.getByRole("button", { name: "Show details of billing" }));
    expect(
      await view.findByRole("button", { name: "Alert the people on call for billing" }),
    ).toBeTruthy();
    expect(view.getByText("Runbook of billing")).toBeTruthy();
    expect(view.queryByText("Runbook of checkout-api")).toBeNull();
  });

  it("shows the early-signals and outside-scope lines, and Show switches the scope", async () => {
    let shown = 0;
    const data = makeIssuesOutput({
      groups: [threeSystems.groups[0]],
      earlySignals: { systemCount: 3, href: "/anomalies" },
      outsideScope: { down: 2, degraded: 0 },
      scopeInfo: { id: "catalog.teams", label: "My teams", summary: "Showing your teams" },
    });
    const view = await renderQueue({ data, onShowAll: () => (shown += 1) });
    expect(view.getByText(/3 systems have possible anomalies/)).toBeTruthy();
    expect(view.getByRole("link", { name: "Review" }).getAttribute("href")).toBe("/anomalies");
    expect(view.getByText("2 more outside My teams")).toBeTruthy();
    fireEvent.click(view.getByRole("button", { name: "Show 2 more outside My teams" }));
    expect(shown).toBe(1);
  });

  it("says what lies outside the scope without an empty list under it", async () => {
    const data = makeIssuesOutput({
      groups: [],
      outsideScope: { down: 1, degraded: 0 },
      scopeInfo: { id: "catalog.teams", label: "My teams", summary: "Showing your teams" },
    });
    const view = await renderQueue({ data });
    expect(view.getByText("1 problem outside My teams")).toBeTruthy();
    expect(view.queryByRole("heading", { name: "Needs attention" })).toBeNull();
    expect(view.container.querySelector("tr[data-system-id]")).toBeNull();
  });
});

describe("TriageQueue keyboard", () => {
  it("moves a roving focus with j and k and exposes exactly one tab stop", async () => {
    const view = await renderQueue({ data: threeSystems });
    const tabStops = () =>
      [...view.container.querySelectorAll("tr[data-system-id]")].filter(
        (row) => row.getAttribute("tabindex") === "0",
      ).length;
    expect(tabStops()).toBe(1);
    press("j");
    expect(document.activeElement).toBe(rowOf(view, "a"));
    press("j");
    expect(document.activeElement).toBe(rowOf(view, "c"));
    press("k");
    expect(document.activeElement).toBe(rowOf(view, "a"));
    expect(rowOf(view, "a").getAttribute("tabindex")).toBe("0");
    expect(rowOf(view, "c").getAttribute("tabindex")).toBe("-1");
    expect(tabStops()).toBe(1);
  });

  it("expands the active row with x", async () => {
    const view = await renderQueue({ data: threeSystems });
    press("j");
    press("x");
    expect(view.getByRole("list", { name: "Problems of checkout-api" })).toBeTruthy();
    press("x");
    expect(view.queryByRole("list", { name: "Problems of checkout-api" })).toBeNull();
  });

  it("opens the help dialog with ?, which then owns the keyboard", async () => {
    const view = await renderQueue({ data: threeSystems });
    press("?");
    expect(await view.findByRole("dialog", { name: "Keyboard shortcuts" })).toBeTruthy();
    // With a dialog open j does nothing.
    press("j");
    expect(document.activeElement).not.toBe(rowOf(view, "a"));
  });

  it("is inactive while typing in an input and with a modifier held", async () => {
    const view = await renderQueue({ data: threeSystems });
    const input = document.createElement("input");
    document.body.append(input);
    input.focus();
    act(() => {
      input.dispatchEvent(new KeyboardEvent("keydown", { key: "j", bubbles: true }));
    });
    expect(document.activeElement).toBe(input);
    input.remove();
    press("j", { metaKey: true });
    press("k", { ctrlKey: true });
    expect(document.activeElement).not.toBe(rowOf(view, "a"));
    expect(document.activeElement).not.toBe(rowOf(view, "c"));
  });
});
