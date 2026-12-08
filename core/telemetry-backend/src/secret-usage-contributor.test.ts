import { describe, expect, it } from "bun:test";
import type { SafeDatabase } from "@checkstack/backend-api";
import {
  createTelemetrySecretReferenceContributor,
  telemetrySourcesToSecretCandidates,
} from "./secret-usage-contributor";
import type * as schema from "./schema";

describe("telemetry secret usage", () => {
  it("maps referencing sources to candidates and ignores plain config", () => {
    const candidates = telemetrySourcesToSecretCandidates({
      rows: [
        { id: "s1", name: "Prom", config: { url: "u", token: "${{ secrets.PROM }}" } },
        { id: "s2", name: "Plain", config: { url: "u" } },
      ],
    });
    expect(candidates.map((c) => c.secretName)).toEqual(["PROM"]);
  });

  it("reads only rows flagged by the references_secrets index, not the whole table", async () => {
    const wheres: unknown[] = [];
    const chain = {
      from: () => chain,
      where: (predicate: unknown) => {
        wheres.push(predicate);
        return Promise.resolve([
          { id: "s1", name: "Prom", config: { token: "${{ secrets.PROM }}" } },
        ]);
      },
    };
    const contributor = createTelemetrySecretReferenceContributor({
      db: { select: () => chain } as unknown as SafeDatabase<typeof schema>,
    });
    const candidates = await contributor.listReferences({});
    expect(wheres).toHaveLength(1);
    expect(candidates.map((c) => c.secretName)).toEqual(["PROM"]);
  });
});
