import { describe, it, expect } from "bun:test";
import { z } from "zod";
import type { AnyContractRouter } from "@orpc/contract";
import { validateContractInstanceAccess } from "./plugin-loader";

/**
 * Unit tests for the boot-time instanceAccess validator. `instanceAccess` is a
 * discriminated union, so the TYPE system already guarantees one well-formed
 * mode per procedure; the validator checks what a type cannot: that every
 * input path a mode names exists in the procedure's input schema (the
 * middleware fails CLOSED on a missing path, so a typo would deny every call)
 * and that a `listFilter` procedure has exactly one access rule. We fake the
 * minimal contract shape it inspects.
 */

interface FakeProc {
  instanceAccess?: Record<string, unknown>;
  access?: Array<{ resource: string; pluginId: string }>;
  inputSchema?: unknown;
}

function fakeContract(procs: Record<string, FakeProc>): AnyContractRouter {
  const contract: Record<string, unknown> = {};
  for (const [name, { instanceAccess, access, inputSchema }] of Object.entries(procs)) {
    contract[name] = {
      ["~orpc"]: { meta: { instanceAccess, access }, inputSchema },
    };
  }
  return contract as unknown as AnyContractRouter;
}

function run(contract: AnyContractRouter): string[] {
  const errors: string[] = [];
  validateContractInstanceAccess({
    pluginId: "test",
    contract,
    validationErrors: errors,
  });
  return errors;
}

const oneRule = [{ resource: "widget", pluginId: "test" }];

describe("validateContractInstanceAccess", () => {
  it("accepts procedures with no instanceAccess", () => {
    expect(run(fakeContract({ list: {}, get: {} }))).toEqual([]);
  });

  it("accepts every mode whose input paths exist", () => {
    const errors = run(
      fakeContract({
        getOne: {
          instanceAccess: { by: "id", idParam: "id" },
          inputSchema: z.object({ id: z.string() }),
        },
        list: { instanceAccess: { by: "listFilter" }, access: oneRule },
        record: { instanceAccess: { by: "record", key: "statuses" } },
        create: {
          instanceAccess: { by: "create", teamIdParam: "teamId", idField: "id" },
          inputSchema: z.object({ teamId: z.string() }),
        },
        typeUtil: { instanceAccess: { by: "type" } },
        bulk: {
          instanceAccess: { by: "bulk", idsParam: "ids" },
          inputSchema: z.object({ ids: z.array(z.string()) }),
        },
        object: {
          instanceAccess: {
            by: "object",
            typeParam: "objectType",
            idParam: "objectId",
            action: "manage",
          },
          inputSchema: z.object({ objectType: z.string(), objectId: z.string() }),
        },
      }),
    );
    expect(errors).toEqual([]);
  });

  it("flags an id param that is not in the input schema", () => {
    const errors = run(
      fakeContract({
        getOne: {
          instanceAccess: { by: "id", idParam: "widgetId" },
          inputSchema: z.object({ id: z.string() }),
        },
      }),
    );
    expect(errors).toHaveLength(1);
    expect(errors[0]).toContain("getOne");
    expect(errors[0]).toContain("widgetId");
    expect(errors[0]).toContain("does not exist in the procedure's input schema");
  });

  it("flags object typeParam / idParam missing from the input schema", () => {
    const errors = run(
      fakeContract({
        writeRel: {
          instanceAccess: { by: "object", typeParam: "kind", idParam: "ref" },
          inputSchema: z.object({ objectType: z.string(), objectId: z.string() }),
        },
      }),
    );
    expect(errors).toHaveLength(2);
    expect(errors.join("\n")).toContain('"kind"');
    expect(errors.join("\n")).toContain('"ref"');
  });

  it("flags a bulk idsParam that is not in the input schema", () => {
    const errors = run(
      fakeContract({
        bulkDelete: {
          instanceAccess: { by: "bulk", idsParam: "incidentIds" },
          inputSchema: z.object({ ids: z.array(z.string()) }),
        },
      }),
    );
    expect(errors).toHaveLength(1);
    expect(errors[0]).toContain("incidentIds");
  });

  it("checks the create team id (default teamId) and the parent id path", () => {
    const missingTeam = run(
      fakeContract({
        create: {
          instanceAccess: { by: "create", idField: "id" },
          inputSchema: z.object({ name: z.string() }),
        },
      }),
    );
    expect(missingTeam).toHaveLength(1);
    expect(missingTeam[0]).toContain("teamId");

    const missingParent = run(
      fakeContract({
        create: {
          instanceAccess: {
            by: "create",
            teamIdParam: "teamId",
            parent: { type: "catalog.system", idParam: "systemId" },
          },
          inputSchema: z.object({ teamId: z.string() }),
        },
      }),
    );
    expect(missingParent).toHaveLength(1);
    expect(missingParent[0]).toContain("parent.idParam");
    expect(missingParent[0]).toContain("systemId");
  });

  it("checks the parent mode's id path", () => {
    const errors = run(
      fakeContract({
        listForSystem: {
          instanceAccess: { by: "parent", type: "catalog.system", idParam: "systemId" },
          inputSchema: z.object({ id: z.string() }),
        },
      }),
    );
    expect(errors).toHaveLength(1);
    expect(errors[0]).toContain("systemId");
  });

  it("resolves nested paths and skips schemas it cannot introspect", () => {
    expect(
      run(
        fakeContract({
          nested: {
            instanceAccess: { by: "id", idParam: "ref.widgetId" },
            inputSchema: z.object({ ref: z.object({ widgetId: z.string() }) }),
          },
          union: {
            instanceAccess: { by: "id", idParam: "anything" },
            inputSchema: z.union([z.object({ a: z.string() }), z.object({ b: z.string() })]),
          },
        }),
      ),
    ).toEqual([]);
  });

  describe("listFilter", () => {
    it("needs exactly one access rule", () => {
      const none = run(fakeContract({ list: { instanceAccess: { by: "listFilter" }, access: [] } }));
      expect(none).toHaveLength(1);
      expect(none[0]).toContain("exactly one");

      const two = run(
        fakeContract({
          list: {
            instanceAccess: { by: "listFilter" },
            access: [...oneRule, { resource: "gadget", pluginId: "test" }],
          },
        }),
      );
      expect(two).toHaveLength(1);
      expect(two[0]).toContain("2 access rules");
    });
  });

  it("reports every problem at once", () => {
    const errors = run(
      fakeContract({
        a: {
          instanceAccess: { by: "id", idParam: "nope" },
          inputSchema: z.object({ id: z.string() }),
        },
        b: { instanceAccess: { by: "listFilter" }, access: [] },
      }),
    );
    expect(errors).toHaveLength(2);
  });
});
