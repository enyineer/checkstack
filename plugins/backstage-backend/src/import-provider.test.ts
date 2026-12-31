import { describe, expect, it } from "bun:test";
import type { Logger } from "@checkstack/common";
import { BACKSTAGE_IMPORT_PROVIDER_TYPE_ID, foldBackstageEntityName } from "@checkstack/backstage-common";

import { topLevelSecretFields } from "@checkstack/common";
import {
  createBackstageImportProviderType,
  readBackstageCatalogReport,
  readBackstageUserKeys,
} from "./import-provider";

const logger: Logger = {
  debug: () => {},
  info: () => {},
  warn: () => {},
  error: () => {},
};

function catalogResponse(entities: unknown[]): Response {
  return new Response(JSON.stringify(entities), {
    status: 200,
    headers: { "content-type": "application/json" },
  });
}

const IMPORTED = {
  apiVersion: "backstage.io/v1alpha1",
  kind: "Component",
  metadata: {
    name: "payments-api",
    namespace: "default",
    title: "Payments API",
    annotations: { "checkstack.dev/import": "true" },
  },
};

const NOT_IMPORTED = {
  apiVersion: "backstage.io/v1alpha1",
  kind: "Component",
  metadata: { name: "search", namespace: "default" },
};

describe("backstage import provider type", () => {
  it("is a GitOps provider type with the frozen secret field", () => {
    const type = createBackstageImportProviderType();
    expect(type.id).toBe("import");
    expect(BACKSTAGE_IMPORT_PROVIDER_TYPE_ID).toBe("backstage.import");
    expect(type.label).toBe("Backstage");
    expect(topLevelSecretFields({ schema: type.configForm.schema, label: "test" })).toEqual(["authToken"]);
  });

  it("reads the catalog and emits a System manifest per allow-listed entity", async () => {
    const type = createBackstageImportProviderType();
    let requested = "";
    let authHeader: string | undefined;
    const { files, unread } = await type.scraper.discoverFiles({
      target: "https://backstage.example.com/",
      pathPattern: "catalog",
      authToken: "svc-token",
      config: { namespaces: ["default"], kinds: ["component"] },
      logger,
      fetch: async (input, init) => {
        requested = String(input);
        authHeader = new Headers(init?.headers).get("Authorization") ?? undefined;
        return catalogResponse([IMPORTED, NOT_IMPORTED]);
      },
    });
    expect(requested).toBe("https://backstage.example.com/api/catalog/entities");
    expect(authHeader).toBe("Bearer svc-token");
    expect(unread).toEqual([]);
    expect(files).toHaveLength(1);
    expect(files[0]?.repository).toBe("backstage.example.com");
    expect(files[0]?.filePath).toBe("component:default/payments-api");
    const manifest = JSON.parse(files[0]?.content ?? "{}") as { kind: string };
    expect(manifest.kind).toBe("System");
  });

  it("fails loudly when the catalog read fails", async () => {
    const type = createBackstageImportProviderType();
    await expect(
      type.scraper.discoverFiles({
        target: "https://backstage.example.com",
        pathPattern: "catalog",
        config: { namespaces: ["default"], kinds: ["component"] },
        logger,
        fetch: async () => new Response("nope", { status: 500 }),
      }),
    ).rejects.toThrow(/HTTP 500/);
  });

  const discover = (body: unknown) =>
    createBackstageImportProviderType().scraper.discoverFiles({
      target: "https://backstage.example.com",
      pathPattern: "catalog",
      config: { namespaces: ["default"], kinds: ["component"] },
      logger,
      fetch: async () => new Response(JSON.stringify(body), { status: 200 }),
    });

  it("fails the read when the answer is not a catalog, so nothing looks removed", async () => {
    await expect(discover({ error: "unavailable" })).rejects.toThrow("list of entities");
  });

  it("fails the report of links and owners when an entity cannot be read", async () => {
    await expect(
      readBackstageCatalogReport({
        target: "https://backstage.example.com",
        fetchFn: async () => Response.json([IMPORTED, { kind: "Component" }]),
      }),
    ).rejects.toThrow("cannot be read");
  });

  it("keeps an entity whose texts are too long or no texts", async () => {
    const { files } = await discover([
      {
        ...IMPORTED,
        metadata: {
          ...IMPORTED.metadata,
          title: "t".repeat(501),
          description: "d".repeat(2001),
          annotations: { ...IMPORTED.metadata.annotations, count: 3 },
        },
        spec: { owner: { not: "text" } },
      },
    ]);
    expect(files).toHaveLength(1);
    const { metadata } = JSON.parse(files[0]!.content);
    expect(metadata.title).toHaveLength(200);
    expect(metadata.description).toHaveLength(2000);
  });

  it("keeps the identity GitOps knows an entity by, also with capitals", async () => {
    const { files: [file] } = await discover([
      { ...IMPORTED, metadata: { ...IMPORTED.metadata, name: "PaymentsAPI" } },
    ]);
    expect(file!.filePath).toBe("component:default/PaymentsAPI");
    expect(JSON.parse(file!.content).metadata.name).toBe(
      foldBackstageEntityName({ sourceRef: "backstage:default/component/PaymentsAPI" }),
    );
  });

  it("reads people, links, owners and groups under the refs Backstage sends", async () => {
    const catalog = [
      { ...IMPORTED, metadata: { ...IMPORTED.metadata, name: "PaymentsAPI", annotations: { "checkstack.dev/system-id": "s1" } }, spec: { owner: "Payments" } },
      { kind: "Group", metadata: { name: "Payments" } },
      { kind: "User", metadata: { name: "JaneDoe" } },
    ];
    const args = {
      target: "https://backstage.example.com",
      fetchFn: async () => new Response(JSON.stringify(catalog), { status: 200 }),
    };
    expect(await readBackstageUserKeys({ ...args, key: "metadata.name" })).toEqual([
      { userRef: "user:default/janedoe", key: "JaneDoe" },
    ]);
    const report = await readBackstageCatalogReport(args);
    expect(report.annotated.map((link) => link.entityRef)).toEqual(["component:default/paymentsapi"]);
    expect([...report.groupRefs]).toEqual(["group:default/payments"]);
    expect(report.owners.get("component:default/paymentsapi")).toEqual({
      owner: "Payments",
      namespace: "default",
    });
  });

  describe("a catalog that cannot be read completely", () => {
    const type = createBackstageImportProviderType();
    const read = {
      target: "https://backstage.example.com",
      pathPattern: "catalog",
      config: { namespaces: ["default"], kinds: ["component"] },
      logger,
    };
    // A name longer than Backstage allows breaks the schema of the whole entity.
    const longName = (name: string) => name.padEnd(300, "x");
    const broken = (name: string, imported: unknown) => ({
      ...IMPORTED,
      metadata: { name: longName(name), annotations: { "checkstack.dev/import": imported } },
    });

    it("reports an entity marked for import that breaks the schema, and only that", async () => {
      const { files, unread } = await type.scraper.discoverFiles({
        ...read,
        fetch: async () =>
          catalogResponse([IMPORTED, broken("orders", "true"), broken("other", "false"), 7]),
      });
      expect(files).toHaveLength(1);
      expect(unread).toMatchObject([
        { repository: "backstage.example.com", filePath: `component:default/${longName("orders")}` },
      ]);
    });

    it("previews no removals meanwhile", async () => {
      const plan = await type.preview?.({
        ...read,
        managedEntities: [{ name: "gone", isUnchanged: () => true }],
        fetch: async () => catalogResponse([broken("orders", true)]),
      });
      expect(plan).toMatchObject({
        orphan: [],
        summary: expect.stringContaining("nothing removed"),
      });
    });
  });

  it("previews the import as a readable create/update/orphan plan", async () => {
    const type = createBackstageImportProviderType();
    const plan = (await type.preview?.({
      target: "https://backstage.example.com/",
      pathPattern: "catalog",
      authToken: "svc-token",
      config: { namespaces: ["default"], kinds: ["component"] },
      managedEntities: [],
      logger,
      fetch: async () => catalogResponse([IMPORTED, NOT_IMPORTED]),
    })) as { create: unknown[]; update: unknown[]; orphan: string[]; summary: string };
    expect(plan.create).toHaveLength(1);
    expect(plan.update).toHaveLength(0);
    expect(plan.orphan).toEqual([]);
    expect(plan.summary).toBe("1 new, 0 changed, 0 no longer in Backstage");
    expect(plan.create[0]).toMatchObject({
      entityRef: "component:default/payments-api",
      sourceUrl: "https://backstage.example.com/catalog/default/component/payments-api",
    });
  });

  it("reports an entity Checkstack already manages as an update", async () => {
    const type = createBackstageImportProviderType();
    const plan = (await type.preview?.({
      target: "https://backstage.example.com",
      pathPattern: "catalog",
      config: { namespaces: ["default"], kinds: ["component"] },
      managedEntities: [
        {
          name: foldBackstageEntityName({ sourceRef: "backstage:default/component/payments-api" }),
          isUnchanged: () => false,
        },
      ],
      logger,
      fetch: async () => catalogResponse([IMPORTED]),
    })) as { create: unknown[]; update: unknown[]; orphan: string[] };
    expect(plan.create).toHaveLength(0);
    expect(plan.update).toHaveLength(1);
  });

  it("builds the deep link from the configured Backstage base URL", () => {
    const type = createBackstageImportProviderType();
    expect(
      type.sourceUrl?.({
        baseUrl: null,
        target: "https://backstage.example.com/",
        config: {},
        repository: "backstage.example.com",
        filePath: "component:default/payments-api",
      }),
    ).toBe("https://backstage.example.com/catalog/default/component/payments-api");
    expect(
      type.sourceUrl?.({
        baseUrl: null,
        target: "https://backstage.example.com",
        config: {},
        repository: "backstage.example.com",
        filePath: "not-an-entity-ref",
      }),
    ).toBeNull();
  });
});
