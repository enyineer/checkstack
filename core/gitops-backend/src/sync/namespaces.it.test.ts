/**
 * Kind namespaces and the deprecated `checkstack.io` spelling against real
 * Postgres: the migration on a filled database, two namespaces with the same
 * kind and name, and what the old spelling may still do.
 *
 * Gated behind `CHECKSTACK_IT=1`; connection from `CHECKSTACK_IT_PG_URL`. Runs
 * in a freshly created, self-cleaning schema.
 */
import { prepareRuntimeMigrationsFolder } from "@checkstack/backend-api/host";
import { afterAll, beforeAll, beforeEach, describe, expect, it } from "bun:test";
import { cpSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { dirname, join, resolve } from "node:path";
import { fileURLToPath } from "node:url";
import { z } from "zod";
import { eq } from "drizzle-orm";
import { drizzle } from "drizzle-orm/node-postgres";
import { migrate } from "drizzle-orm/node-postgres/migrator";

import { testPluginMetadata } from "@checkstack/common";
import { CHECKSTACK_API_VERSION, entityRefTo } from "@checkstack/gitops-common";
import {
  createMockLogger,
  isIntegrationEnabled,
  withTestDb,
  type TestDb,
} from "@checkstack/test-utils-backend";
import * as schema from "../schema";
import { createEntityKindRegistry } from "../kind-registry";
import { testDeleteProcedure } from "../test-delete-procedure";
import { detachObjects } from "./detached-objects";
import { parseEntityDocuments } from "./document-parser";
import { reconcileProvider } from "./reconciler";

const migrationsFolder = resolve(
  dirname(fileURLToPath(import.meta.url)),
  "..",
  "..",
  "drizzle",
);

const THIRD_PARTY = testPluginMetadata({ pluginId: "acme", firstParty: false });
const ACME = "acme.com/v1";

/** A copy of the migrations that ends before the namespace migration. */
function migrationsBeforeNamespaces(): { folder: string; remove: () => void } {
  const folder = mkdtempSync(join(tmpdir(), "gitops-before-"));
  cpSync(migrationsFolder, folder, { recursive: true });
  const journalPath = join(folder, "meta", "_journal.json");
  const journal = z
    .object({ entries: z.array(z.looseObject({ idx: z.number() })) })
    .loose()
    .parse(JSON.parse(readFileSync(journalPath, "utf8")));
  journal.entries = journal.entries.filter((entry) => entry.idx < 11);
  writeFileSync(journalPath, JSON.stringify(journal));
  return { folder, remove: () => rmSync(folder, { recursive: true, force: true }) };
}

async function migrateAll({ testDb }: { testDb: TestDb<typeof schema> }) {
  const prepared = prepareRuntimeMigrationsFolder({ migrationsFolder });
  const client = await testDb.pool.connect();
  try {
    await migrate(drizzle(client), {
      migrationsFolder: prepared.folder,
      migrationsSchema: testDb.schema,
    });
  } finally {
    client.release();
    prepared.cleanup();
  }
}

/** In-memory objects of a System kind in each of two namespaces, and a Widget. */
function buildWorld() {
  const objects = new Map<string, string>();
  const applied: string[] = [];
  const resolved: Array<string | undefined> = [];
  const kindRegistry = createEntityKindRegistry();

  const register = ({
    apiVersion,
    plugin,
  }: {
    apiVersion: string;
    plugin?: typeof THIRD_PARTY;
  }) =>
    kindRegistry.register(
      {
        apiVersion,
        kind: "System",
        label: "System",
        specSchema: z.object({ note: z.string().optional() }),
        reconcile: async ({ entity, existingEntityId }) => {
          const id =
            existingEntityId && objects.has(existingEntityId)
              ? existingEntityId
              : crypto.randomUUID();
          objects.set(id, `${apiVersion} ${entity.metadata.name}`);
          applied.push(`${apiVersion} ${entity.metadata.name}`);
          return { entityId: id };
        },
        deleteProcedure: testDeleteProcedure(),
        delete: async ({ entityId }) => {
          if (entityId) objects.delete(entityId);
        },
      },
      plugin,
    );
  register({ apiVersion: CHECKSTACK_API_VERSION });
  register({ apiVersion: ACME, plugin: THIRD_PARTY });

  const widgetSpec = z.object({
    systemRef: entityRefTo({ kind: "System" }),
    acmeRef: entityRefTo({ apiVersion: ACME, kind: "System" }).optional(),
    note: z.string().optional(),
  });
  kindRegistry.register({
    apiVersion: CHECKSTACK_API_VERSION,
    kind: "Widget",
    label: "Widget",
    specSchema: widgetSpec,
    reconcile: async ({ entity, existingEntityId, context }) => {
      for (const ref of [entity.spec.systemRef, entity.spec.acmeRef]) {
        if (!ref) continue;
        resolved.push(
          await context.resolveEntityRef({
            apiVersion: ref.apiVersion,
            kind: ref.kind,
            entityName: ref.name,
          }),
        );
      }
      const id = existingEntityId ?? crypto.randomUUID();
      objects.set(id, `Widget ${entity.metadata.name}`);
      applied.push(`Widget ${entity.metadata.name}`);
      return { entityId: id };
    },
  });
  return { objects, applied, resolved, kindRegistry };
}

const systemYaml = ({
  name,
  apiVersion = CHECKSTACK_API_VERSION,
  note,
}: {
  name: string;
  apiVersion?: string;
  note?: string;
}) => `apiVersion: ${apiVersion}
kind: System
metadata:
  name: ${name}
spec: ${note ? `{ note: ${note} }` : "{}"}
`;

const OLD = "checkstack.io/v1alpha1";

describe.skipIf(!isIntegrationEnabled())("GitOps kind namespaces (Postgres)", () => {
  describe("the migration on a filled database", () => {
    let testDb: TestDb<typeof schema>;
    const before = migrationsBeforeNamespaces();

    beforeAll(async () => {
      testDb = await withTestDb({ schema, migrationsFolder: before.folder });
    });
    afterAll(async () => {
      before.remove();
      await testDb?.dispose();
    });

    it("fills the namespace, rewrites the old apiVersion and flags existing rows", async () => {
      await testDb.pool.query(
        `INSERT INTO providers (id, type, target, path_pattern) VALUES ('p', 'github', 'org/p', '**/*.yaml')`,
      );
      await testDb.pool.query(
        `INSERT INTO provenance (id, api_version, kind, entity_name, entity_id, provider_id, repository, file_path, last_sync_hash)
         VALUES ('a', 'checkstack.io/v1alpha1', 'System', 'shop', 'sys-1', 'p', 'org/p', 'a.yaml', 'h'),
                ('b', 'checkstack.io/v1', 'Group', 'shop', 'grp-1', 'p', 'org/p', 'b.yaml', 'h')`,
      );
      await testDb.pool.query(
        `INSERT INTO detached_objects (kind, entity_name, repository, entity_id) VALUES ('System', 'old', 'org/p', 'sys-2')`,
      );
      await testDb.pool.query(
        `INSERT INTO provenance_events (id, provenance_id, kind, entity_id, entity_name, provider_id, repository, file_path, hash, outcome)
         VALUES ('e', 'a', 'System', 'sys-1', 'shop', 'p', 'org/p', 'a.yaml', 'h', 'created')`,
      );

      await migrateAll({ testDb });

      const rows = await testDb.db.select().from(schema.provenance);
      expect(
        rows.map((r) => [r.apiVersion, r.namespace, r.deprecatedSpellingAllowed]),
      ).toEqual([
        ["checkstack.dev/v1", "checkstack.dev", true],
        ["checkstack.dev/v1", "checkstack.dev", true],
      ]);
      const [detached] = await testDb.db.select().from(schema.detachedObjects);
      expect(detached?.namespace).toBe("checkstack.dev");
      expect(detached?.deprecatedSpellingAllowed).toBe(true);
      const [event] = await testDb.db.select().from(schema.provenanceEvents);
      expect(event?.namespace).toBe("checkstack.dev");

      // The same kind and name in another namespace is another row, and a row
      // created from now on may not use the old spelling.
      await testDb.pool.query(
        `INSERT INTO provenance (id, api_version, namespace, kind, entity_name, entity_id, provider_id, repository, file_path, last_sync_hash)
         VALUES ('c', 'acme.com/v1', 'acme.com', 'System', 'shop', 'x-1', 'p', 'org/p', 'c.yaml', 'h')`,
      );
      const [added] = await testDb.db
        .select()
        .from(schema.provenance)
        .where(eq(schema.provenance.id, "c"));
      expect(added?.deprecatedSpellingAllowed).toBe(false);
    });
  });

  describe("syncing", () => {
    let testDb: TestDb<typeof schema>;
    const logger = createMockLogger();

    beforeAll(async () => {
      testDb = await withTestDb({ schema, migrationsFolder });
    });
    afterAll(async () => {
      await testDb?.dispose();
    });
    beforeEach(async () => {
      for (const table of ["provenance_events", "provenance", "detached_objects", "providers"]) {
        await testDb.pool.query(`DELETE FROM ${table}`);
      }
      await addProvider("p");
    });

    const addProvider = (id: string) =>
      testDb.db.insert(schema.providers).values({
        id,
        type: "github",
        target: "org/p",
        pathPattern: "**/*.yaml",
        deletionPolicy: "auto",
      });

    const sync = ({
      world,
      files,
      providerId = "p",
    }: {
      world: ReturnType<typeof buildWorld>;
      files: Record<string, string>;
      providerId?: string;
    }) =>
      reconcileProvider({
        providerId,
        providerType: "github",
        target: "org/p",
        pathPattern: "**/*.yaml",
        deletionPolicy: "auto",
        db: testDb.db,
        logger,
        kindRegistry: world.kindRegistry,
        secretStore: { resolve: async () => "" },
        scraper: {
          discoverFiles: async () => ({
            unread: [],
            files: Object.entries(files).map(([filePath, content]) => ({
              repository: "org/p",
              filePath,
              branch: "main",
              content,
            })),
          }),
        },
      });

    const rows = () =>
      testDb.db.select().from(schema.provenance).orderBy(schema.provenance.namespace);
    const rowOf = async (kind: string) => (await rows()).find((r) => r.kind === kind);
    const eventCount = async () =>
      (await testDb.db.select().from(schema.provenanceEvents)).length;

    /** Make the synced objects look like they existed before the upgrade. */
    const markAsExisting = () =>
      testDb.db.update(schema.provenance).set({ deprecatedSpellingAllowed: true });

    it("keeps the same kind and name in two namespaces apart", async () => {
      const world = buildWorld();
      const ours = systemYaml({ name: "shop" });
      const theirs = systemYaml({ name: "shop", apiVersion: ACME });
      const widget = `apiVersion: ${CHECKSTACK_API_VERSION}
kind: Widget
metadata:
  name: w
spec:
  systemRef: { apiVersion: ${CHECKSTACK_API_VERSION}, kind: System, name: shop }
  acmeRef: { apiVersion: ${ACME}, kind: System, name: shop }
`;
      const result = await sync({
        world,
        files: { "w.yaml": widget, "ours.yaml": ours, "theirs.yaml": theirs },
      });
      expect(result.errors).toBe(0);
      expect(result.created).toBe(3);

      const [theirRow, ...ourRows] = await rows();
      expect(theirRow?.namespace).toBe("acme.com");
      const ourSystem = ourRows.find((r) => r.kind === "System");
      // Each reference resolved within its own namespace.
      expect(world.resolved).toEqual([ourSystem?.entityId, theirRow?.entityId]);

      // Their file goes: only their object is deleted.
      await sync({ world, files: { "w.yaml": widget, "ours.yaml": ours } });
      expect(world.objects.has(theirRow!.entityId)).toBe(false);
      expect(world.objects.has(ourSystem!.entityId)).toBe(true);
      expect((await rows()).map((r) => r.namespace)).toEqual([
        "checkstack.dev",
        "checkstack.dev",
      ]);
    });

    it("warns on an existing unchanged file without applying it or adding history", async () => {
      const world = buildWorld();
      const files = { "a.yaml": systemYaml({ name: "shop", apiVersion: OLD }) };
      // Synced before the upgrade: seed through a current-form sync, then give
      // the row the hash of the old file.
      await sync({ world, files: { "a.yaml": systemYaml({ name: "shop" }) } });
      const [document] = parseEntityDocuments({ content: files["a.yaml"] }).entities;
      await testDb.db.update(schema.provenance).set({
        deprecatedSpellingAllowed: true,
        lastSyncHash: document!.contentHash,
      });
      const events = await eventCount();
      world.applied.length = 0;

      const first = await sync({ world, files });
      const second = await sync({ world, files });

      const row = await rowOf("System");
      expect(row?.warnings).toEqual([
        "Deprecated spelling, apiVersion: write checkstack.dev/v1 instead of checkstack.io/v1alpha1",
      ]);
      expect(row?.status).toBe("synced");
      expect([first.unchanged, second.unchanged]).toEqual([1, 1]);
      expect(world.applied).toEqual([]);
      expect(await eventCount()).toBe(events);
    });

    it("applies an edited existing file, holds it to the new form once moved, and keeps the object", async () => {
      const world = buildWorld();
      await sync({ world, files: { "a.yaml": systemYaml({ name: "shop" }) } });
      await markAsExisting();
      const id = (await rowOf("System"))!.entityId;

      const edited = await sync({
        world,
        files: { "a.yaml": systemYaml({ name: "shop", apiVersion: OLD, note: "x" }) },
      });
      expect(edited.updated).toBe(1);
      expect((await rowOf("System"))?.warnings).toHaveLength(1);
      expect((await rowOf("System"))?.deprecatedSpellingAllowed).toBe(true);

      await sync({ world, files: { "a.yaml": systemYaml({ name: "shop", note: "x" }) } });
      const moved = await rowOf("System");
      expect(moved?.warnings).toEqual([]);
      expect(moved?.deprecatedSpellingAllowed).toBe(false);
      expect(moved?.entityId).toBe(id);

      const back = await sync({
        world,
        files: { "a.yaml": systemYaml({ name: "shop", apiVersion: OLD, note: "y" }) },
      });
      expect(back.errors).toBe(1);
      const kept = await rowOf("System");
      expect(kept?.status).toBe("error");
      expect(kept?.entityId).toBe(id);
      expect(kept?.errorMessage).toContain("write checkstack.dev/v1");
      expect(world.objects.has(id)).toBe(true);
    });

    for (const [name, content, fix] of [
      [
        "the old apiVersion",
        systemYaml({ name: "shop", apiVersion: "checkstack.io/v1" }),
        "apiVersion: write checkstack.dev/v1",
      ],
      [
        "the alpha apiVersion",
        systemYaml({ name: "shop", apiVersion: OLD }),
        "apiVersion: write checkstack.dev/v1",
      ],
      [
        "a reference without apiVersion",
        `apiVersion: ${CHECKSTACK_API_VERSION}
kind: Widget
metadata:
  name: w
spec:
  systemRef: { kind: System, name: shop }
`,
        "spec.systemRef: add apiVersion: checkstack.dev/v1",
      ],
      [
        "a reference with the old apiVersion",
        `apiVersion: ${CHECKSTACK_API_VERSION}
kind: Widget
metadata:
  name: w
spec:
  systemRef: { apiVersion: checkstack.io/v1, kind: System, name: shop }
`,
        "spec.systemRef.apiVersion: write checkstack.dev/v1",
      ],
    ] as const) {
      it(`rejects a new object written with ${name}`, async () => {
        const world = buildWorld();
        const result = await sync({ world, files: { "a.yaml": content } });
        expect(result.errors).toBe(1);
        expect(world.applied).toEqual([]);
        const [row] = await rows();
        expect(row?.status).toBe("error");
        expect(row?.errorMessage).toContain(fix);
      });
    }

    it("continues a detached object declared again the old way, also after the provider is added again", async () => {
      const world = buildWorld();
      await sync({ world, files: { "a.yaml": systemYaml({ name: "shop" }) } });
      await markAsExisting();
      const id = (await rowOf("System"))!.entityId;

      // What deleteProvider does.
      await detachObjects({ db: testDb.db, rows: await rows() });
      await testDb.db.delete(schema.providers).where(eq(schema.providers.id, "p"));
      await addProvider("p2");

      const result = await sync({
        world,
        providerId: "p2",
        files: { "a.yaml": systemYaml({ name: "shop", apiVersion: OLD }) },
      });
      expect(result.errors).toBe(0);
      const row = await rowOf("System");
      expect(row?.entityId).toBe(id);
      expect(row?.deprecatedSpellingAllowed).toBe(true);
      expect(row?.warnings).toHaveLength(1);
    });
  });
});
