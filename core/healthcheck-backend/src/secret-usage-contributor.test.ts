import { describe, expect, it } from "bun:test";
import type { SafeDatabase } from "@checkstack/backend-api";
import { collectSecretReferenceNames } from "@checkstack/secrets-common";
import {
  createHealthCheckSecretReferenceContributor,
  healthChecksToSecretCandidates,
} from "./secret-usage-contributor";
import type * as schema from "./schema";

describe("healthChecksToSecretCandidates", () => {
  it("reports strategy and collector references with field paths and a link", () => {
    const candidates = healthChecksToSecretCandidates({
      rows: [
        {
          id: "c1",
          name: "Orders DB",
          config: { password: "${{ secrets.DB_PASS }}" },
          collectors: [{ config: { token: "${{ secrets.API_KEY }}" } }],
        },
        { id: "c2", name: "Plain", config: { host: "x" }, collectors: null },
      ],
    });
    expect(candidates.map((c) => [c.secretName, c.fieldPath])).toEqual([
      ["DB_PASS", "config.password"],
      ["API_KEY", "collectors[0].config.token"],
    ]);
    expect(candidates[0].objectType).toBe("healthcheck.healthcheck");
    expect(candidates[0].href).toContain("c1");
  });
});

describe("health check secret usage read path", () => {
  it("reads only rows flagged by the references_secrets index, not the whole table", async () => {
    const wheres: unknown[] = [];
    const rows = [
      {
        id: "c1",
        name: "Orders DB",
        config: { password: "${{ secrets.DB_PASS }}" },
        collectors: null,
      },
    ];
    const chain = {
      from: () => chain,
      where: (predicate: unknown) => {
        wheres.push(predicate);
        return Promise.resolve(rows);
      },
    };
    const contributor = createHealthCheckSecretReferenceContributor({
      db: { select: () => chain } as unknown as SafeDatabase<typeof schema>,
    });
    const candidates = await contributor.listReferences({});
    expect(wheres).toHaveLength(1);
    expect(candidates.map((c) => c.secretName)).toEqual(["DB_PASS"]);
  });

  it("the generated column's text patterns cover every shape the scanner reports", () => {
    // Mirrors the SQL: text LIKE '%secrets.%' OR text LIKE '%secretEnv%'.
    const flagged = (value: unknown) => {
      const text = JSON.stringify(value);
      return text.includes("secrets.") || text.includes("secretEnv");
    };
    const shapes: unknown[] = [
      { config: { password: "${{ secrets.DB_PASS }}" }, collectors: [] },
      { config: { password: "${{secrets.A_B-1}}" }, collectors: [] },
      { config: {}, collectors: [{ config: { token: "x ${{ secrets.T }} y" } }] },
      { config: { secretEnv: { TOKEN: "MY_SECRET" } }, collectors: [] },
      {
        config: {},
        collectors: [{ config: { secretEnv: { TOKEN: "MY_SECRET" } } }],
      },
    ];
    for (const shape of shapes) {
      expect(collectSecretReferenceNames({ value: shape }).length).toBeGreaterThan(0);
      expect(flagged(shape)).toBe(true);
    }
  });
});
