import { describe, it, expect, mock } from "bun:test";
import { foreignResourceType } from "@checkstack/common";
import { z } from "zod";
import { CHECKSTACK_API_VERSION } from "@checkstack/gitops-common";
import { createEntityKindRegistry } from "../kind-registry";
import { testDeleteProcedure } from "../test-delete-procedure";

/**
 * Tests that the `detectOrphans` logic in the reconciler properly invokes
 * the kind's `delete()` reconciler before removing provenance entries.
 *
 * These tests verify the delete wiring in isolation by directly testing
 * the kind registry's delete behavior, which the reconciler calls.
 */

describe("Kind delete reconciler wiring", () => {
  it("calls the registered delete function when available", async () => {
    const deleteHandler = mock(async (_params: { entityName: string; entityId?: string }) => {});
    const registry = createEntityKindRegistry();

    registry.register({
      apiVersion: CHECKSTACK_API_VERSION,
      kind: "System", label: "System",
      specSchema: z.object({ description: z.string().optional() }),
      reconcile: async () => ({ entityId: "test-id" }),
      delete: deleteHandler,
      deleteProcedure: testDeleteProcedure(),
    });

    const kindDef = registry.getKind({
      apiVersion: CHECKSTACK_API_VERSION,
      kind: "System",
    });

    expect(kindDef?.delete).toBeDefined();

    await kindDef!.delete!({
      entityName: "payment-service",
      entityId: "sys-123",
      context: {
        logger: {
          debug: () => {},
          info: () => {},
          warn: () => {},
          error: () => {},
        },
        resolveEntityRef: async () => undefined,
        resolveSecretsBySchema: async <T>(params: { value: T }): Promise<{ resolved: T; warnings: string[] }> =>
          ({ resolved: params.value, warnings: [] }),
      },
    });

    expect(deleteHandler).toHaveBeenCalledTimes(1);
    expect(deleteHandler).toHaveBeenCalledWith({
      entityName: "payment-service",
      entityId: "sys-123",
      context: expect.objectContaining({
        logger: expect.any(Object),
      }),
    });
  });

  it("handles kinds with no delete handler gracefully", () => {
    const registry = createEntityKindRegistry();

    registry.register({
      apiVersion: CHECKSTACK_API_VERSION,
      kind: "ReadOnlyKind", label: "ReadOnlyKind",
      specSchema: z.object({}),
      reconcile: async () => ({ entityId: "test-id" }),
      // No delete handler
    });

    const kindDef = registry.getKind({
      apiVersion: CHECKSTACK_API_VERSION,
      kind: "ReadOnlyKind",
    });

    expect(kindDef).toBeDefined();
    expect(kindDef?.delete).toBeUndefined();
  });

  it("propagates errors from the delete handler", async () => {
    const registry = createEntityKindRegistry();

    registry.register({
      apiVersion: CHECKSTACK_API_VERSION,
      kind: "FailingKind", label: "FailingKind",
      specSchema: z.object({}),
      reconcile: async () => ({ entityId: "test-id" }),
      deleteProcedure: testDeleteProcedure(),
      delete: async () => {
        throw new Error("DB connection failed");
      },
    });

    const kindDef = registry.getKind({
      apiVersion: CHECKSTACK_API_VERSION,
      kind: "FailingKind",
    });

    await expect(
      kindDef!.delete!({
        entityName: "broken-entity",
        entityId: "broken-id",
        context: {
          logger: {
            debug: () => {},
            info: () => {},
            warn: () => {},
            error: () => {},
          },
          resolveEntityRef: async () => undefined,
          resolveSecretsBySchema: async <T>(params: { value: T }): Promise<{ resolved: T; warnings: string[] }> =>
            ({ resolved: params.value, warnings: [] }),
        },
      }),
    ).rejects.toThrow("DB connection failed");
  });

  it("returns undefined for unknown kind lookups (delete not called)", () => {
    const registry = createEntityKindRegistry();

    const kindDef = registry.getKind({
      apiVersion: CHECKSTACK_API_VERSION,
      kind: "NonExistent",
    });

    expect(kindDef).toBeUndefined();
  });
});

