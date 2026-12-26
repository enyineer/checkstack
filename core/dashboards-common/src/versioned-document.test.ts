import { describe, expect, it } from "bun:test";
import { migrationChain, Versioned } from "@checkstack/common";
import {
  documentVersionOf,
  migrateStoredDocument,
  stampDocumentVersion,
} from "./versioned-document";
import { defineDashboardWidgetSpec } from "./building-blocks";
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

const versioned = new Versioned({
  version: 3,
  schema: z.record(z.string(), z.unknown()),
  migrations: chain,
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
      versioned,
    });
    expect(migrated).toEqual({ metricName: "latency", unit: "ms" });
  });

  it("only runs the steps after the stored version", () => {
    const migrated = migrateStoredDocument({
      document: { $v: 2, metricName: "latency" },
      versioned,
    });
    expect(migrated).toEqual({ metricName: "latency", unit: "ms" });
  });

  it("leaves a current or newer document alone (rollback keeps data)", () => {
    expect(
      migrateStoredDocument({
        document: { $v: 5, keep: true },
        versioned,
      }),
    ).toEqual({ keep: true });
  });

  it("refuses an asynchronous step: the browser reads panels while it renders", () => {
    const asynchronous = new Versioned({
      version: 2,
      schema: z.record(z.string(), z.unknown()),
      migrations: migrationChain<Record<string, unknown>>().step({
        fromVersion: 1,
        toVersion: 2,
        description: "async",
        migrate: async (document) => document,
      }),
    });
    expect(() =>
      migrateStoredDocument({ document: {}, versioned: asynchronous }),
    ).toThrow(/must be synchronous/);
  });
});

describe("defineDashboardWidgetSpec", () => {
  it("qualifies the id with the plugin id", () => {
    const spec = defineDashboardWidgetSpec({
      plugin: { pluginId: "demo" },
      id: "dashboard.cards",
      label: "T",
      description: "D",
      defaultSize: { w: 1, h: 1 },
    });
    expect(spec.id).toBe("demo.dashboard.cards");
  });
});
