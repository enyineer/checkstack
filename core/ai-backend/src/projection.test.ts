import { describe, expect, test } from "bun:test";
import { z } from "zod";
import { toJsonSchema, type RpcClient } from "@checkstack/backend-api";
import { defineAccessRule, foreignResourceType, proc, type InstanceAccess } from "@checkstack/common";
import type { AnyContractProcedure } from "@orpc/contract";
import {
  buildProjectedTool,
  collectContractExposures,
  deriveTeamGate,
  planProjectedInput,
  unwrapProjectedInput,
  type AiToolExposure,
} from "./projection";
import { ToolValidationError } from "./propose-apply/validation-error";
import { stubRpcClient } from "@checkstack/test-utils-backend";

const incidentRead = defineAccessRule({ pluginId: "incident" }, { resource: "incident", level: "read", description: "View incidents" });

function exposure(overrides: Partial<AiToolExposure> = {}): AiToolExposure {
  return { effect: "read", description: "List incidents.", ...overrides };
}

// A realistic contract procedure with access metadata + schemas.
const listIncidents = proc({
  operationType: "query",
  userType: "authenticated",
  docs: { summary: "Test procedure" },
  access: [incidentRead],
  ai: exposure(),
})
  .input(z.object({ status: z.string().optional() }))
  .output(
    z.object({ incidents: z.array(z.unknown()) }),
  ) as unknown as AnyContractProcedure;

const resolveIncident = proc({
  operationType: "mutation",
  userType: "authenticated",
  docs: { summary: "Test procedure" },
  access: [incidentRead],
  ai: exposure({
    effect: "mutate",
    description: "Resolve an incident. Use after {{tool:incident.list}}.",
  }),
}).input(
  z.object({ id: z.string(), at: z.date().optional() }),
) as unknown as AnyContractProcedure;

/** An RpcClient that records the calls it receives and answers with `result`. */
function recordingClient(result: unknown): {
  client: RpcClient;
  calls: Array<{ pluginId: string; procedureKey: string; input: unknown }>;
} {
  const calls: Array<{
    pluginId: string;
    procedureKey: string;
    input: unknown;
  }> = [];
  const client = stubRpcClient({
    forPlugin: (def: { pluginId: string }) =>
      new Proxy(
        {},
        {
          get:
            (_target, procedureKey: string) => (input: unknown) => {
              calls.push({ pluginId: def.pluginId, procedureKey, input });
              return Promise.resolve(result);
            },
        },
      ),
  });
  return { client, calls };
}

describe("buildProjectedTool: versions and deprecation", () => {
  const deprecatedList = proc({
    operationType: "query",
    userType: "authenticated",
    docs: { summary: "Test procedure" },
    access: [incidentRead],
    ai: exposure(),
    deprecated: { since: "1.3.0", removeIn: "v2", use: "incident.search" },
  }).input(z.object({})) as unknown as AnyContractProcedure;

  test("a deprecated procedure's tool description tells agents to avoid it", () => {
    const tool = buildProjectedTool({
      procedure: deprecatedList,
      pluginId: "incident",
      procedureKey: "listIncidents",
      exposure: exposure(),
    });
    expect(tool.description).toStartWith("DEPRECATED");
    expect(tool.description).toContain("incident.search");
    expect(tool.description).toContain("List incidents.");
  });

  test("a non-deprecated procedure's description is untouched", () => {
    const tool = buildProjectedTool({
      procedure: listIncidents,
      pluginId: "incident",
      procedureKey: "listIncidents",
      exposure: exposure(),
    });
    expect(tool.description).toBe("List incidents.");
  });

  test("the tool calls the plugin's current contract version", async () => {
    const versions: Array<number | undefined> = [];
    const client = stubRpcClient({
      forPlugin: (def: { version?: number }) => {
        versions.push(def.version);
        return { listIncidents: () => Promise.resolve([]) };
      },
    });
    const tool = buildProjectedTool({
      procedure: listIncidents,
      pluginId: "incident",
      procedureKey: "listIncidents",
      exposure: exposure(),
      apiVersion: 2,
    });
    await tool.execute({ input: {}, rpcClient: client } as never);
    expect(versions).toEqual([2]);
  });
});

