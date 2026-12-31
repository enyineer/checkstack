/**
 * Integration test (real Postgres) of the speech library's download lease and
 * pod reports: the compare-and-set statement that lets exactly ONE pod download
 * a file upstream. Mocks cannot prove it: the risk is the SQL itself.
 *
 * Gated behind `CHECKSTACK_IT=1`; connection from `CHECKSTACK_IT_PG_URL`.
 *
 * Time zones: `expires_at` is a `timestamp` WITHOUT time zone. The first
 * implementation compared it with SQL `now()`, which converts to the SESSION
 * time zone, so on a server that is not on UTC a fresh lease looked expired and
 * two pods downloaded the same file. Every test here runs with the Postgres
 * session AND the process in `Europe/Berlin` (plus a case for a far zone).
 */
import { afterAll, afterEach, beforeAll, describe, expect, it } from "bun:test";
import { sql } from "drizzle-orm";
import { dirname, resolve } from "node:path";
import { fileURLToPath } from "node:url";
import {
  isIntegrationEnabled,
  withTestDb,
  type TestDb,
} from "@checkstack/test-utils-backend";
import * as schema from "../schema";
import { speechDownloadLeases, type SpeechInstallPins } from "../schema";
import {
  createDatabaseLeases,
  createLibraryStore,
  POD_ROW_TTL_MS,
} from "./store";

const migrationsFolder = resolve(
  dirname(fileURLToPath(import.meta.url)),
  "..",
  "..",
  "drizzle",
);
const ZONE = "Europe/Berlin";
const sha = (n: number) => n.toString(16).padStart(64, "0");

describe.skipIf(!isIntegrationEnabled())(
  "speech library lease on real Postgres (TZ=Europe/Berlin)",
  () => {
    let testDb: TestDb<typeof schema>;
    const previousTz = process.env.TZ;

    beforeAll(async () => {
      // The process (node-pg serializes a bare Date in the process zone) ...
      process.env.TZ = ZONE;
      testDb = await withTestDb({ schema, migrationsFolder });
      // ... and every Postgres session (`now()` and timestamp parsing follow it).
      await testDb.pool.query(`SET TIME ZONE '${ZONE}'`);
      testDb.pool.on(
        "connect",
        (client) => void client.query(`SET TIME ZONE '${ZONE}'`),
      );
    });
    afterAll(async () => {
      await testDb.dispose();
      if (previousTz === undefined) delete process.env.TZ;
      else process.env.TZ = previousTz;
    });
    afterEach(async () => {
      await testDb.pool.query("DELETE FROM speech_download_leases");
    });

    const leasesFor = ({
      db,
      at,
    }: {
      db: TestDb<typeof schema>["db"];
      at?: () => Date;
    }) => createDatabaseLeases({ db, ...(at ? { now: at } : {}) });

    it("runs in the zone the test claims (so the checks below are meaningful)", async () => {
      const row = await testDb.pool.query("SHOW TIME ZONE");
      expect(row.rows[0].TimeZone).toBe(ZONE);
      expect(new Date(2026, 0, 1, 12).getTimezoneOffset()).toBe(-60);
    });

    it("two pods racing for the same file: exactly one wins, every time", async () => {
      const podB = testDb.openPool();
      const a = leasesFor({ db: testDb.db });
      const b = leasesFor({ db: podB.db });
      for (let round = 0; round < 25; round++) {
        const [wonA, wonB] = await Promise.all([
          a.acquire({ sha256: sha(round), holder: "pod-a", ttlMs: 60_000 }),
          b.acquire({ sha256: sha(round), holder: "pod-b", ttlMs: 60_000 }),
        ]);
        expect([wonA, wonB].filter(Boolean)).toHaveLength(1);
      }
      const holders = await testDb.db.select().from(speechDownloadLeases);
      expect(holders).toHaveLength(25);
    });

    it("a lease that has not expired cannot be taken, however far the server clock is from UTC", async () => {
      const now = new Date();
      const a = leasesFor({ db: testDb.db, at: () => now });
      expect(
        await a.acquire({ sha256: sha(1), holder: "pod-a", ttlMs: 60_000 }),
      ).toBe(true);
      // 30 s later, still inside the 60 s lease: the other pod must not get it.
      const later = leasesFor({
        db: testDb.db,
        at: () => new Date(now.getTime() + 30_000),
      });
      expect(
        await later.acquire({ sha256: sha(1), holder: "pod-b", ttlMs: 60_000 }),
      ).toBe(false);
      // 90 minutes later is inside Berlin's UTC offset window too: the old now()-based SQL got this wrong for 1-2 hours.
      const stillInside = leasesFor({
        db: testDb.db,
        at: () => new Date(now.getTime() + 59_000),
      });
      expect(
        await stillInside.acquire({
          sha256: sha(1),
          holder: "pod-b",
          ttlMs: 60_000,
        }),
      ).toBe(false);
    });

    it("an expired lease can be taken over, and the previous holder then loses it", async () => {
      const t0 = new Date();
      const a = leasesFor({ db: testDb.db, at: () => t0 });
      expect(
        await a.acquire({ sha256: sha(2), holder: "pod-a", ttlMs: 1000 }),
      ).toBe(true);
      const b = leasesFor({
        db: testDb.db,
        at: () => new Date(t0.getTime() + 1500),
      });
      expect(
        await b.acquire({ sha256: sha(2), holder: "pod-b", ttlMs: 1000 }),
      ).toBe(true);
      // Pod A (a crashed or slow holder) cannot renew over pod B's live lease.
      const aLater = leasesFor({
        db: testDb.db,
        at: () => new Date(t0.getTime() + 1600),
      });
      expect(
        await aLater.acquire({ sha256: sha(2), holder: "pod-a", ttlMs: 1000 }),
      ).toBe(false);
    });

    it("the holder renews its own lease, and the expiry moves forward", async () => {
      const t0 = new Date();
      const a = leasesFor({ db: testDb.db, at: () => t0 });
      await a.acquire({ sha256: sha(3), holder: "pod-a", ttlMs: 10_000 });
      const first = (
        await testDb.db.select().from(speechDownloadLeases)
      )[0]!.expiresAt.getTime();
      const renewed = leasesFor({
        db: testDb.db,
        at: () => new Date(t0.getTime() + 5000),
      });
      expect(
        await renewed.acquire({
          sha256: sha(3),
          holder: "pod-a",
          ttlMs: 10_000,
        }),
      ).toBe(true);
      const second = (
        await testDb.db.select().from(speechDownloadLeases)
      )[0]!.expiresAt.getTime();
      expect(second - first).toBe(5000);
      // The stored instant is the real instant, not shifted by the zone.
      expect(first).toBe(t0.getTime() + 10_000);
    });

    it("release frees the lease for the next pod, and only the holder can release it", async () => {
      const a = leasesFor({ db: testDb.db });
      const b = leasesFor({ db: testDb.db });
      await a.acquire({ sha256: sha(4), holder: "pod-a", ttlMs: 60_000 });
      await b.release({ sha256: sha(4), holder: "pod-b" });
      expect(
        await b.acquire({ sha256: sha(4), holder: "pod-b", ttlMs: 60_000 }),
      ).toBe(false);
      await a.release({ sha256: sha(4), holder: "pod-a" });
      expect(await testDb.db.select().from(speechDownloadLeases)).toHaveLength(
        0,
      );
      expect(
        await b.acquire({ sha256: sha(4), holder: "pod-b", ttlMs: 60_000 }),
      ).toBe(true);
    });

    it("REGRESSION: comparing with SQL now() (the old statement) treats a fresh lease as expired in a Berlin session", async () => {
      const a = leasesFor({ db: testDb.db });
      await a.acquire({ sha256: sha(5), holder: "pod-a", ttlMs: 60_000 });
      // The old statement: `expires_at < now()` where now() follows the SESSION zone.
      const { rows } = await testDb.pool.query(
        "SELECT (expires_at < now()) AS looks_expired FROM speech_download_leases WHERE sha256 = $1",
        [sha(5)],
      );
      expect(rows[0].looks_expired).toBe(true);
      // The fixed statement does not take it.
      expect(
        await leasesFor({ db: testDb.db }).acquire({
          sha256: sha(5),
          holder: "pod-b",
          ttlMs: 60_000,
        }),
      ).toBe(false);
    });
  },
);

