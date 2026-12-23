import { describe, expect, it } from "bun:test";
import { extensionScope } from "@checkstack/frontend-api";
import { defineProblemEvidenceRenderer, ProblemEvidenceSlot } from "./slots";
import { fixtureHealthKind } from "./test-fixtures";

describe("defineProblemEvidenceRenderer", () => {
  it("mints the id from the CONTRIBUTING plugin's scope, not the problems plugin", () => {
    const extension = defineProblemEvidenceRenderer({
      scope: extensionScope({ plugin: { pluginId: "acme" } }),
      kind: fixtureHealthKind,
      component: () => null,
    });
    expect(extension.slot).toBe(ProblemEvidenceSlot);
    expect(extension.id).toBe(
      `acme.problem-evidence.${fixtureHealthKind.kindId}`,
    );
    expect(extension.metadata?.kindId).toBe(fixtureHealthKind.kindId);
  });
});