describe("buildProjectedTool", () => {
  test("requiredAccessRules equals the procedure's qualified access rules", () => {
    const tool = buildProjectedTool({
      procedure: listIncidents,
      pluginId: "incident",
      procedureKey: "listIncidents",
      exposure: exposure(),
    });
    expect(tool.requiredAccessRules).toEqual(["incident.incident.read"]);
  });

  test("derives the tool name as <pluginId>.<procedureKey>, honouring an override", () => {
    expect(
      buildProjectedTool({
        procedure: listIncidents,
        pluginId: "incident",
        procedureKey: "listIncidents",
        exposure: exposure(),
      }).name,
    ).toBe("incident.listIncidents");
    expect(
      buildProjectedTool({
        procedure: listIncidents,
        pluginId: "incident",
        procedureKey: "listIncidents",
        exposure: exposure({ name: "incident.list" }),
      }).name,
    ).toBe("incident.list");
  });

  test("uses the procedure's own input and output zod schemas", () => {
    const tool = buildProjectedTool({
      procedure: listIncidents,
      pluginId: "incident",
      procedureKey: "listIncidents",
      exposure: exposure(),
    });
    expect(tool.input.safeParse({ status: "open" }).success).toBe(true);
    expect(tool.input.safeParse({ status: 123 }).success).toBe(false);
    expect(tool.output?.safeParse({ incidents: [] }).success).toBe(true);
  });

  test("carries transports, core and projectResult from the exposure", () => {
    const projectResult = (output: unknown) => output;
    const tool = buildProjectedTool({
      procedure: listIncidents,
      pluginId: "incident",
      procedureKey: "listIncidents",
      exposure: exposure({
        transports: ["chat"],
        core: true,
        projectResult,
      }),
    });
    expect(tool.transports).toEqual(["chat"]);
    expect(tool.core).toBe(true);
    expect(tool.projectResult).toBe(projectResult);
  });

  test("execute calls <pluginId>.<procedureKey> through the supplied client", async () => {
    const tool = buildProjectedTool({
      procedure: listIncidents,
      pluginId: "incident",
      procedureKey: "listIncidents",
      exposure: exposure(),
    });
    const { client, calls } = recordingClient({ incidents: [] });
    const result = await tool.execute({
      input: { status: "open" },
      principal: { type: "user", id: "u1", accessRules: [] },
      rpcClient: client,
    });
    expect(result).toEqual({ incidents: [] });
    expect(calls).toEqual([
      {
        pluginId: "incident",
        procedureKey: "listIncidents",
        input: { status: "open" },
      },
    ]);
  });

  test("a bare-string input is exposed as an object and unwrapped for the call", async () => {
    const deleteRole = proc({
      operationType: "mutation",
      userType: "authenticated",
      docs: { summary: "Test procedure" },
      access: [],
      ai: { effect: "destructive", description: "Delete a role." },
    }).input(z.string()) as unknown as AnyContractProcedure;
    const tool = buildProjectedTool({
      procedure: deleteRole,
      pluginId: "auth",
      procedureKey: "deleteRole",
      exposure: exposure({ effect: "destructive", description: "Delete a role." }),
    });
    expect(toJsonSchema(tool.input)).toMatchObject({
      type: "object",
      required: ["value"],
    });
    expect(tool.input.safeParse({ value: "r1" }).success).toBe(true);
    const { client, calls } = recordingClient(undefined);
    await tool.execute({
      input: { value: "r1" },
      principal: { type: "user", id: "u1", accessRules: [] },
      rpcClient: client,
    });
    expect(calls[0]?.input).toBe("r1");
  });

  test("a void input is exposed as an empty object and called with undefined", async () => {
    const list = proc({
      operationType: "query",
      userType: "authenticated",
      docs: { summary: "Test procedure" },
      access: [],
      ai: { effect: "read", description: "List." },
    }).input(z.void()) as unknown as AnyContractProcedure;
    const tool = buildProjectedTool({
      procedure: list,
      pluginId: "pluginmanager",
      procedureKey: "list",
      exposure: exposure({ description: "List." }),
    });
    expect(toJsonSchema(tool.input)).toMatchObject({ type: "object" });
    expect(tool.input.safeParse({}).success).toBe(true);
    const { client, calls } = recordingClient({ plugins: [] });
    await tool.execute({
      input: {},
      principal: { type: "user", id: "u1", accessRules: [] },
      rpcClient: client,
    });
    expect(calls[0]?.input).toBeUndefined();
  });

  test("an object input is passed through untouched", () => {
    const plan = planProjectedInput({
      schema: z.object({ id: z.string() }),
    });
    expect(plan.kind).toBe("object");
    expect(unwrapProjectedInput({ plan, input: { id: "x" } })).toEqual({
      id: "x",
    });
  });

  test("read tools have no dryRun; mutate tools get a validating one", async () => {
    const read = buildProjectedTool({
      procedure: listIncidents,
      pluginId: "incident",
      procedureKey: "listIncidents",
      exposure: exposure(),
    });
    expect(read.dryRun).toBeUndefined();

    const mutate = buildProjectedTool({
      procedure: resolveIncident,
      pluginId: "incident",
      procedureKey: "resolveIncident",
      exposure: exposure({
        effect: "mutate",
        description: "Resolve an incident. Use after {{tool:incident.list}}.",
      }),
    });
    const { client } = recordingClient({});
    const principal = { type: "user" as const, id: "u1", accessRules: [] };

    const preview = await mutate.dryRun?.({
      input: { id: "inc-1" },
      principal,
      rpcClient: client,
    });
    expect(preview?.summary).toBe("Resolve an incident.");
    expect(preview?.payload).toEqual({ id: "inc-1" });

    await expect(
      Promise.resolve().then(() =>
        mutate.dryRun?.({ input: { id: 5 }, principal, rpcClient: client }),
      ),
    ).rejects.toBeInstanceOf(ToolValidationError);
  });

  test("the generic dryRun never calls the procedure", async () => {
    const mutate = buildProjectedTool({
      procedure: resolveIncident,
      pluginId: "incident",
      procedureKey: "resolveIncident",
      exposure: exposure({ effect: "destructive", description: "Delete it." }),
    });
    const { client, calls } = recordingClient({});
    await mutate.dryRun?.({
      input: { id: "inc-1" },
      principal: { type: "user", id: "u1", accessRules: [] },
      rpcClient: client,
    });
    expect(calls).toEqual([]);
  });

  test("throws when the value is not an oRPC contract procedure", () => {
    expect(() =>
      buildProjectedTool({
        procedure: {} as AnyContractProcedure,
        pluginId: "incident",
        procedureKey: "bogus",
        exposure: exposure(),
      }),
    ).toThrow(/not an oRPC contract procedure/i);
  });
});

