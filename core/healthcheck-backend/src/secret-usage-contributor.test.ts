import { describe, expect, it } from "bun:test";
import { healthChecksToSecretCandidates } from "./secret-usage-contributor";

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
