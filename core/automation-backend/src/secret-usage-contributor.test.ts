import { describe, expect, it } from "bun:test";
import type { SafeDatabase } from "@checkstack/backend-api";
import {
  automationsToSecretCandidates,
  createAutomationSecretReferenceContributor,
} from "./secret-usage-contributor";
import type * as schema from "./schema";

describe("automation secret usage", () => {
  it("maps referencing definitions to candidates with a link", () => {
    const candidates = automationsToSecretCandidates({
      rows: [
        {
          id: "a1",
          name: "Notify",
          definition: { actions: [{ config: { token: "${{ secrets.TOKEN }}" } }] },
        },
        { id: "a2", name: "Plain", definition: { actions: [] } },
      ],
    });
    expect(candidates.map((c) => c.secretName)).toEqual(["TOKEN"]);
    expect(candidates[0].href).toContain("a1");
  });

  it("reads only rows flagged by the references_secrets index, not the whole table", async () => {
    const wheres: unknown[] = [];
    const chain = {
      from: () => chain,
      where: (predicate: unknown) => {
        wheres.push(predicate);
        return Promise.resolve([
          {
            id: "a1",
            name: "Notify",
            definition: { token: "${{ secrets.TOKEN }}" },
          },
        ]);
      },
    };
    const contributor = createAutomationSecretReferenceContributor({
      db: { select: () => chain } as unknown as SafeDatabase<typeof schema>,
    });
    const candidates = await contributor.listReferences({});
    expect(wheres).toHaveLength(1);
    expect(candidates.map((c) => c.secretName)).toEqual(["TOKEN"]);
  });
});