describe("collectContractExposures", () => {
  const excluded = proc({
    access: [],
    operationType: "query",
    userType: "authenticated",
    docs: { summary: "Test procedure" },
    ai: { exclude: "returns a signing key" },
  });
  const covered = proc({
    access: [],
    operationType: "mutation",
    userType: "authenticated",
    docs: { summary: "Test procedure" },
    ai: { coveredBy: "automation.propose" },
  });
  // Deliberately omits `ai` (and `docs`): the types require them, which is why
  // the fixture is cast. The runtime audit must still flag the gap.
  const undeclared = proc({
    access: [],
    operationType: "query",
    userType: "authenticated",
  } as never);
  const serviceOnly = proc({
    access: [],
    operationType: "query",
    userType: "service",
    ai: exposure(),
    // Services never carry `ai` by type; the runtime audit still has to cope.
  } as never);
  const malformed = proc({
    access: [],
    operationType: "query",
    userType: "authenticated",
    docs: { summary: "Test procedure" },
    ai: { effect: "read", description: "" },
  });

  test("sorts procedures into projections, coveredBy, and invalid", () => {
    const collected = collectContractExposures({
      contracts: new Map<string, unknown>([
        [
          "incident",
          {
            listIncidents,
            excluded,
            covered,
            undeclared,
            serviceOnly,
            malformed,
          },
        ],
      ]),
    });

    expect(collected.projections.map((p) => p.procedureKey)).toEqual([
      "listIncidents",
    ]);
    expect(collected.coveredBy).toEqual([
      {
        pluginId: "incident",
        procedureKey: "covered",
        coveredBy: "automation.propose",
      },
    ]);
    expect(collected.invalid.map((i) => i.procedureKey).sort()).toEqual([
      "malformed",
      "serviceOnly",
    ]);
  });
});

