import { describe, expect, it } from "bun:test";

import { reportProviderLinks, type AnnotationReporterPort } from "./reporter";

/**
 * The annotation-link reporter: it reads the catalog's annotated entities and
 * the import-created links, and stores both through the same write path
 * `reportEntityLink` uses (canonical refs, one store). Regression: before the
 * fix nothing reported a link, so the store stayed empty and every annotated
 * component rendered "not linked".
 */
function port(overrides: Partial<AnnotationReporterPort> = {}): {
  port: AnnotationReporterPort;
  annotations: Array<{ entityRef: string; systemId: string; location: string }>;
  imported: Array<{ entityRef: string; systemId: string; location: string }>;
} {
  const annotations: Array<{ entityRef: string; systemId: string; location: string }> = [];
  const imported: Array<{ entityRef: string; systemId: string; location: string }> = [];
  const base: AnnotationReporterPort = {
    async readAnnotatedEntities() {
      return [
        {
          entityRef: "component:default/payments-api",
          systemId: "sys_1",
          location: "url:https://github.com/acme/payments/catalog-info.yaml",
        },
      ];
    },
    async upsertAnnotationLink(link) {
      annotations.push(link);
    },
    async readImportedLinks() {
      return [{ entityRef: "component:default/ledger", systemId: "sys_2", location: "import:backstage" }];
    },
    async upsertImportedLink(link) {
      imported.push(link);
    },
    ...overrides,
  };
  return { port: base, annotations, imported };
}

describe("reportProviderLinks", () => {
  it("stores the annotation and the imported links and reports the counts", async () => {
    const { port: p, annotations, imported } = port();
    const report = await reportProviderLinks({ port: p, providerId: "prov-1" });

    expect(report).toEqual({ annotation: 1, imported: 1 });
    expect(annotations).toEqual([
      {
        entityRef: "component:default/payments-api",
        systemId: "sys_1",
        location: "url:https://github.com/acme/payments/catalog-info.yaml",
      },
    ]);
    expect(imported).toEqual([
      { entityRef: "component:default/ledger", systemId: "sys_2", location: "import:backstage" },
    ]);
  });
});
