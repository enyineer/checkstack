import { describe, it, expect } from "bun:test";
import { z } from "zod";
import type { AnyContractRouter } from "@orpc/contract";
import { validatePluginContract } from "./contract-validation";

/**
 * The contract rules the host checks on every plugin right after its `init`:
 * at boot, on a runtime install, under the dev server and in
 * `createTestPlugin`. The minimal contract shape they read is faked here; the
 * real contracts are checked in `core/backend`'s conformance test.
 */

interface FakeProc {
  instanceAccess?: Record<string, unknown>;
  access?: Array<{ id: string; resource: string; pluginId: string }>;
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
  return validatePluginContract({
    pluginId: "test",
    contract,
    registeredRuleIds: new Set(["test.widget.read", "test.gadget.read"]),
    registeredResourceTypes: new Set(["test.widget", "test.gadget"]),
    auditInputBounds: false,
  }).map((issue) => `${issue.message} [${issue.code}]`);
}

const oneRule = [{ id: "widget.read", resource: "widget", pluginId: "test" }];

describe("validatePluginContract: instanceAccess", () => {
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
      expect(none[0]).toContain("exactly one rule");

      const two = run(
        fakeContract({
          list: {
            instanceAccess: { by: "listFilter" },
            access: [...oneRule, { id: "gadget.read", resource: "gadget", pluginId: "test" }],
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

describe("validatePluginContract: access rules", () => {
  const contractWith = (rule: { id: string; pluginId: string }) =>
    fakeContract({ getThing: { access: [{ ...rule, resource: "thing" }] } });
  const issuesFor = ({
    rule,
    registered,
  }: {
    rule: { id: string; pluginId: string };
    registered: string[];
  }) =>
    validatePluginContract({
      pluginId: "anomaly",
      contract: contractWith(rule),
      registeredRuleIds: new Set(registered),
      registeredResourceTypes: new Set(),
    });

  it("accepts the plugin's own rule and another plugin's registered rule", () => {
    expect(
      issuesFor({
        rule: { id: "feed.read", pluginId: "anomaly" },
        registered: ["anomaly.feed.read"],
      }),
    ).toEqual([]);
    expect(
      issuesFor({
        rule: { id: "healthcheck.read", pluginId: "healthcheck" },
        registered: ["healthcheck.healthcheck.read"],
      }),
    ).toEqual([]);
  });

  it("rejects a rule nobody registered, naming its owner and the fix", () => {
    const [issue] = issuesFor({
      rule: { id: "healthcheck.read", pluginId: "healthcheck" },
      registered: ["anomaly.feed.read"],
    });
    expect(issue?.code).toBe("CSP401");
    expect(issue?.message).toContain("healthcheck.healthcheck.read");
    expect(issue?.message).toContain("in plugin 'healthcheck'");
  });
});

describe("validatePluginContract: input bounds", () => {
  const contract = fakeContract({
    doIt: {
      inputSchema: z.object({ name: z.string(), ids: z.array(z.string().max(5)) }),
    },
  });
  const args = {
    pluginId: "demo",
    contract,
    registeredRuleIds: new Set<string>(),
    registeredResourceTypes: new Set<string>(),
  };

  it("reports every unbounded input with the plugin and procedure", () => {
    const issues = validatePluginContract(args);
    expect(issues.map((issue) => issue.code)).toEqual(["CSP404", "CSP404"]);
    expect(issues[0]?.message).toContain(
      "Plugin 'demo' procedure 'doIt' input is unbounded: name: string without .max()",
    );
  });

  it("can leave out what a CI check covers", () => {
    expect(validatePluginContract({ ...args, auditInputBounds: false })).toEqual([]);
  });
});

describe("validatePluginContract: team-scoped resources", () => {
  const rule = { id: "feed.manage", resource: "feed", pluginId: "acme" };
  const issues = (registeredResourceTypes: string[]) =>
    validatePluginContract({
      pluginId: "acme",
      contract: fakeContract({
        update: {
          access: [rule],
          instanceAccess: { by: "id", idParam: "id" },
          inputSchema: z.object({ id: z.string().max(36) }),
        },
      }),
      registeredRuleIds: new Set(["acme.feed.manage"]),
      registeredResourceTypes: new Set(registeredResourceTypes),
    });

  it("asks for env.registerResource when a team-scoped type is not registered", () => {
    const [issue] = issues([]);
    expect(issue?.code).toBe("CSP410");
    expect(issue?.message).toContain("acme.feed");
    expect(issue?.message).toContain("env.registerResource");
  });

  it("accepts a registered one", () => {
    expect(issues(["acme.feed"])).toEqual([]);
  });
});
