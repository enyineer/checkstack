import { describe, expect, test } from "bun:test";
import {
  EMPTY_TABLE_FILTERS,
  parseTableFilters,
  serializeTableFilters,
  type DataTableFilterState,
} from "@checkstack/ui";
import {
  RUN_FACET_ID,
  runFacetIds,
  runSourceControl,
  runSourceFilterInput,
  runStatusControl,
  runStatusFilterInput,
  runServerFilterInput,
  runRuleControl,
  runVerdictControl,
  selectedRunStatus,
  isSameRange,
  runSubjectControl,
  runSubjectFilterInput,
} from "./runFilters.logic";

const withFacets = (facets: Record<string, string>): DataTableFilterState => ({
  ...EMPTY_TABLE_FILTERS,
  facets,
});

const satellites = [
  { id: "sat-eu", name: "EU West" },
  { id: "sat-us", name: "US East" },
];

describe("runStatusControl", () => {
  test("offers the three stored statuses as pills, degraded in amber", () => {
    expect(runStatusControl.kind).toBe("pills");
    expect(runStatusControl.options.map((option) => [option.value, option.status])).toEqual([
      ["healthy", "up"],
      ["degraded", "degraded"],
      ["unhealthy", "down"],
    ]);
  });

  test("the verdict control splits unhealthy into failed and transport failure", () => {
    expect(runVerdictControl.options.map((option) => option.value)).toEqual([
      "healthy",
      "degraded",
      "failed",
      "transport",
    ]);
  });

  test("the filters are named after what they hold", () => {
    expect(runVerdictControl.label).toBe("Result");
    expect(runStatusControl.label).toBe("Result");
    expect(runSourceControl({ satellites }).label).toBe("Location");
    expect(runSourceControl({ satellites }).kind).toBeUndefined();
  });

  test("carries no row accessor (the server applies it)", () => {
    expect(runStatusControl).not.toHaveProperty("value");
  });
});

describe("check and system filters", () => {
  test("are searchable and sorted by name", () => {
    const control = runSubjectControl({
      id: RUN_FACET_ID.check,
      label: "Health check",
      subjects: [
        { id: "2", name: "Search" },
        { id: "1", name: "Checkout" },
      ],
    });
    expect(control.kind).toBe("search");
    expect(control.options.map((option) => option.label)).toEqual(["Checkout", "Search"]);
  });

  test("become the server's query inputs", () => {
    expect(runSubjectFilterInput({ filters: withFacets({ check: "c1", system: "s1" }) })).toEqual({
      configurationId: "c1",
      systemId: "s1",
    });
    expect(runSubjectFilterInput({ filters: withFacets({}) })).toEqual({});
  });
});

describe("isSameRange", () => {
  const at = (minute: number) => new Date(Date.UTC(2026, 0, 1, 0, minute));
  const range = { startDate: at(0), endDate: at(60) };

  // "Clear filters" stayed on the page after it was pressed: the default range
  // was computed anew, a few milliseconds later.
  test("the default range picked again is still the default", () => {
    const later = {
      startDate: new Date(range.startDate.getTime() + 900),
      endDate: new Date(range.endDate.getTime() + 900),
    };
    expect(isSameRange({ a: range, b: later })).toBe(true);
  });

  test("another start or another end is a different range", () => {
    expect(isSameRange({ a: range, b: { ...range, startDate: at(10) } })).toBe(false);
    expect(isSameRange({ a: range, b: { ...range, endDate: at(50) } })).toBe(false);
  });
});

