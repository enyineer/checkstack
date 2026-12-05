import { describe, expect, test } from "bun:test";
import {
  computeActiveToolNames,
  createActivationPrepareStep,
  extractActivatedToolNames,
  mergeActivatedToolNames,
} from "./activation.logic";

const findResult = (names: string[]) => ({
  toolName: "ai_findTools",
  output: {
    tools: names.map((name) => ({
      name,
      description: "d",
      effect: "read" as const,
    })),
    note: "n",
  },
});

const available = new Set([
  "ai_findTools",
  "ai_searchDocs",
  "incident_resolve",
  "incident_list",
  "slo_list",
]);

describe("extractActivatedToolNames", () => {
  test("collects tools returned by findTools and tools that produced a result", () => {
    expect(
      extractActivatedToolNames({
        steps: [
          { toolResults: [findResult(["incident_resolve", "incident_list"])] },
          { toolResults: [{ toolName: "slo_list", output: {} }] },
        ],
      }),
    ).toEqual(["incident_resolve", "incident_list", "slo_list"]);
  });

  test("ignores a malformed findTools output and the findTools call itself", () => {
    expect(
      extractActivatedToolNames({
        steps: [{ toolResults: [{ toolName: "ai_findTools", output: "boom" }] }],
      }),
    ).toEqual([]);
  });
});

describe("computeActiveToolNames", () => {
  test("starts with only the core tools", () => {
    expect(
      computeActiveToolNames({
        coreNames: ["ai_findTools", "ai_searchDocs"],
        persistedNames: [],
        steps: [],
        availableNames: available,
      }),
    ).toEqual(["ai_findTools", "ai_searchDocs"]);
  });

  test("adds persisted names and tools discovered earlier in the turn", () => {
    const active = computeActiveToolNames({
      coreNames: ["ai_findTools"],
      persistedNames: ["slo_list"],
      steps: [{ toolResults: [findResult(["incident_resolve"])] }],
      availableNames: available,
    });
    expect(active.sort()).toEqual(
      ["ai_findTools", "incident_resolve", "slo_list"].sort(),
    );
  });

  test("never offers a tool the principal does not have", () => {
    const active = computeActiveToolNames({
      coreNames: ["ai_findTools"],
      persistedNames: ["gone_tool"],
      steps: [{ toolResults: [findResult(["forbidden_tool"])] }],
      availableNames: available,
    });
    expect(active).toEqual(["ai_findTools"]);
  });
});

describe("mergeActivatedToolNames (persistence)", () => {
  test("merges new activations into the persisted set, excluding core tools", () => {
    expect(
      mergeActivatedToolNames({
        coreNames: ["ai_findTools", "ai_searchDocs"],
        persistedNames: ["slo_list"],
        steps: [
          {
            toolResults: [
              findResult(["incident_resolve"]),
              { toolName: "ai_searchDocs", output: {} },
            ],
          },
        ],
        availableNames: available,
      }).sort(),
    ).toEqual(["incident_resolve", "slo_list"]);
  });

  test("drops persisted names that no longer exist", () => {
    expect(
      mergeActivatedToolNames({
        coreNames: [],
        persistedNames: ["removed_tool", "slo_list"],
        steps: [],
        availableNames: available,
      }),
    ).toEqual(["slo_list"]);
  });
});

describe("createActivationPrepareStep", () => {
  const prepare = createActivationPrepareStep({
    maxSteps: 4,
    coreNames: ["ai_findTools"],
    persistedNames: [],
    availableNames: available,
  });

  test("a tool found on step N is active on step N+1", () => {
    expect(prepare({ stepNumber: 0, steps: [] }).activeTools).toEqual([
      "ai_findTools",
    ]);
    expect(
      prepare({
        stepNumber: 1,
        steps: [{ toolResults: [findResult(["incident_resolve"])] }],
      }).activeTools.sort(),
    ).toEqual(["ai_findTools", "incident_resolve"]);
  });

  test("the final step removes every tool and forces an answer", () => {
    const final = prepare({
      stepNumber: 3,
      steps: [{ toolResults: [findResult(["incident_resolve"])] }],
    });
    expect(final.activeTools).toEqual([]);
    expect(final.system).toContain("no longer call any tools");
  });
});
