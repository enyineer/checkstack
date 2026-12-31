import { describe, expect, it } from "bun:test";
import { resolveProcedureEmissions } from "@checkstack/backend-api";
import {
  DEPENDENCY_CHANGED,
  DEPENDENCY_WARNINGS_CHANGED,
  dependencyContract,
} from "@checkstack/dependency-common";

describe("dependency mutations declare their signals via meta.emits", () => {
  const edge = { id: "d1", sourceSystemId: "s1", targetSystemId: "s2" };

  for (const [procedure, action] of [
    ["createDependency", "created"],
    ["updateDependency", "updated"],
  ] as const) {
    it(`${procedure} announces the edge and the source system's warnings`, () => {
      const { emits } = dependencyContract[procedure]["~orpc"].meta as {
        emits: Parameters<typeof resolveProcedureEmissions>[0]["emits"];
      };
      const { emissions, problems } = resolveProcedureEmissions({
        emits,
        input: {},
        output: edge,
      });
      expect(problems).toEqual([]);
      expect(emissions).toEqual([
        {
          signal: DEPENDENCY_CHANGED,
          payload: {
            dependencyId: "d1",
            sourceSystemId: "s1",
            targetSystemId: "s2",
            action,
          },
        },
        {
          signal: DEPENDENCY_WARNINGS_CHANGED,
          payload: { affectedSystemIds: ["s1"] },
        },
      ]);
    });
  }
});
