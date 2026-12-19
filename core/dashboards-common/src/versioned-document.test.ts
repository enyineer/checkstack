import { describe, expect, it } from "bun:test";
import { migrationChain } from "@checkstack/common";
import {
  assertDocumentVersioning,
  documentVersionOf,
  migrateStoredDocument,
  stampDocumentVersion,
} from "./versioned-document";
import {
  defineDashboardDataSourceSpec,
  defineDashboardWidgetSpec,
} from "./building-blocks";
import { z } from "zod";

const chain = migrationChain<Record<string, unknown>>()
  .step({
    fromVersion: 1,
    toVersion: 2,
    description: "rename metric to metricName",
    migrate: ({ metric, ...rest }) => ({ ...rest, metricName: metric }),
  })
  .step({
    fromVersion: 2,
    toVersion: 3,
    description: "default the unit",
    migrate: (doc) => ({ unit: "ms", ...doc }),
  });

describe("stored dashboard documents", () => {
  it("reads an unstamped document as version 1", () => {
    expect(documentVersionOf({ document: { metric: "x" } })).toBe(1);
    expect(documentVersionOf({ document: { $v: "2" } })).toBe(1);
    expect(
      documentVersionOf({
        document: stampDocumentVersion({ document: {}, version: 4 }),
      }),
    ).toBe(4);
  });

  it("migrates an old document forward and strips the stamp", () => {
    const migrated = migrateStoredDocument({
      document: { metric: "latency" },
      versioning: { version: 3, migrations: chain },
    });
    expect(migrated).toEqual({ metricName: "latency", unit: "ms" });
  });

  it("only runs the steps after the stored version", () => {
    const migrated = migrateStoredDocument({
      document: { $v: 2, metricName: "latency" },
      versioning: { version: 3, migrations: chain },
    });
    expect(migrated).toEqual({ metricName: "latency", unit: "ms" });
  });

  it("leaves a current or newer document alone (rollback keeps data)", () => {
    expect(
      migrateStoredDocument({
        document: { $v: 5, keep: true },
        versioning: { version: 3, migrations: chain },
      }),
    ).toEqual({ keep: true });
  });

  it("rejects a version above 1 without a complete chain", () => {
    expect(() =>
      assertDocumentVersioning({ versioning: { version: 2 }, what: "x" }),
    ).toThrow(/x: Migration chain incomplete/);
    expect(() =>
      defineDashboardDataSourceSpec({
        pluginMetadata: { pluginId: "demo" },
        id: "src",
        queryVersion: 2,
        label: "L",
        description: "D",
        produces: [],
        querySchema: z.object({}),
        requiredFields: [],
        requiredCapabilities: [],
        ai: { useFor: "", howToFill: "", exampleQuery: {}, visualizations: [] },
      }),
    ).toThrow(/demo.src query/);
  });
});

describe("defineDashboardWidgetSpec", () => {
  it("qualifies the id with the plugin id", () => {
    const spec = defineDashboardWidgetSpec({
      pluginMetadata: { pluginId: "demo" },
      id: "dashboard.cards",
      title: "T",
      description: "D",
      defaultSize: { w: 1, h: 1 },
    });
    expect(spec.widgetId).toBe("demo.dashboard.cards");
  });
});
