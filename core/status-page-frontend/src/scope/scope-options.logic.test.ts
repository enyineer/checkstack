import { describe, expect, it } from "bun:test";
import {
  collectScopeLoaders,
  EMPTY_SCOPE_OPTIONS,
  mergeScopeOptions,
} from "./scope-options.logic";

describe("mergeScopeOptions", () => {
  it("returns empty lists when nothing is contributed", () => {
    expect(mergeScopeOptions({ parts: [] })).toEqual(EMPTY_SCOPE_OPTIONS);
  });

  it("concatenates every contributor's lists in order", () => {
    expect(
      mergeScopeOptions({
        parts: [
          {
            systems: [{ id: "s1", name: "API" }],
            groups: [{ id: "g1", name: "Core", systemIds: ["s1"] }],
          },
          {
            systems: [{ id: "s2", name: "Billing" }],
            environments: [{ id: "e1", name: "prod" }],
          },
        ],
      }),
    ).toEqual({
      systems: [
        { id: "s1", name: "API" },
        { id: "s2", name: "Billing" },
      ],
      groups: [{ id: "g1", name: "Core", systemIds: ["s1"] }],
      environments: [{ id: "e1", name: "prod" }],
    });
  });
});

describe("collectScopeLoaders", () => {
  it("keeps only extensions that declare a loader", () => {
    const load = async () => ({});
    expect(
      collectScopeLoaders({
        extensions: [{ metadata: { loadScopeOptions: load } }, {}],
      }),
    ).toEqual([load]);
  });
});
