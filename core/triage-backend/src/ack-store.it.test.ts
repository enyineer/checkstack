import { afterAll, beforeAll, describe, expect, it } from "bun:test";
import { dirname, resolve } from "node:path";
import { fileURLToPath } from "node:url";
import {
  isIntegrationEnabled,
  withTestDb,
  type TestDb,
} from "@checkstack/test-utils-backend";
import { createTriageAckStore } from "./ack-store";
import * as schema from "./schema";

const migrationsFolder = resolve(
  dirname(fileURLToPath(import.meta.url)),
  "..",
  "drizzle",
);

describe.skipIf(!isIntegrationEnabled())("ack store (real Postgres)", () => {
  let testDb: TestDb<typeof schema>;

  beforeAll(async () => {
    testDb = await withTestDb({ schema, migrationsFolder });
  });
  afterAll(async () => {
    await testDb?.dispose();
  });

  it("deletes a judged acknowledgement only while it is still the same", async () => {
    const store = createTriageAckStore({ db: testDb.db });
    const write = (systemId: string, fingerprint: string, at: string) =>
      store.upsertAck({
        systemId,
        userId: "u",
        userName: "Ada",
        fingerprint,
        note: null,
        at: new Date(at),
      });
    const judged = await write("s1", "a:warn", "2026-01-01T10:00:00.123Z");
    const gone = await write("s2", "a:warn", "2026-01-01T10:00:00.456Z");
    // Acknowledged again after it was judged.
    await write("s1", "a:warn", "2026-01-01T10:00:05.000Z");

    await store.deleteJudgedAcks({
      acks: [
        { systemId: "s1", ack: judged },
        { systemId: "s2", ack: gone },
      ],
    });
    expect([...(await store.listAcks()).keys()]).toEqual(["s1"]);
  });
});
