import { describe, expect, it } from "bun:test";
import { evaluateGate } from "@checkstack/common";
import {
  SIGNALS_EXPLORER_GATE,
  buildSignalsStreamScope,
  tabsToCount,
  toSignalsTabCount,
  mergeStreamOptions,
  needsFilterOptions,
  applySignalsFiltersPatch,
  buildSignalsHref,
  emptySignalsFilters,
  isEmptySignalsFilters,
  MAX_SIGNALS_FILTER_VALUES,
  readSignalsFilters,
  resolveSignalsTab,
  writeSignalsFilters,
} from "./signals-explorer";

describe("readSignalsFilters", () => {
  it("reads repeated and single params, dropping blanks and duplicates", () => {
    const params = new URLSearchParams(
      "system=a&system=b&system=a&stream=&level=error&q=%20timeout%20&trace=t1&unknown=x",
    );
    expect(readSignalsFilters({ params })).toEqual({
      system: ["a", "b"],
      stream: [],
      level: ["error"],
      q: "timeout",
      trace: "t1",
    });
  });

  it("caps multi-value lists", () => {
    const params = new URLSearchParams();
    for (let i = 0; i < MAX_SIGNALS_FILTER_VALUES + 10; i++) {
      params.append("stream", `s${i}`);
    }
    expect(readSignalsFilters({ params }).stream).toHaveLength(
      MAX_SIGNALS_FILTER_VALUES,
    );
  });
});

describe("writeSignalsFilters", () => {
  it("round-trips and keeps non-filter params (global scope)", () => {
    const filters = applySignalsFiltersPatch({
      filters: emptySignalsFilters(),
      patch: { system: ["a"], q: "boom", service: "api" },
    });
    const written = writeSignalsFilters({
      params: new URLSearchParams("env=prod&from=now-1h&q=old&level=warn"),
      filters,
    });
    expect(written.get("env")).toBe("prod");
    expect(written.get("from")).toBe("now-1h");
    expect(written.getAll("level")).toEqual([]);
    expect(readSignalsFilters({ params: written })).toEqual(filters);
  });
});

describe("applySignalsFiltersPatch", () => {
  it("clears keys patched with undefined, blank or []", () => {
    const start = applySignalsFiltersPatch({
      filters: emptySignalsFilters(),
      patch: { q: "x", level: ["error"], trace: "t" },
    });
    const next = applySignalsFiltersPatch({
      filters: start,
      patch: { q: undefined, level: [], trace: "  " },
    });
    expect(isEmptySignalsFilters({ filters: next })).toBe(true);
    // the input is not mutated
    expect(start.q).toBe("x");
  });
});

describe("buildSignalsHref", () => {
  it("builds a kind path with encoded filters", () => {
    expect(
      buildSignalsHref({
        kind: "logs",
        filters: { trace: "abc", system: ["s1"] },
      }),
    ).toBe("/signals/logs?system=s1&trace=abc");
    expect(buildSignalsHref({ kind: "traces" })).toBe("/signals/traces");
  });

  it("keeps the passed scope params", () => {
    expect(
      buildSignalsHref({
        kind: "metrics",
        filters: { metric: "cpu" },
        keep: new URLSearchParams("from=now-6h&metric=old"),
      }),
    ).toBe("/signals/metrics?from=now-6h&metric=cpu");
  });

  it("rejects a kind that is not a slug", () => {
    expect(() => buildSignalsHref({ kind: "../admin" })).toThrow();
  });
});

describe("resolveSignalsTab", () => {
  const tabs = [
    { kind: "traces", order: 20 },
    { kind: "logs", order: 0 },
  ];
  it("returns the requested tab when registered", () => {
    expect(resolveSignalsTab({ tabs, requestedKind: "traces" })?.kind).toBe(
      "traces",
    );
  });
  it("falls back to the first tab by order", () => {
    expect(resolveSignalsTab({ tabs, requestedKind: "nope" })?.kind).toBe(
      "logs",
    );
    expect(resolveSignalsTab({ tabs, requestedKind: undefined })?.kind).toBe(
      "logs",
    );
  });
  it("returns undefined without tabs", () => {
    expect(
      resolveSignalsTab({ tabs: [], requestedKind: "logs" }),
    ).toBeUndefined();
  });
});

describe("needsFilterOptions", () => {
  const empty = emptySignalsFilters();

  it("loads nothing on the queryless default view", () => {
    for (const filterKey of ["system", "stream", "service"] as const) {
      expect(
        needsFilterOptions({ filters: empty, pickerKey: undefined, filterKey }),
      ).toBe(false);
    }
  });

  it("loads the key being picked, and only that key", () => {
    expect(
      needsFilterOptions({ filters: empty, pickerKey: "system", filterKey: "system" }),
    ).toBe(true);
    expect(
      needsFilterOptions({ filters: empty, pickerKey: "system", filterKey: "stream" }),
    ).toBe(false);
  });

  it("loads a key whose value is already in the URL so its chip has a label", () => {
    const filters = { ...empty, system: ["s1"], service: "api" };
    expect(
      needsFilterOptions({ filters, pickerKey: undefined, filterKey: "system" }),
    ).toBe(true);
    expect(
      needsFilterOptions({ filters, pickerKey: undefined, filterKey: "service" }),
    ).toBe(true);
    expect(
      needsFilterOptions({ filters, pickerKey: undefined, filterKey: "stream" }),
    ).toBe(false);
  });
});