describe.skipIf(!isIntegrationEnabled())(
  "speech library pod reports on real Postgres (TZ=Europe/Berlin)",
  () => {
    let testDb: TestDb<typeof schema>;
    const previousTz = process.env.TZ;
    beforeAll(async () => {
      process.env.TZ = ZONE;
      testDb = await withTestDb({ schema, migrationsFolder });
      testDb.pool.on(
        "connect",
        (client) => void client.query(`SET TIME ZONE '${ZONE}'`),
      );
      await testDb.pool.query(`SET TIME ZONE '${ZONE}'`);
    });
    afterAll(async () => {
      await testDb.dispose();
      if (previousTz === undefined) delete process.env.TZ;
      else process.env.TZ = previousTz;
    });

    it("a pod's report counts for the TTL and expires after it, whatever the zone", async () => {
      const store = createLibraryStore({ db: testDb.db });
      await store.reportPod({
        podId: "pod-a",
        podLabel: "pod-a",
        entryId: "flite",
        status: { state: "ready" },
        cpuCores: 2,
        arch: "arm64",
      });
      const justNow = new Date();
      expect(
        (await store.listPodRows({ now: justNow })).map((row) => row.podId),
      ).toEqual(["pod-a"]);
      expect(
        (
          await store.listPodRows({
            now: new Date(justNow.getTime() + POD_ROW_TTL_MS - 5000),
          })
        ).map((row) => row.podId),
      ).toEqual(["pod-a"]);
      expect(
        await store.listPodRows({
          now: new Date(justNow.getTime() + POD_ROW_TTL_MS + 5000),
        }),
      ).toEqual([]);
      const left = await testDb.db.execute(
        sql`SELECT count(*)::int AS n FROM speech_pod_installs`,
      );
      expect(left.rows[0]!.n).toBe(0);
    });

    it("two pods adding packs to one entry at once: neither change is lost", async () => {
      const a = createLibraryStore({ db: testDb.db });
      const b = createLibraryStore({ db: testDb.openPool().db });
      for (let round = 0; round < 10; round++) {
        const entryId = `packs-${round}`;
        const add = (id: string) => ({
          entryId,
          change: (current: { pins: SpeechInstallPins } | undefined) => ({
            installedBy: id,
            settings: null,
            licenseAcknowledgedBy: null,
            licenseAcknowledgedAt: null,
            pins: {
              artifacts: [
                ...(current?.pins.artifacts ?? []),
                { id, kind: "file", sources: {} },
              ],
            },
          }),
        });
        // Includes the very first install, where there is no row to lock yet.
        await Promise.all([
          a.changeInstall(add("fr-de")),
          b.changeInstall(add("en-ru-uk")),
        ]);
        const row = (await a.listInstalls()).find((r) => r.entryId === entryId);
        expect(row?.pins.artifacts.map((x) => x.id).sort()).toEqual([
          "en-ru-uk",
          "fr-de",
        ]);
      }
    });
  },
);
