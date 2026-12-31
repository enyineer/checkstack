import { describe, expect, it } from "bun:test";
import { z } from "zod";
import { CHECKSTACK_API_VERSION } from "@checkstack/gitops-common";
import { createEntityKindRegistry } from "../kind-registry";
import { reconcileProvider } from "./reconciler";

const YAML = `apiVersion: ${CHECKSTACK_API_VERSION}
kind: TestKind
metadata:
  name: warned-entity
spec: {}`;

describe("GitOps reconciler: kind warnings", () => {
  it("stores a warning a kind reports through context.addWarning on the provenance", async () => {
    const written: Array<Record<string, unknown>> = [];
    const chain = {
      select: () => chain,
      from: () => chain,
      where: async () => [],
      update: () => chain,
      set: (row: Record<string, unknown>) => {
        written.push(row);
        return chain;
      },
      insert: () => chain,
      values: (row: Record<string, unknown>) => {
        written.push(row);
        // Awaited directly, or upserted (the claim of a new name).
        return {
          onConflictDoUpdate: async () => [],
          then: (resolve: (rows: unknown[]) => unknown) => resolve([]),
        };
      },
      delete: () => chain,
      transaction: async (cb: (tx: unknown) => unknown) => cb(chain),
    };

    const kindRegistry = createEntityKindRegistry();
    kindRegistry.register({
      apiVersion: CHECKSTACK_API_VERSION,
      kind: "TestKind", label: "TestKind",
      specSchema: z.object({}),
      reconcile: async ({ context }) => {
        context.addWarning?.("Move the literal token to a secret reference.");
        return { entityId: "entity-1" };
      },
    });

    const noop = () => {};
    await reconcileProvider({
      providerId: "test-provider",
      providerType: "github",
      target: "test-target",
      pathPattern: "*.yaml",
      deletionPolicy: "orphan",
      db: chain as never,
      logger: { debug: noop, info: noop, warn: noop, error: noop } as never,
      kindRegistry,
      secretStore: { resolve: async () => {} } as never,
      scraper: {
        discoverFiles: async () => ({ unread: [], files: [
          { repository: "repo", filePath: "test.yaml", branch: "main", content: YAML },
        ] }),
      },
    });

    const withWarnings = written.find((row) => Array.isArray(row.warnings));
    expect(withWarnings?.warnings).toEqual([
      "Move the literal token to a secret reference.",
    ]);
  });
});
