import { describe, expect, it } from "bun:test";
import type { SystemTabState } from "@checkstack/catalog-common";
import {
  buildHubTabBar,
  mergeTabState,
  resolveActiveTab,
  sanitizeHubTabs,
  shouldShowTabEmptyState,
  tabIntentFromSearch,
  type HubTabDescriptor,
} from "./systemHubTabs.logic";

describe("tabIntentFromSearch", () => {
  it("reads ?action= and ignores an empty or missing value", () => {
    expect(
      tabIntentFromSearch({ searchParams: new URLSearchParams("action=add") }),
    ).toBe("add");
    expect(
      tabIntentFromSearch({ searchParams: new URLSearchParams("action=") }),
    ).toBeUndefined();
    expect(
      tabIntentFromSearch({ searchParams: new URLSearchParams("kind=x") }),
    ).toBeUndefined();
  });
});

const checks: HubTabDescriptor = {
  id: "checks",
  label: "Health checks",
  order: 10,
  kind: "owned",
  configurable: true,
};
const incidents: HubTabDescriptor = {
  id: "incidents",
  label: "Incidents",
  order: 30,
  kind: "owned",
};
const signals: HubTabDescriptor = {
  id: "signals",
  label: "Signals",
  order: 50,
  kind: "container",
};

describe("sanitizeHubTabs", () => {
  it("drops invalid ids, built-in ids and duplicates (first wins)", () => {
    const kept = sanitizeHubTabs([
      checks,
      { ...checks, label: "Duplicate" },
      { ...incidents, id: "Bad Id" },
      { ...incidents, id: "settings" },
      { ...incidents, id: "overview" },
      incidents,
    ]);
    expect(kept.map((tab) => [tab.id, tab.label])).toEqual([
      ["checks", "Health checks"],
      ["incidents", "Incidents"],
    ]);
  });
});

describe("mergeTabState", () => {
  it("sums own and section counts and only shows the problem numerator when > 0", () => {
    const merged = mergeTabState({
      tab: incidents,
      ownState: { visible: true, count: 2, problemCount: 1, loading: false },
      sections: [
        {
          tabId: "incidents",
          state: { visible: true, count: 3, problemCount: 0, loading: false },
        },
        {
          tabId: "other",
          state: { visible: true, count: 99, loading: false },
        },
      ],
      canManageSystem: false,
    });
    expect(merged).toEqual({
      visible: true,
      pending: false,
      count: { total: 5, problems: 1 },
    });
  });

  it("omits the problem box when no report has problems", () => {
    const merged = mergeTabState({
      tab: incidents,
      ownState: { visible: true, count: 4, problemCount: 0, loading: false },
      sections: [],
      canManageSystem: false,
    });
    expect(merged.count).toEqual({ total: 4, problems: undefined });
  });

  it("hides an empty tab from a viewer but shows a configurable one to a manager", () => {
    const empty = { visible: false, count: 0, loading: false };
    expect(
      mergeTabState({ tab: checks, ownState: empty, sections: [], canManageSystem: false })
        .visible,
    ).toBe(false);
    expect(
      mergeTabState({ tab: checks, ownState: empty, sections: [], canManageSystem: true })
        .visible,
    ).toBe(true);
    expect(
      mergeTabState({ tab: incidents, ownState: empty, sections: [], canManageSystem: true })
        .visible,
    ).toBe(false);
  });

  it("derives a container tab from its sections only", () => {
    const hidden = mergeTabState({
      tab: signals,
      ownState: undefined,
      sections: [
        { tabId: "signals", state: { visible: false, loading: false } },
      ],
      canManageSystem: false,
    });
    expect(hidden).toEqual({ visible: false, pending: false, count: undefined });
    const shown = mergeTabState({
      tab: signals,
      ownState: undefined,
      sections: [
        { tabId: "signals", state: { visible: false, loading: false } },
        { tabId: "signals", state: { visible: true, count: 2, loading: false } },
      ],
      canManageSystem: false,
    });
    expect(shown.visible).toBe(true);
    expect(shown.count).toEqual({ total: 2, problems: undefined });
  });

  it("is pending while a report is missing or loading", () => {
    expect(
      mergeTabState({ tab: incidents, ownState: undefined, sections: [], canManageSystem: false })
        .pending,
    ).toBe(true);
    expect(
      mergeTabState({
        tab: incidents,
        ownState: { visible: true, loading: true },
        sections: [],
        canManageSystem: false,
      }).pending,
    ).toBe(true);
  });
});

