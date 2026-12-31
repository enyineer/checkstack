/**
 * Single environment changes of a system against real Postgres: two writers who
 * each add or remove one environment keep each other's change.
 *
 * Gated behind `CHECKSTACK_IT=1`; connection from `CHECKSTACK_IT_PG_URL`.
 */
import { afterAll, beforeAll, describe, expect, it } from "bun:test";
import { fileURLToPath } from "node:url";
import {
  isIntegrationEnabled,
  withTestDb,
  type TestDb,
} from "@checkstack/test-utils-backend";
import * as schema from "../schema";
import { EntityService } from "./entity-service";

const migrationsFolder = fileURLToPath(new URL("../../drizzle", import.meta.url));

describe.skipIf(!isIntegrationEnabled())("system environments (Postgres)", () => {
  let testDb: TestDb<typeof schema>;

  beforeAll(async () => {
    testDb = await withTestDb({ schema, migrationsFolder });
  });
  afterAll(async () => {
    await testDb?.dispose();
  });

  it("keeps what two concurrent writers changed", async () => {
    const service = new EntityService(testDb.db);
    const system = await service.createSystem({ name: "payments" });
    const [a, b, c] = await Promise.all(
      ["a", "b", "c"].map((name) => service.createEnvironment({ name })),
    );
    await service.setSystemEnvironments({
      systemId: system.id,
      environmentIds: [a!.id],
    });

    await Promise.all([
      service.changeSystemEnvironments({ systemId: system.id, add: [b!.id], remove: [] }),
      service.changeSystemEnvironments({ systemId: system.id, add: [c!.id], remove: [a!.id] }),
    ]);

    const links = await service.getEnvironmentsForSystem(system.id);
    expect(links.map((link) => link.environmentId).toSorted()).toEqual(
      [b!.id, c!.id].toSorted(),
    );
  });
});
