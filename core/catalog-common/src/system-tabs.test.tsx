import "@checkstack/test-utils-frontend/setup";
import { describe, expect, it } from "bun:test";
import { renderHook } from "@testing-library/react";
import { extensionScope, staticRead, type GatedRead } from "@checkstack/frontend-api";
import { defineResource, type ProcedureWithMeta } from "@checkstack/common";
import {
  defineSystemTab,
  defineSystemTabSection,
  resolveSystemTabState,
  systemTabStateOfRead,
  type SystemTabStateArgs,
  type SystemTabStateInput,
  isSystemTabVisible,
  isValidSystemTabId,
  orderSystemTabs,
  SystemTabIds,
} from "./system-tabs";
import { SystemSituationSchema } from "./system-situation";

describe("system hub tab contract", () => {
  it("every well-known tab id is unique and URL-safe", () => {
    const ids = Object.values(SystemTabIds);
    expect(new Set(ids).size).toBe(ids.length);
    for (const id of ids) expect(isValidSystemTabId(id)).toBe(true);
  });

  it("rejects ids that would not be a clean URL segment", () => {
    for (const bad of ["", "a", "Checks", "1checks", "checks/x", "a".repeat(33)]) {
      expect(isValidSystemTabId(bad)).toBe(false);
    }
  });

  it("orders by order, pins end tabs last, breaks ties by id", () => {
    const ordered = orderSystemTabs([
      { id: "settings", order: 0, pinned: "end" as const },
      { id: "slos", order: 30 },
      { id: "checks", order: 20 },
      { id: "anomalies", order: 20 },
      { id: "overview", order: 10 },
    ]);
    expect(ordered.map((t) => t.id)).toEqual([
      "overview",
      "anomalies",
      "checks",
      "slos",
      "settings",
    ]);
  });

  it("visibility: content, or manager + configurable; overview and settings always", () => {
    const base = { hasContent: false, configurable: true, canManageSystem: false };
    expect(isSystemTabVisible({ id: "checks", ...base })).toBe(false);
    expect(
      isSystemTabVisible({ id: "checks", ...base, canManageSystem: true }),
    ).toBe(true);
    expect(
      isSystemTabVisible({
        id: "anomalies",
        ...base,
        configurable: false,
        canManageSystem: true,
      }),
    ).toBe(false);
    expect(isSystemTabVisible({ id: "checks", ...base, hasContent: true })).toBe(
      true,
    );
    expect(isSystemTabVisible({ id: "overview", ...base })).toBe(true);
    expect(isSystemTabVisible({ id: "settings", ...base })).toBe(true);
  });
});

describe("SystemSituationSchema", () => {
  it("uses the shared status vocabulary (nodata, not no_data)", () => {
    const base = {
      systemId: "s",
      evaluatedAt: new Date(),
      since: null,
      sinceEnvironmentId: null,
      environments: [],
      failing: [],
      response: { incidents: [], maintenances: [] },
      reach: { downstream: [], hiddenDownstreamCount: 0, statusPageComponents: [], failedSources: [] },
      coverage: { checkedSources: [], inaccessibleSources: [], failedSources: [], sourceLabels: {} },
    };
    expect(SystemSituationSchema.safeParse({ ...base, status: "nodata" }).success).toBe(true);
    expect(SystemSituationSchema.safeParse({ ...base, status: "no_data" }).success).toBe(false);
  });
});