describe("buildHubTabBar", () => {
  it("orders Overview first, tabs by order, Settings pinned to the end", () => {
    const { items, settled } = buildHubTabBar({
      tabs: [incidents, checks],
      ownStates: {
        checks: { visible: true, count: 4, problemCount: 1, loading: false },
        incidents: { visible: true, count: 1, loading: false },
      },
      sections: [],
      canManageSystem: false,
    });
    expect(settled).toBe(true);
    expect(items).toEqual([
      { id: "overview", label: "Overview" },
      { id: "checks", label: "Health checks", count: { total: 4, problems: 1 } },
      { id: "incidents", label: "Incidents", count: { total: 1, problems: undefined } },
      { id: "settings", label: "Settings", align: "end" },
    ]);
  });

  it("is not settled while a tab is pending, and leaves it out meanwhile", () => {
    const { items, settled } = buildHubTabBar({
      tabs: [checks],
      ownStates: {},
      sections: [],
      canManageSystem: true,
    });
    expect(settled).toBe(false);
    expect(items.map((item) => item.id)).toEqual(["overview", "settings"]);
  });
});

describe("resolveActiveTab", () => {
  const visibleIds = ["overview", "checks", "settings"];
  it("shows Overview for no tab segment", () => {
    expect(resolveActiveTab({ requested: undefined, visibleIds, settled: false })).toEqual({
      kind: "show",
      tabId: "overview",
    });
  });
  it("shows a visible tab", () => {
    expect(resolveActiveTab({ requested: "checks", visibleIds, settled: false })).toEqual({
      kind: "show",
      tabId: "checks",
    });
  });
  it("waits for an unknown tab until the tabs settled, then redirects to Overview", () => {
    expect(resolveActiveTab({ requested: "slos", visibleIds, settled: false })).toEqual({
      kind: "pending",
    });
    expect(resolveActiveTab({ requested: "slos", visibleIds, settled: true })).toEqual({
      kind: "redirect",
      tabId: "overview",
    });
  });
});

describe("shouldShowTabEmptyState", () => {
  const empty = { visible: false, loading: false };
  const base = {
    tab: checks,
    hasEmptyState: true,
    ownState: empty,
    sections: [],
    canManageSystem: true,
  };

  it("shows for a manager when everything settled empty", () => {
    expect(shouldShowTabEmptyState(base)).toBe(true);
  });

  it("never shows without a declared empty state or without manage rights", () => {
    expect(shouldShowTabEmptyState({ ...base, hasEmptyState: false })).toBe(false);
    expect(shouldShowTabEmptyState({ ...base, canManageSystem: false })).toBe(false);
  });

  it("keeps the body while loading or while a report is missing", () => {
    expect(
      shouldShowTabEmptyState({
        ...base,
        ownState: { visible: false, loading: true },
      }),
    ).toBe(false);
    expect(shouldShowTabEmptyState({ ...base, ownState: undefined })).toBe(false);
    expect(
      shouldShowTabEmptyState({
        ...base,
        sections: [{ tabId: "checks", state: undefined }],
      }),
    ).toBe(false);
  });

  it("keeps the body when the tab or a section of it has content", () => {
    expect(
      shouldShowTabEmptyState({
        ...base,
        ownState: { visible: true, count: 2, loading: false },
      }),
    ).toBe(false);
    expect(
      shouldShowTabEmptyState({
        ...base,
        sections: [{ tabId: "checks", state: { visible: true, loading: false } }],
      }),
    ).toBe(false);
  });

  it("shows the empty state of a container tab once every section is empty", () => {
    const sectionOf = (state: SystemTabState | undefined) => [
      { tabId: "signals", state },
    ];
    expect(
      shouldShowTabEmptyState({
        ...base,
        tab: signals,
        ownState: undefined,
        sections: sectionOf({ visible: false, loading: false }),
      }),
    ).toBe(true);
    expect(
      shouldShowTabEmptyState({
        ...base,
        tab: signals,
        ownState: undefined,
        sections: sectionOf({ visible: true, loading: false }),
      }),
    ).toBe(false);
    expect(
      shouldShowTabEmptyState({
        ...base,
        tab: signals,
        ownState: undefined,
        sections: sectionOf(undefined),
      }),
    ).toBe(false);
  });

  it("ignores sections of other tabs", () => {
    expect(
      shouldShowTabEmptyState({
        ...base,
        sections: [{ tabId: "incidents", state: { visible: true, loading: false } }],
      }),
    ).toBe(true);
  });
});
