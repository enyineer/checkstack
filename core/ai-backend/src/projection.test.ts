import { describe, expect, test } from "bun:test";
import { z } from "zod";
import { toJsonSchema, type RpcClient } from "@checkstack/backend-api";
import { access, proc } from "@checkstack/common";
import type { AnyContractProcedure } from "@orpc/contract";
import {
  buildProjectedTool,
  collectContractExposures,
  planProjectedInput,
  unwrapProjectedInput,
  type AiToolExposure,
} from "./projection";
import { ToolValidationError } from "./propose-apply/validation-error";

const incidentRead = access("incident", "read", "View incidents", {
  pluginId: "incident",
});

function exposure(overrides: Partial<AiToolExposure> = {}): AiToolExposure {
  return { effect: "read", description: "List incidents.", ...overrides };
}

// A realistic contract procedure with access metadata + schemas.
const listIncidents = proc({
  operationType: "query",
  userType: "authenticated",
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
  const client = {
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
  } as unknown as RpcClient;
  return { client, calls };
}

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
    ai: { exclude: "returns a signing key" },
  });
  const covered = proc({
    access: [],
    operationType: "mutation",
    userType: "authenticated",
    ai: { coveredBy: "automation.propose" },
  });
  const undeclared = proc({
    access: [], operationType: "query", userType: "authenticated" });
  const serviceOnly = proc({
    access: [],
    operationType: "query",
    userType: "service",
    ai: exposure(),
  });
  const malformed = proc({
    access: [],
    operationType: "query",
    userType: "authenticated",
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