describe("defineSystemTab / defineSystemTabSection", () => {
  const widgetAccess = defineResource({
    plugin: { pluginId: "widgets" },
    id: "widget",
    label: "Widget",
    labelPlural: "Widgets",
    levels: { read: { description: "read" }, manage: { description: "manage" } },
  }).rules;
  const listWidgets = {
    "~orpc": { meta: { access: [widgetAccess.read] } },
  } as ProcedureWithMeta;
  const scope = extensionScope({ plugin: { pluginId: "widgets" } });
  const load = () => Promise.resolve({ default: () => null });

  type Widgets = ReadonlyArray<{ bad: boolean }>;
  function useWidgets({ systemId }: SystemTabStateInput): GatedRead<Widgets> {
    if (systemId === "loading") return staticRead<Widgets>({ state: "loading" });
    return staticRead<Widgets>({
      state: "ready",
      data: systemId === "s1" ? [{ bad: true }, { bad: false }] : [],
    });
  }
  const hookSource = {
    access: listWidgets,
    useData: useWidgets,
    state: ({
      data,
    }: SystemTabStateArgs<Widgets>) => ({
      count: data?.length ?? 0,
      problemCount: data?.filter((w) => w.bad).length ?? 0,
    }),
  };

  function tab() {
    return defineSystemTab({
      scope,
      extensionId: "system-tab.widgets",
      id: "widgets",
      label: "Widgets",
      order: 5,
      emptyState: { title: "No widgets yet", things: "widgets", description: "Widgets show here." },
      source: hookSource,
      load,
    });
  }

  it("derives gate from the source procedure, not a hand-typed rule", () => {
    const ext = tab();
    expect(ext.metadata?.gate).toEqual({ procedure: listWidgets });
    expect(ext.metadata?.label).toBe("Widgets");
  });

  it("section keeps tabId/order/title and derives gate", () => {
    const ext = defineSystemTabSection({
      scope,
      extensionId: "system-tab-section.widgets",
      tabId: "signals",
      order: 3,
      title: "Widgets",
      source: hookSource,
      load,
    });
    expect(ext.metadata?.tabId).toBe("signals");
    expect(ext.metadata?.title).toBe("Widgets");
    expect(ext.metadata?.gate).toEqual({ procedure: listWidgets });
  });

  it("generated state hook maps data, defaults visible to count > 0, and forwards loading", () => {
    const metadata = tab().metadata;
    if (!metadata || metadata.kind === "container") {
      throw new Error("expected an owned tab");
    }
    const { useTabState } = metadata;
    const input = { environmentId: null, canManageSystem: false };
    const filled = renderHook(() => useTabState({ ...input, systemId: "s1" }));
    expect(filled.result.current).toEqual({
      visible: true,
      count: 2,
      problemCount: 1,
      loading: false,
    });
    const empty = renderHook(() => useTabState({ ...input, systemId: "s2" }));
    expect(empty.result.current.visible).toBe(false);
    const pending = renderHook(() =>
      useTabState({ ...input, systemId: "loading" }),
    );
    expect(pending.result.current.loading).toBe(true);
  });

  describe("systemTabStateOfRead", () => {
    const mapper = ({ data }: SystemTabStateArgs<unknown>) => ({
      count: Array.isArray(data) ? data.length : 0,
    });

    it("a denied read hides the tab without a count", () => {
      expect(
        systemTabStateOfRead({ read: staticRead({ state: "denied" }), mapper }),
      ).toEqual({ visible: false, loading: false, denied: true });
    });

    it("an idle read hides the tab", () => {
      expect(
        systemTabStateOfRead({ read: staticRead({ state: "idle" }), mapper }),
      ).toEqual({ visible: false, loading: false });
    });

    it("a failed read keeps the tab visible without a count", () => {
      const state = systemTabStateOfRead({
        read: staticRead({ state: "error", error: new Error("boom") }),
        mapper,
      });
      expect(state).toEqual({ visible: true, loading: false });
      expect(state.count).toBeUndefined();
    });

    it("a loading read reports loading through the mapper", () => {
      const state = systemTabStateOfRead({
        read: staticRead({ state: "loading" }),
        mapper,
      });
      expect(state.loading).toBe(true);
      expect(state.visible).toBe(false);
    });

    it("a ready read maps its data", () => {
      expect(
        systemTabStateOfRead({
          read: staticRead({ state: "ready", data: [1, 2, 3] }),
          mapper,
        }),
      ).toEqual({ visible: true, count: 3, problemCount: undefined, loading: false });
      expect(
        systemTabStateOfRead({
          read: staticRead({ state: "ready", data: [] }),
          mapper,
        }).visible,
      ).toBe(false);
    });
  });

  it("resolveSystemTabState honors explicit visible and loading", () => {
    expect(
      resolveSystemTabState({
        report: { count: 0, visible: true, loading: false },
        loading: true,
      }),
    ).toEqual({
      visible: true,
      count: 0,
      problemCount: undefined,
      loading: false,
    });
  });
});