describe("a GitOps delete releases the team grants the API delete releases (N4)", () => {
  const context = {
    logger: { debug: () => {}, info: () => {}, warn: () => {}, error: () => {} },
    resolveEntityRef: async () => undefined,
    resolveSecretsBySchema: async <T>(params: { value: T }): Promise<{ resolved: T; warnings: string[] }> =>
      ({ resolved: params.value, warnings: [] }),
  };
  const widgetType = foreignResourceType({ qualified: "widgets.widget" });

  const setup = ({
    deletes,
    failDelete = false,
  }: {
    deletes?: Parameters<typeof testDeleteProcedure>[0];
    failDelete?: boolean;
  }) => {
    const order: string[] = [];
    const registry = createEntityKindRegistry();
    registry.register({
      apiVersion: CHECKSTACK_API_VERSION,
      kind: "Widget", label: "Widget",
      specSchema: z.object({}),
      reconcile: async () => ({ entityId: "w-1" }),
      deleteProcedure: testDeleteProcedure(deletes),
      delete: async ({ entityId }) => {
        if (failDelete) throw new Error("delete failed");
        order.push(`delete:${entityId}`);
      },
    });
    const auth = {
      deleteObjectRelations: mock(async ({ objectType, objectId }: { objectType: string; objectId: string }) => {
        order.push(`release:${objectType}:${objectId}`);
      }),
    };
    const kind = registry.getKind({ apiVersion: CHECKSTACK_API_VERSION, kind: "Widget" });
    if (!kind?.delete) throw new Error("kind not deletable");
    return { registry, auth, order, deleteWidget: kind.delete };
  };

  it("releases the deleted object's grants after the delete (idParam)", async () => {
    const { registry, auth, order, deleteWidget } = setup({
      deletes: { deletes: { resourceType: widgetType, idParam: "id" } },
    });
    registry.bindGrantReleaser(auth);
    await deleteWidget({ entityName: "w", entityId: "w-1", context });
    expect(order).toEqual(["delete:w-1", "release:widgets.widget:w-1"]);
  });

  it("releases for a nested idParam and a resultsKey declaration too", async () => {
    for (const declared of [
      { resourceType: widgetType, idParam: "params.widgetId" },
      { resourceType: widgetType, resultsKey: "results" },
    ] as const) {
      const { registry, auth, order, deleteWidget } = setup({ deletes: { deletes: declared } });
      registry.bindGrantReleaser(auth);
      await deleteWidget({ entityName: "w", entityId: "w-2", context });
      expect(order).toEqual(["delete:w-2", "release:widgets.widget:w-2"]);
    }
  });

  it("fails closed before deleting when no releaser is bound", async () => {
    const { order, deleteWidget } = setup({
      deletes: { deletes: { resourceType: widgetType, idParam: "id" } },
    });
    await expect(deleteWidget({ entityName: "w", entityId: "w-1", context })).rejects.toThrow(
      "team grant release is not bound",
    );
    expect(order).toEqual([]);
  });

  it("releases nothing when the delete fails", async () => {
    const { registry, auth, order, deleteWidget } = setup({
      deletes: { deletes: { resourceType: widgetType, idParam: "id" } },
      failDelete: true,
    });
    registry.bindGrantReleaser(auth);
    await expect(deleteWidget({ entityName: "w", entityId: "w-1", context })).rejects.toThrow("delete failed");
    expect(order).toEqual([]);
  });

  it("runs only the delete when the API delete declares no grants", async () => {
    const { auth, order, deleteWidget } = setup({});
    await deleteWidget({ entityName: "w", entityId: "w-1", context });
    expect(order).toEqual(["delete:w-1"]);
    expect(auth.deleteObjectRelations).not.toHaveBeenCalled();
  });

  it("a kind cannot declare a delete without its API delete procedure", () => {
    const registry = createEntityKindRegistry();
    // @ts-expect-error a delete needs `deleteProcedure` (the declared grant release)
    registry.register({
      apiVersion: CHECKSTACK_API_VERSION,
      kind: "Unreleased",
      specSchema: z.object({}),
      reconcile: async () => ({ entityId: "x" }),
      delete: async () => {},
    });
  });
});
