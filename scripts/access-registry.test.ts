import { describe, expect, it } from "bun:test";
import snapshot from "./access-registry.snapshot.json";
import {
  loadAccessModules,
  snapshotAccessRegistry,
} from "./access-registry-snapshot.ts";

/**
 * Rule ids and resource types are persisted (roles, capabilities, team grants
 * in `relation_tuple`). The snapshot was taken BEFORE the `defineResource`
 * migration; this guard proves the declarations still produce exactly the same
 * ids. A deliberate change needs a data migration, then regenerating the
 * snapshot with `bun run scripts/access-registry-snapshot.ts`.
 */
describe("access registry stays byte-identical", () => {
  it("exposes the same rule ids and resource types as the committed snapshot", async () => {
    const live = snapshotAccessRegistry({ modules: await loadAccessModules() });
    expect(live.ruleIds).toEqual(snapshot.ruleIds);
    expect(live.resourceTypes).toEqual(snapshot.resourceTypes);
  });

  it("covers a meaningful number of rules (guards the glob)", () => {
    expect(snapshot.ruleIds.length).toBeGreaterThan(90);
    expect(snapshot.resourceTypes.length).toBeGreaterThan(10);
  });
});
