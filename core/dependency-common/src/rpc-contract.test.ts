import { describe, expect, test } from "bun:test";
import type { ProcedureMetadata } from "@checkstack/common";
import { catalogResourceTypes } from "@checkstack/catalog-common";
import { dependencyContract } from "./rpc-contract";
import { dependencyAccess, dependencyResourceTypes } from "./access";

/**
 * Reads the oRPC meta block from a contract procedure.
 *
 * oRPC bakes metadata into the `["~orpc"].meta` property at build time;
 * `autoAuthMiddleware` reads the same path at runtime to enforce access rules.
 * These tests assert that each procedure carries the expected `instanceAccess`
 * config so the middleware will apply the correct scoping strategy.
 */
function metaFor(procName: keyof typeof dependencyContract): ProcedureMetadata {
  const procedure = dependencyContract[procName] as unknown as Record<
    string,
    unknown
  >;
  const orpc = procedure["~orpc"] as { meta?: ProcedureMetadata } | undefined;
  if (!orpc?.meta) throw new Error(`${String(procName)} has no meta`);
  return orpc.meta;
}

describe("dependencyContract instanceAccess wiring", () => {
  // -------------------------------------------------------------------------
  // getBulkWarnings — bulk record endpoint; keys ARE systemIds
  // -------------------------------------------------------------------------
  describe("getBulkWarnings", () => {
    test("is a record-keyed read on warnings, authorized on catalog.system", () => {
      const meta = metaFor("getBulkWarnings");
      expect(meta.instanceAccess).toEqual({
        by: "parentRecord",
        type: catalogResourceTypes.system,
        action: "read",
        key: "warnings",
      });
    });
  });

  // -------------------------------------------------------------------------
  // getWarningsForSystem — single-system endpoint, input has systemId
  // -------------------------------------------------------------------------
  describe("getWarningsForSystem", () => {
    test("authorizes the systemId on catalog.system (parent read), never the dependency type", () => {
      const meta = metaFor("getWarningsForSystem");
      expect(meta.instanceAccess).toEqual({
        by: "parent",
        type: catalogResourceTypes.system,
        action: "read",
        idParam: "systemId",
      });
    });
  });

  // -------------------------------------------------------------------------
  // listSystemDependencies — already wired; regression guard
  // -------------------------------------------------------------------------
  describe("listSystemDependencies (keyed by a system id: parent on catalog.system)", () => {
    test("authorizes the systemId on catalog.system (parent read), never the dependency type", () => {
      const meta = metaFor("listSystemDependencies");
      expect(meta.instanceAccess).toEqual({
        by: "parent",
        type: catalogResourceTypes.system,
        action: "read",
        idParam: "systemId",
      });
    });
  });

  // -------------------------------------------------------------------------
  // listDependencies - the global topology map. Same data and the same rule as
  // the per-system lists ("View dependencies"), so a guest holding the rule may
  // open it; the handler narrows edges to systems the caller can read.
  // -------------------------------------------------------------------------
  describe("listDependencies (the map, one capability with the per-system list)", () => {
    test("is deliberately unscoped (handler narrows edges to readable systems)", () => {
      const meta = metaFor("listDependencies");
      expect(meta.instanceAccess).toEqual({ by: "global" });
    });

    test("is public and needs dependency.read, like the per-system list", () => {
      const meta = metaFor("listDependencies");
      expect(meta.userType).toBe("public");
      expect(meta.access?.map((rule) => rule.id)).toEqual([
        dependencyAccess.dependency.read.id,
      ]);
    });

    test("per-user node positions stay signed-in only", () => {
      expect(metaFor("getNodePositions").userType).toBe("user");
      expect(metaFor("saveNodePositions").userType).toBe("user");
    });
  });

  // -------------------------------------------------------------------------
  // createDependency parent-scopes on the SOURCE system (the edge has no id yet;
  // the handler additionally requires MANAGE on the TARGET). update / delete
  // authorize the edge by its OWN id: it inherits through BOTH systems, so a
  // team needs the Editor role on the source AND the target.
  // -------------------------------------------------------------------------
  describe("createDependency parent-scopes on the source system", () => {
    test("carries a parent catalog.system manage gate on 'sourceSystemId'", () => {
      const meta = metaFor("createDependency");
      expect(meta.instanceAccess).toEqual({
        by: "parent",
        type: catalogResourceTypes.system,
        action: "manage",
        idParam: "sourceSystemId",
      });
    });
  });

  describe("updateDependency / deleteDependency authorize the edge by its id", () => {
    test("updateDependency authorizes on the 'id' input", () => {
      expect(metaFor("updateDependency").instanceAccess).toEqual({
        by: "id",
        idParam: "id",
      });
    });
    test("deleteDependency authorizes on the 'id' input", () => {
      expect(metaFor("deleteDependency").instanceAccess).toEqual({
        by: "id",
        idParam: "id",
      });
    });
    test("the edge resource type is the access rule's keyed type", () => {
      expect(String(dependencyResourceTypes.dependency)).toBe(
        "dependency.dependency",
      );
    });
  });
});

describe("dependencyContract input bounds and names", () => {
  function inputFor(procName: keyof typeof dependencyContract) {
    const procedure = dependencyContract[procName] as unknown as Record<
      string,
      unknown
    >;
    const orpc = procedure["~orpc"] as {
      inputSchema?: { safeParse: (v: unknown) => { success: boolean } };
    };
    if (!orpc.inputSchema) throw new Error(`${String(procName)} has no input`);
    return orpc.inputSchema;
  }

  test("getBulkWarnings caps systemIds at 500", () => {
    const schema = inputFor("getBulkWarnings");
    expect(
      schema.safeParse({
        systemIds: Array.from({ length: 501 }, (_, i) => `s${i}`),
      }).success,
    ).toBe(false);
    expect(schema.safeParse({ systemIds: ["s1"] }).success).toBe(true);
  });

  test("createDependency bounds label and scope cells", () => {
    const schema = inputFor("createDependency");
    const base = {
      sourceSystemId: "a",
      targetSystemId: "b",
      impactType: "degraded",
    };
    expect(schema.safeParse({ ...base, label: "l".repeat(501) }).success).toBe(
      false,
    );
    expect(
      schema.safeParse({
        ...base,
        healthCheckRules: Array.from({ length: 101 }, () => ({
          overrideImpactType: "degraded",
        })),
      }).success,
    ).toBe(false);
    expect(schema.safeParse(base).success).toBe(true);
  });

  test("saveNodePositions rejects non-finite coordinates", () => {
    const schema = inputFor("saveNodePositions");
    expect(
      schema.safeParse({ positions: [{ systemId: "a", x: Infinity, y: 0 }] })
        .success,
    ).toBe(false);
    expect(
      schema.safeParse({ positions: [{ systemId: "a", x: 1, y: 2 }] }).success,
    ).toBe(true);
  });

  test("list reads are named list*", () => {
    const keys = Object.keys(dependencyContract);
    expect(keys).toContain("listDependencies");
    expect(keys).toContain("listSystemDependencies");
    expect(keys).not.toContain("getAllDependencies");
    expect(keys).not.toContain("getDependencies");
    expect(keys).not.toContain("getWarnings");
  });
});
