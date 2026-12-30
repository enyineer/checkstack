/**
 * What a sync does when it cannot read, understand or place everything, and how
 * it keeps track of objects it created, against real Postgres.
 *
 * Gated behind `CHECKSTACK_IT=1`; connection from `CHECKSTACK_IT_PG_URL`. Runs
 * in a freshly created, self-cleaning schema.
 */
import { afterAll, beforeAll, beforeEach, describe, expect, it } from "bun:test";
import { readFileSync } from "node:fs";
import { dirname, resolve } from "node:path";
import { fileURLToPath } from "node:url";
import { eq } from "drizzle-orm";
import { z } from "zod";
import { defineResource } from "@checkstack/common";
import type { DiscoveredFile, DiscoveryResult } from "@checkstack/gitops-backend-api";
import {
  CHECKSTACK_API_VERSION,
  entityRefSchema,
  gitProviderConfigForm,
} from "@checkstack/gitops-common";
import {
  callRouter,
  createMockLogger,
  isIntegrationEnabled,
  userPrincipal,
  withTestDb,
  type TestDb,
} from "@checkstack/test-utils-backend";
import { createEntityKindRegistry } from "../kind-registry";
import { createProviderTypeRegistry } from "../provider-types";
import { createGitOpsRouter } from "../router";
import * as schema from "../schema";
import { testDeleteProcedure } from "../test-delete-procedure";
import { createSyncWorker } from "./sync-worker";

const migrationsFolder = resolve(
  dirname(fileURLToPath(import.meta.url)),
  "..",
  "..",
  "drizzle",
);

const systems = defineResource({
  plugin: { pluginId: "catalog" },
  id: "system",
  label: "System",
  labelPlural: "Systems",
  levels: { read: { description: "View systems" }, manage: { description: "Edit" } },
});

const doc = (name: string, spec = "{}") =>
  `apiVersion: ${CHECKSTACK_API_VERSION}\nkind: System\nmetadata:\n  name: ${name}\nspec: ${spec}\n`;
const dependingOn = (name: string) =>
  `{ dependsOn: { apiVersion: ${CHECKSTACK_API_VERSION}, kind: System, name: ${name} } }`;

const file = (path: string, content: string): DiscoveredFile => {
  const [repository, filePath] = path.split(":");
  return { repository: repository!, filePath: filePath!, branch: "main", content };
};

/** The owning plugin's objects, and a Git host whose answer a test sets. */
function buildWorld() {
  const objects = new Map<string, { name: string; dependsOn?: string }>();
  const state = {
    objects,
    /** Fails the extension of the kind while set. */
    extensionFails: false,
    discovery: { files: [], unread: [] } as DiscoveryResult | Error,
    outcomes: [] as Array<string | null>,
  };
  const kindRegistry = createEntityKindRegistry();
  kindRegistry.register({
    apiVersion: CHECKSTACK_API_VERSION,
    kind: "System",
    label: "System",
    specSchema: z.object({ dependsOn: entityRefSchema.optional() }),
    readAccess: systems.rules.read,
    reconcile: async ({ entity, existingEntityId, context }) => {
      const ref = entity.spec.dependsOn;
      const dependsOn = ref
        ? await context.resolveEntityRef({
            apiVersion: ref.apiVersion,
            kind: ref.kind,
            entityName: ref.name,
          })
        : undefined;
      const id =
        existingEntityId && objects.has(existingEntityId)
          ? existingEntityId
          : crypto.randomUUID();
      objects.set(id, { name: entity.metadata.name, dependsOn });
      return { entityId: id };
    },
    deleteProcedure: testDeleteProcedure(),
    delete: async ({ entityId }) => {
      if (entityId) objects.delete(entityId);
    },
  });
  kindRegistry.registerKindExtension({
    apiVersion: CHECKSTACK_API_VERSION,
    kind: "System",
    namespace: "extra",
    specSchema: z.object({}).optional(),
    reconcile: async () => {
      if (state.extensionFails) throw new Error("the extension failed");
    },
  });
  const providerTypes = createProviderTypeRegistry();
  providerTypes.register({
    owner: { pluginId: "gitops-github" },
    type: {
      id: "github",
      label: "GitHub",
      icon: "GitBranch",
      sourceUrl: () => "https://git.example.com",
      configForm: gitProviderConfigForm({
        targetPlaceholder: "org",
    targetDescription: "The repository.",
        baseUrlPlaceholder: "https://git.example.com/api",
        baseUrlDescription: "a server of your own",
        tokenPlaceholder: "token",
    tokenDescription: "The token.",
      }),
      scraper: {
        discoverFiles: async () => {
          if (state.discovery instanceof Error) throw state.discovery;
          return state.discovery;
        },
      },
    },
  });
  return Object.assign(state, {
    kindRegistry,
    providerTypes,
    names: () => [...objects.values()].map(({ name }) => name).toSorted(),
    idOf: (name: string) => [...objects].find(([, object]) => object.name === name)?.[0],
  });
}