describe("runStatusFilterInput", () => {
  test("each verdict maps to its stored status", () => {
    expect(runStatusFilterInput({ filters: withFacets({ status: "degraded" }) })).toEqual(["degraded"]);
    expect(runStatusFilterInput({ filters: withFacets({ status: "failed" }) })).toEqual(["unhealthy"]);
    expect(runStatusFilterInput({ filters: withFacets({ status: "transport" }) })).toEqual(["unhealthy"]);
  });

  test("a legacy failing link collapses degraded AND unhealthy", () => {
    // The whole point of the bucket: an operator hunting a problem wants
    // "anything not green", not the degraded/unhealthy distinction.
    expect(runStatusFilterInput({ filters: withFacets({ status: "failing" }) }))
      .toEqual(["degraded", "unhealthy"]);
  });

  test("healthy asks for healthy runs only", () => {
    expect(
      runStatusFilterInput({ filters: withFacets({ status: "healthy" }) }),
    ).toEqual(["healthy"]);
  });

  test("no selection leaves the query unconstrained, not empty", () => {
    // An empty array would be sent as "match none" and show nothing.
    expect(runStatusFilterInput({ filters: EMPTY_TABLE_FILTERS })).toBeUndefined();
  });

  test("an unknown value from a stale link reads as unconstrained", () => {
    expect(
      runStatusFilterInput({ filters: withFacets({ status: "flapping" }) }),
    ).toBeUndefined();
    expect(
      selectedRunStatus({ filters: withFacets({ status: "flapping" }) }),
    ).toBeUndefined();
  });
});

describe("runServerFilterInput", () => {
  test("splits unhealthy by verdict and carries the rule to the server query", () => {
    expect(runServerFilterInput({ filters: withFacets({ status: "transport" }) })).toEqual({
      verdictFilter: "transport",
    });
    expect(runServerFilterInput({ filters: withFacets({ status: "failed", rule: "k1" }) })).toEqual({
      verdictFilter: "failed",
      failingRuleKey: "k1",
    });
    expect(runServerFilterInput({ filters: withFacets({ status: "unhealthy" }) })).toEqual({});
    expect(runServerFilterInput({ filters: EMPTY_TABLE_FILTERS })).toEqual({});
  });
});

describe("runRuleControl", () => {
  test("offers the page's failing rules with counts", () => {
    const control = runRuleControl({ rules: [{ key: "k1", text: "Status code equals 200", count: 3 }] });
    expect(control.options).toEqual([{ value: "k1", label: "Status code equals 200 (3)" }]);
    expect(control.disabled).toBeUndefined();
  });

  test("keeps a linked selection visible and disables an empty control", () => {
    expect(runRuleControl({ rules: [], selected: "gone" }).options[0]?.value).toBe("gone");
    expect(runRuleControl({ rules: [] }).disabled).toBe(true);
  });
});

describe("runSourceControl", () => {
  test("leads with Local, then one option per satellite", () => {
    expect(runSourceControl({ satellites }).options).toEqual([
      { value: "local", label: "Local" },
      { value: "sat-eu", label: "EU West" },
      { value: "sat-us", label: "US East" },
    ]);
  });

  test("degrades to Local alone with no satellites registered", () => {
    expect(
      runSourceControl({ satellites: [] }).options.map((o) => o.value),
    ).toEqual(["local"]);
  });
});

describe("runSourceFilterInput", () => {
  test("passes the core and satellite selections straight through", () => {
    expect(
      runSourceFilterInput({ filters: withFacets({ source: "local" }) }),
    ).toBe("local");
    expect(
      runSourceFilterInput({ filters: withFacets({ source: "sat-eu" }) }),
    ).toBe("sat-eu");
  });

  test("no selection means every source", () => {
    expect(runSourceFilterInput({ filters: EMPTY_TABLE_FILTERS })).toBeUndefined();
  });
});

describe("URL round-trip", () => {
  test("a filtered run view survives serialize -> parse", () => {
    const state: DataTableFilterState = {
      query: "",
      facets: { [RUN_FACET_ID.status]: "failing", [RUN_FACET_ID.source]: "sat-eu" },
    };
    const params = new URLSearchParams(
      Object.entries(
        serializeTableFilters({ state, facetIds: runFacetIds }),
      ).filter(([, value]) => value.length > 0),
    );
    const parsed = parseTableFilters({ params, facetIds: runFacetIds });
    expect(runStatusFilterInput({ filters: parsed })).toEqual([
      "degraded",
      "unhealthy",
    ]);
    expect(runSourceFilterInput({ filters: parsed })).toBe("sat-eu");
  });
});