describe("deriveTeamGate", () => {
  const hcManage = defineAccessRule({ pluginId: "healthcheck" }, { resource: "healthcheck", level: "manage", description: "Manage" });
  const make = ({
    instanceAccess,
  }: {
    instanceAccess?: InstanceAccess;
  }) =>
    proc({
      operationType: "mutation",
      userType: "authenticated",
      docs: { summary: "Test procedure" },
      access: [hcManage],
      ai: exposure({ effect: "mutate" }),
      ...(instanceAccess ? { instanceAccess } : {}),
    }).input(z.object({ id: z.string() })) as unknown as AnyContractProcedure;

  test("a global-only procedure has no team gate", () => {
    expect(
      deriveTeamGate({ procedure: make({ instanceAccess: { by: "global" } }) }),
    ).toBeUndefined();
  });

  test("an idParam procedure is reachable by a team grant on its type", () => {
    expect(
      deriveTeamGate({ procedure: make({ instanceAccess: { by: "id", param: "id" } }) }),
    ).toEqual({
      ruleId: "healthcheck.healthcheck.manage",
      objectType: "healthcheck.healthcheck",
      action: "manage",
    });
  });

  test("a parentScope procedure needs its OWN rule or a team grant on the parent type", () => {
    // A team grant on the PARENT type at the action the own rule's level maps
    // to; holding only the parent's global rule is not enough.
    expect(
      deriveTeamGate({
        procedure: make({
          instanceAccess: { by: "parent", type: foreignResourceType({ qualified: "catalog.system" }), idParam: "id" },
        }),
      }),
    ).toEqual({
      ruleId: "healthcheck.healthcheck.manage",
      objectType: "catalog.system",
      action: "manage",
    });
  });

  test("an operate-level procedure gates on the operate team action", () => {
    const incOperate = defineAccessRule({ pluginId: "incident" }, { resource: "incident", level: "operate", description: "Operate" });
    const procedure = proc({
      operationType: "mutation",
      userType: "authenticated",
      docs: { summary: "Test procedure" },
      access: [incOperate],
      ai: exposure({ effect: "mutate" }),
      instanceAccess: { by: "id", param: "id" },
    }).input(z.object({ id: z.string() })) as unknown as AnyContractProcedure;
    expect(deriveTeamGate({ procedure })).toEqual({
      ruleId: "incident.incident.operate",
      objectType: "incident.incident",
      action: "operate",
    });
  });

  test("a typeScoped procedure is reachable by a team grant on its type", () => {
    expect(
      deriveTeamGate({
        procedure: make({ instanceAccess: { by: "type" } }),
      })?.objectType,
    ).toBe("healthcheck.healthcheck");
  });
});
