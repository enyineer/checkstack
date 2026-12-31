import { describe, expect, it } from "bun:test";

import { PaginationInput } from "@checkstack/common";

import {
  readImportedLinksFromProvenance,
  reportAllProviderLinks,
  reportProviderLinks,
  type AnnotationReporterPort,
  type ProvenancePage,
} from "./reporter";

/**
 * The annotation-link reporter: it reads the catalog's annotated entities and
 * the import-created links, and stores both through the same write path
 * `reportEntityLink` uses (canonical refs, one store). Regression: before the
 * fix nothing reported a link, so the store stayed empty and every annotated
 * component rendered "not linked".
 */
function port(overrides: Partial<AnnotationReporterPort> = {}): {
  port: AnnotationReporterPort;
  annotations: Array<{ entityRef: string; systemId: string; location: string; providerId: string }>;
  imported: Array<{ entityRef: string; systemId: string; location: string }>;
  declared: Array<{ entityRef: string; systemId: string }>;
} {
  const annotations: Array<{ entityRef: string; systemId: string; location: string; providerId: string }> = [];
  const imported: Array<{ entityRef: string; systemId: string; location: string }> = [];
  const declared: Array<{ entityRef: string; systemId: string }> = [];
  const base: AnnotationReporterPort = {
    async readCatalog() {
      return {
        annotated: [
          {
            entityRef: "component:default/Payments-API",
            systemId: "sys_1",
            location: "url:https://github.com/acme/payments/catalog-info.yaml",
          },
        ],
        owners: new Map(),
        groupRefs: new Set(),
      };
    },
    async upsertAnnotationLink(link) {
      annotations.push(link);
    },
    async removeUndeclaredLinks(args) {
      declared.push(...args.declared);
      return 2;
    },
    async assignOwners() {
      return 1;
    },
    async readImportedLinks() {
      return [{ entityRef: "component:default/ledger", systemId: "sys_2", location: "import:backstage" }];
    },
    async upsertImportedLink(link) {
      imported.push(link);
    },
    ...overrides,
  };
  return { port: base, annotations, imported, declared };
}

describe("reportProviderLinks", () => {
  it("stores the annotation and the imported links and reports the counts", async () => {
    const { port: p, annotations, imported } = port();
    const report = await reportProviderLinks({ port: p, providerId: "prov-1" });

    expect(report).toEqual({ annotation: 1, removed: 2, imported: 1, owned: 1 });
    expect(annotations).toEqual([
      {
        entityRef: "component:default/payments-api",
        systemId: "sys_1",
        location: "url:https://github.com/acme/payments/catalog-info.yaml",
        providerId: "prov-1",
      },
    ]);
    expect(imported).toEqual([
      { entityRef: "component:default/ledger", systemId: "sys_2", location: "import:backstage" },
    ]);
  });

  it("names every declared link under its stored ref, so only withdrawn ones are dropped", async () => {
    const { port: p, declared } = port();
    await reportProviderLinks({ port: p, providerId: "prov-1" });
    expect(declared).toMatchObject([
      { entityRef: "component:default/payments-api", systemId: "sys_1" },
    ]);
  });

  it("drops nothing when the catalog cannot be read", async () => {
    const { port: p, annotations, declared } = port({
      readCatalog: async () => {
        throw new Error("Backstage catalog read failed");
      },
    });
    await expect(reportProviderLinks({ port: p, providerId: "prov-1" })).rejects.toThrow(
      "catalog read failed",
    );
    expect([...annotations, ...declared]).toEqual([]);
  });
});

describe("reportAllProviderLinks", () => {
  it("reports the providers after an unreachable one and then fails", async () => {
    const { port: p, annotations } = port();
    const readCatalog = p.readCatalog.bind(p);
    const lines: string[] = [];
    await expect(
      reportAllProviderLinks({
        port: {
          ...p,
          readCatalog: async (providerId) => {
            if (providerId === "down") throw new Error("connect ECONNREFUSED");
            return readCatalog(providerId);
          },
        },
        providerIds: ["down", "up"],
        log: (line) => lines.push(line),
      }),
    ).rejects.toThrow("provider down: connect ECONNREFUSED");
    expect(annotations.map((link) => link.providerId)).toEqual(["up"]);
    expect(lines).toHaveLength(1);
  });
});

/**
 * Regression: `readImportedLinks` used to call `gitops.listProvenance` with
 * `limit: 500` in a single request, but the shared pagination contract caps
 * `limit` at 100, so the call failed at runtime with a 400 and the post-sync
 * hook stored no imported link (the live run surfaced exactly this). The fake
 * below validates every input against the real `PaginationInput`, so a limit
 * above the cap fails the test.
 */
describe("readImportedLinksFromProvenance", () => {
  function fakeProvenance(rows: Array<{ namespace: string; kind: string; status: string; filePath: string; entityId: string; sourceUrl: string | null }>) {
    const calls: Array<{ limit: number; offset: number }> = [];
    return {
      calls,
      listProvenance: async (input: { providerId: string; limit: number; offset: number }): Promise<ProvenancePage> => {
        // Enforce the contract the real RPC enforces.
        PaginationInput.parse({ limit: input.limit, offset: input.offset });
        calls.push({ limit: input.limit, offset: input.offset });
        return {
          items: rows.slice(input.offset, input.offset + input.limit),
          total: rows.length,
        };
      },
    };
  }

  it("pages with the contract's maximum and never exceeds it", async () => {
    const rows = Array.from({ length: 150 }, (_unused, index) => ({
      namespace: "checkstack.dev",
      kind: "System",
      status: "synced",
      filePath: `component:default/svc-${index}`,
      entityId: `sys-${index}`,
      sourceUrl: `https://github.com/acme/repo/catalog-info.yaml`,
    }));
    const fake = fakeProvenance(rows);
    const links = await readImportedLinksFromProvenance({
      providerId: "prov-1",
      listProvenance: fake.listProvenance,
    });

    expect(links).toHaveLength(150);
    expect(fake.calls).toEqual([
      { limit: 100, offset: 0 },
      { limit: 100, offset: 100 },
    ]);
    for (const call of fake.calls) expect(call.limit).toBeLessThanOrEqual(100);
  });

  it("skips non-System rows and errored rows", async () => {
    const fake = fakeProvenance([
      { namespace: "checkstack.dev", kind: "System", status: "synced", filePath: "component:default/a", entityId: "sys-a", sourceUrl: null },
      { namespace: "checkstack.dev", kind: "HealthCheck", status: "synced", filePath: "component:default/b", entityId: "hc-b", sourceUrl: null },
      { namespace: "checkstack.dev", kind: "System", status: "error", filePath: "component:default/c", entityId: "sys-c", sourceUrl: null },
    ]);
    const links = await readImportedLinksFromProvenance({
      providerId: "prov-1",
      listProvenance: fake.listProvenance,
    });

    expect(links).toEqual([
      { entityRef: "component:default/a", systemId: "sys-a", location: "import:backstage" },
    ]);
  });
});