describe.skipIf(!isIntegrationEnabled())("GitOps sync (shared Postgres)", () => {
  let testDb: TestDb<typeof schema>;
  let world: ReturnType<typeof buildWorld>;
  const logger = createMockLogger();

  beforeAll(async () => {
    testDb = await withTestDb({ schema, migrationsFolder });
  });
  afterAll(async () => {
    await testDb?.dispose();
  });

  const addProvider = (id: string) =>
    testDb.db.insert(schema.providers).values({
      id,
      type: "gitops-github.github",
      target: "org",
      pathPattern: "**/*.yaml",
      deletionPolicy: "auto",
    });
  beforeEach(async () => {
    for (const table of ["provenance_events", "provenance", "detached_objects", "providers"]) {
      await testDb.pool.query(`DELETE FROM ${table}`);
    }
    await addProvider("prov-a");
    world = buildWorld();
  });

  const sync = async (discovery: Partial<DiscoveryResult> | Error, providerId = "prov-a") => {
    world.discovery =
      discovery instanceof Error ? discovery : { files: [], unread: [], ...discovery };
    const worker = createSyncWorker({
      db: testDb.db,
      logger,
      kindRegistry: world.kindRegistry,
      providerTypes: world.providerTypes,
      secretStore: { resolve: async () => "" },
      locks: {
        tryAcquireProvider: async () => ({ release: async () => {} }),
        withClaim: ({ fn }) => fn(),
      },
      onSyncOutcome: async ({ error }) => {
        world.outcomes.push(error);
      },
    });
    const data = { providerId };
    await worker.handler({
      data,
      job: { id: "job", data, timestamp: new Date(), dueAt: new Date() },
    });
    const [provider] = await testDb.db
      .select()
      .from(schema.providers)
      .where(eq(schema.providers.id, providerId));
    return provider?.lastSyncError ?? null;
  };
  const rowOf = async (name: string, providerId = "prov-a") => {
    const rows = await testDb.db
      .select()
      .from(schema.provenance)
      .where(eq(schema.provenance.entityName, name));
    return rows.find((row) => row.providerId === providerId);
  };
  const router = () =>
    createGitOpsRouter({
      database: testDb.db,
      queueManager: { getQueue: () => ({ cancelRecurring: async () => {} }) } as never,
      kindRegistry: world.kindRegistry,
      providerTypes: world.providerTypes,
      secretResolver: {} as never,
      logger,
    });

  const a = file("org/one:a.yaml", doc("a"));
  const b = file("org/two:b.yaml", doc("b"));

  describe("a source that cannot be read completely", () => {
    it("applies what it read, removes nothing and says what is missing", async () => {
      expect(await sync({ files: [a, b] })).toBeNull();
      const error = await sync({
        files: [a, file("org/one:c.yaml", doc("c"))],
        unread: [{ repository: "org/two", reason: "HTTP 502" }],
      });
      expect(world.names()).toEqual(["a", "b", "c"]);
      expect(error).toContain("org/two: HTTP 502");
      expect(error).toContain("Nothing is removed");
      expect(await rowOf("b")).toMatchObject({ status: "synced" });
      // Part of the source is unreachable: the sync counts as failing.
      expect(world.outcomes).toEqual([null, expect.stringContaining("HTTP 502")]);

      // Readable again, and really without the file: now it is removed.
      expect(await sync({ files: [a] })).toBeNull();
      expect(world.names()).toEqual(["a"]);
    });

    it("keeps the objects of a file that is no longer valid, and marks them", async () => {
      await sync({ files: [a, b] });
      const error = await sync({
        files: [a, file("org/two:b.yaml", `${doc("b")}  broken: [`)],
      });
      expect(world.names()).toEqual(["a", "b"]);
      expect(error).toContain("org/two/b.yaml");
      expect(await rowOf("b")).toMatchObject({
        status: "error",
        entityId: world.idOf("b"),
        errorMessage: expect.stringContaining("could not be understood"),
      });
      // An invalid manifest is not an unreachable source.
      expect(world.outcomes.at(-1)).toBeNull();

      await sync({ files: [a, b] });
      expect(await rowOf("b")).toMatchObject({ status: "synced", errorMessage: null });
    });

    it("is not held back by files that are not about Checkstack", async () => {
      const chart = file("org/one:chart.yaml", "name: {{ .Release.Name }}\nkind: Deployment");
      await sync({ files: [a, b, chart] });
      expect(await sync({ files: [a, chart] })).toBeNull();
      expect(world.names()).toEqual(["a"]);
    });

    it("stores why the whole source could not be read", async () => {
      await sync({ files: [a] });
      expect(await sync(new Error("401 Unauthorized"))).toContain("401 Unauthorized");
      expect(world.names()).toEqual(["a"]);
    });
  });

  it("applies everything outside a dependency cycle", async () => {
    await sync({
      files: [
        a,
        file("org/one:x.yaml", doc("x", dependingOn("y"))),
        file("org/one:y.yaml", doc("y", dependingOn("x"))),
      ],
    });
    expect(world.names()).toEqual(["a"]);
    expect(await rowOf("x")).toMatchObject({
      status: "error",
      errorMessage: expect.stringContaining("cycle"),
    });
    const [provider] = await testDb.db.select().from(schema.providers);
    expect(provider?.lastSyncError).toContain("cycle");
  });

  describe("plugins that are not installed", () => {
    const tagged = file("org/one:t.yaml", doc("t", "{ tags: { team: a } }"));

    it("shows a section as not applied and applies it once the plugin is there", async () => {
      await sync({ files: [tagged, a] });
      expect(world.names()).toEqual(["a", "t"]);
      expect((await rowOf("t"))?.warnings?.join()).toContain('"spec.tags" is not applied');

      const applied: unknown[] = [];
      world.kindRegistry.registerKindExtension({
        apiVersion: CHECKSTACK_API_VERSION,
        kind: "System",
        namespace: "tags",
        specSchema: z.object({ team: z.string() }).optional(),
        reconcile: async ({ extensionSpec }) => {
          applied.push(extensionSpec);
        },
      });
      await sync({ files: [tagged, a] });
      await sync({ files: [tagged, a] });
      expect(applied).toEqual([{ team: "a" }]);
      expect((await rowOf("t"))?.warnings).toEqual([]);
    });

    it("keeps the record of an object whose kind is gone, and deletes it later", async () => {
      await sync({ files: [a, b] });
      const installed = world.kindRegistry;
      world.kindRegistry = createEntityKindRegistry();
      const error = await sync({ files: [a] });
      expect(error).toContain("no installed plugin provides the kind System");
      const row = await rowOf("b");
      expect(row).toMatchObject({ status: "orphaned" });
      await expect(
        callRouter({ procedure: router().confirmOrphanDeletion, input: { provenanceId: row!.id } }),
      ).rejects.toThrow("no installed plugin");
      expect(await rowOf("b")).toBeDefined();

      world.kindRegistry = installed;
      await sync({ files: [a] });
      expect(await rowOf("b")).toBeUndefined();
      expect(world.names()).toEqual(["a"]);
    });
  });

  it("follows a file that was moved", async () => {
    await sync({ files: [a] });
    await sync({ files: [file("org/one:moved/a.yaml", doc("a"))] });
    expect(await rowOf("a")).toMatchObject({ filePath: "moved/a.yaml", status: "synced" });
  });

  it("dismisses orphans only", async () => {
    await sync({ files: [a] });
    const row = await rowOf("a");
    await expect(
      callRouter({ procedure: router().dismissOrphan, input: { provenanceId: row!.id } }),
    ).rejects.toThrow("orphaned");
    expect(await rowOf("a")).toBeDefined();
  });

  describe("one name in two files", () => {
    const copy = file("org/one:copy.yaml", doc("b", "{ }"));

    it("keeps following the file the object comes from, and names the other", async () => {
      await sync({ files: [b] });
      for (let run = 0; run < 2; run++) {
        const error = await sync({ files: [copy, b] });
        expect(error).toContain("org/one/copy.yaml");
        expect(error).toContain("org/two/b.yaml");
        expect(await rowOf("b")).toMatchObject({
          status: "synced",
          repository: "org/two",
          filePath: "b.yaml",
        });
      }
      expect(world.names()).toEqual(["b"]);
    });

    it("does not hand the object over while its own repository cannot be read", async () => {
      await sync({ files: [b] });
      await sync({ files: [copy], unread: [{ repository: "org/two", reason: "HTTP 502" }] });
      expect(await rowOf("b")).toMatchObject({ repository: "org/two" });
      // The original is really gone: the other file takes over the same object.
      const id = world.idOf("b");
      expect(await sync({ files: [copy] })).toBeNull();
      expect(await rowOf("b")).toMatchObject({ repository: "org/one", entityId: id });
    });
  });

  it("does not hand an object to a second file while its own file is broken", async () => {
    const owner = file("org/one:a.yaml", doc("a"));
    const duplicate = file("org/one:old/a.yaml", doc("a", "{ }"));
    const typo = file("org/one:a.yaml", `${doc("a")}  broken: [`);
    await sync({ files: [owner, duplicate] });
    const id = world.idOf("a");

    const error = await sync({ files: [typo, duplicate] });
    expect(error).toContain("org/one/old/a.yaml");
    expect(await rowOf("a")).toMatchObject({ filePath: "a.yaml", status: "error", entityId: id });
    await sync({
      files: [duplicate],
      unread: [{ repository: "org/one", filePath: "a.yaml", reason: "HTTP 502" }],
    });
    expect(await rowOf("a")).toMatchObject({ filePath: "a.yaml", entityId: id });

    await sync({ files: [owner, duplicate] });
    expect(await rowOf("a")).toMatchObject({ filePath: "a.yaml", status: "synced", entityId: id });
    // The owner is really gone (the file was moved): the other one continues.
    expect(await sync({ files: [duplicate] })).toBeNull();
    expect(await rowOf("a")).toMatchObject({ filePath: "old/a.yaml", entityId: id });
  });

  describe("references", () => {
    const child = file("org/one:child.yaml", doc("child", dependingOn("a")));
    const linkOfChild = () => world.objects.get(world.idOf("child")!)?.dependsOn;

    it("links an unchanged file again when its target has a new id", async () => {
      await sync({ files: [a, child] });
      const before = await rowOf("child");
      await sync({ files: [a, child] });
      expect((await rowOf("child"))?.lastSyncedAt).toEqual(before!.lastSyncedAt);

      await sync({ files: [child] });
      await sync({ files: [a, child] });
      expect(linkOfChild()).toBe(world.idOf("a"));
    });

    it("applies a row from before references were stored once more", async () => {
      await sync({ files: [a, child] });
      await testDb.db.update(schema.provenance).set({ resolvedRefs: null });
      world.objects.get(world.idOf("child")!)!.dependsOn = "stale";
      await sync({ files: [a, child] });
      expect(linkOfChild()).toBe(world.idOf("a"));
    });

    it("leaves such a row alone while a reference points at nothing GitOps applies", async () => {
      await testDb.db.update(schema.providers).set({ deletionPolicy: "orphan" });
      await sync({ files: [a, child] });
      await sync({ files: [child] });
      expect((await rowOf("a"))?.status).toBe("orphaned");
      const { lastSyncedAt } = (await rowOf("child"))!;
      await testDb.db.update(schema.provenance).set({ resolvedRefs: null });
      const link = linkOfChild();
      await sync({ files: [child] });
      expect(await rowOf("child")).toMatchObject({ status: "synced", lastSyncedAt });
      expect(linkOfChild()).toBe(link);
      // The target is back: now the references are recorded.
      await sync({ files: [a, child] });
      expect((await rowOf("child"))?.resolvedRefs).toEqual({ "System::a": world.idOf("a")! });
    });
  });

  it("continues with the same object after an extension failed", async () => {
    const extended = file("org/one:a.yaml", doc("a", "{ extra: {} }"));
    world.extensionFails = true;
    await sync({ files: [extended] });
    const id = world.idOf("a");
    expect(await rowOf("a")).toMatchObject({ status: "error", entityId: id });
    await sync({ files: [extended] });
    world.extensionFails = false;
    await sync({ files: [extended] });
    expect([...world.objects.keys()]).toEqual([id!]);
    expect(await rowOf("a")).toMatchObject({ status: "synced", entityId: id });
  });

  describe("objects that are no longer tracked", () => {
    it("are taken up again when their repository is added again", async () => {
      await sync({ files: [a, b] });
      const id = world.idOf("a");
      await callRouter({ procedure: router().deleteProvider, input: { id: "prov-a" } });
      expect(await rowOf("a")).toBeUndefined();

      await addProvider("prov-b");
      await sync({ files: [a, file("org/other:b.yaml", doc("b"))] }, "prov-b");
      expect(await rowOf("a", "prov-b")).toMatchObject({ status: "synced", entityId: id });
      // The same name in ANOTHER repository never takes over an object.
      expect(world.names()).toEqual(["a", "b", "b"]);
      const left = await testDb.db.select().from(schema.detachedObjects);
      expect(left.map(({ entityName }) => entityName)).toEqual(["b"]);
    });

    it("are taken up again when a kept file comes back, and created again when gone", async () => {
      await testDb.db.update(schema.providers).set({ deletionPolicy: "orphan" });
      await sync({ files: [a, b] });
      const id = world.idOf("a");
      await sync({});
      for (const name of ["a", "b"]) {
        const row = await rowOf(name);
        expect(row?.status).toBe("orphaned");
        await callRouter({
          procedure: router().dismissOrphan,
          input: { provenanceId: row!.id },
        });
      }
      world.objects.delete(world.idOf("b")!);
      await sync({ files: [a, b] });
      expect(world.names()).toEqual(["a", "b"]);
      expect(await rowOf("a")).toMatchObject({ entityId: id });
      expect(await rowOf("b")).toMatchObject({ entityId: world.idOf("b") });
    });
  });

  it("asks for the token again before it goes to another server", async () => {
    await testDb.db.update(schema.providers).set({ authToken: "encrypted" });
    const update = (config: Record<string, unknown>) =>
      callRouter({
        procedure: router().updateProvider,
        input: { id: "prov-a", config: { target: "org", pathPattern: "**/*.yaml", ...config } },
        as: userPrincipal({ rules: ["gitops.provider.manage"] }),
      });
    const stored = async () => {
      const [row] = await testDb.db.select().from(schema.providers);
      return { baseUrl: row?.baseUrl, authToken: row?.authToken };
    };
    await expect(update({ baseUrl: "https://elsewhere.test/api" })).rejects.toThrow();
    expect(await stored()).toEqual({ baseUrl: null, authToken: "encrypted" });
    await update({ target: "org/one" });
    expect(await stored()).toEqual({ baseUrl: null, authToken: "encrypted" });
  });

  it("stores provider types under the names 0.x replicas know", async () => {
    const stored = async () =>
      (await testDb.pool.query("SELECT type FROM providers")).rows as unknown;
    expect(await stored()).toEqual([{ type: "github" }]);
    // A row the qualified ids were already written to is converted back.
    await testDb.pool.query("UPDATE providers SET type = 'gitops-github.github'");
    const statements = readFileSync(
      resolve(migrationsFolder, "0009_narrow_sunspot.sql"),
      "utf8",
    ).split("--> statement-breakpoint");
    for (const statement of statements.filter((text) => text.includes("UPDATE"))) {
      await testDb.pool.query(statement);
    }
    expect(await stored()).toEqual([{ type: "github" }]);
    const [row] = await testDb.db.select().from(schema.providers);
    expect(row?.type).toBe("gitops-github.github");
  });
});