describe("mergeStreamOptions", () => {
  it("fills names from covered streams when nothing was listed", () => {
    expect(
      mergeStreamOptions({
        listed: undefined,
        covered: [{ id: "a", name: "api" }],
      }),
    ).toEqual([{ value: "a", label: "api" }]);
  });

  it("lets listed streams win and unions both sets", () => {
    expect(
      mergeStreamOptions({
        listed: [{ id: "a", name: "api (listed)" }, { id: "b", name: "web" }],
        covered: [{ id: "a", name: "api" }],
      }),
    ).toEqual([
      { value: "a", label: "api (listed)" },
      { value: "b", label: "web" },
    ]);
  });
});

describe("buildSignalsStreamScope", () => {
  const filters = (patch: Parameters<typeof applySignalsFiltersPatch>[0]["patch"]) =>
    applySignalsFiltersPatch({ filters: emptySignalsFilters(), patch });

  it("is empty with no chips and no environment (unset picker)", () => {
    expect(
      buildSignalsStreamScope({ filters: filters({}), environmentId: undefined }),
    ).toEqual({});
  });

  it("adds the selected environment to the chips", () => {
    expect(
      buildSignalsStreamScope({
        filters: filters({ stream: ["s1"], system: ["y1"] }),
        environmentId: "env-prod",
      }),
    ).toEqual({ streamIds: ["s1"], systemIds: ["y1"], environmentId: "env-prod" });
  });

  it("scopes a bare environment selection to every stream of it", () => {
    expect(
      buildSignalsStreamScope({ filters: filters({}), environmentId: "env-prod" }),
    ).toEqual({ environmentId: "env-prod" });
  });
});

describe("toSignalsTabCount", () => {
  it("is undefined while the count loads", () => {
    expect(toSignalsTabCount({ result: undefined })).toBeUndefined();
  });

  it("keeps problems when the kind reports them", () => {
    expect(toSignalsTabCount({ result: { total: 5, problems: 2 } })).toEqual({
      total: 5,
      problems: 2,
    });
  });

  it("omits problems for a kind without them, and keeps a zero total", () => {
    expect(toSignalsTabCount({ result: { total: 0 } })).toEqual({ total: 0 });
  });
});

describe("tabsToCount", () => {
  const tabIds = ["logs", "metrics", "traces"];

  it("counts only the active tab until its count is in", () => {
    expect([
      ...tabsToCount({
        tabIds,
        activeId: "metrics",
        activeCounted: false,
        isLowPower: false,
      }),
    ]).toEqual(["metrics"]);
  });

  it("then counts every tab", () => {
    expect(
      tabsToCount({
        tabIds,
        activeId: "metrics",
        activeCounted: true,
        isLowPower: false,
      }).size,
    ).toBe(3);
  });

  it("counts the active tab only on a low-power device", () => {
    expect([
      ...tabsToCount({
        tabIds,
        activeId: "logs",
        activeCounted: true,
        isLowPower: true,
      }),
    ]).toEqual(["logs"]);
  });

  it("counts nothing without an active tab on a low-power device", () => {
    expect(
      tabsToCount({
        tabIds,
        activeId: undefined,
        activeCounted: false,
        isLowPower: true,
      }).size,
    ).toBe(0);
  });
});

describe("SIGNALS_EXPLORER_GATE", () => {
  function sees({
    accessRules,
    isInAnyTeam,
  }: {
    accessRules: string[];
    isInAnyTeam: boolean;
  }): boolean {
    return evaluateGate({
      gate: SIGNALS_EXPLORER_GATE,
      principal: {
        isAuthenticated: true,
        accessRules,
        isInAnyTeam,
        managesAnyTeam: false,
        manageableTypes: new Set(),
      },
    });
  }

  it("hides the entry from a visitor without any stream rule (an anonymous default)", () => {
    expect(sees({ accessRules: [], isInAnyTeam: false })).toBe(false);
    expect(
      sees({
        accessRules: ["catalog.system.read", "telemetry.source.read"],
        isInAnyTeam: false,
      }),
    ).toBe(false);
  });

  it("shows it for any stream plugin's read or manage rule, or every rule", () => {
    for (const rule of ["logstream.stream.read", "tracestream.stream.manage", "*"]) {
      expect(sees({ accessRules: [rule], isInAnyTeam: false })).toBe(true);
    }
  });

  it("shows it to team members, whose per-tab grants the page resolves", () => {
    expect(sees({ accessRules: [], isInAnyTeam: true })).toBe(true);
  });

  it("does not match a look-alike rule", () => {
    expect(
      sees({ accessRules: ["logstream.streams.read"], isInAnyTeam: false }),
    ).toBe(false);
  });
});
