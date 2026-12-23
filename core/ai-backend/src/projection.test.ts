import { describe, expect, test } from "bun:test";
import { z } from "zod";
import { toJsonSchema, type RpcClient } from "@checkstack/backend-api";
import {
  defineAccessRule,
  defineAiToolRef,
  foreignResourceType,
  proc as typedProc,
  type InstanceAccess,
} from "@checkstack/common";
import type { AnyContractProcedure } from "@orpc/contract";
import {
  buildProjectedTool,
  collectContractExposures,
  deriveTeamGate,
  planProjectedInput,
  unwrapProjectedInput,
  type AiToolExposure,
} from "./projection";
import { ToolValidationError } from "@checkstack/ai-backend-api";
import { stubRpcClient } from "@checkstack/test-utils-backend";

/**
 * These fixtures build deliberately odd metadata (a loosely typed `ai`, a
 * service procedure that carries `ai`, ...) to exercise the runtime audit, so
 * the compile-time shape check of `proc()` is bypassed here.
 */
const proc = (meta: object) => typedProc(meta as never);

const proposeTool = defineAiToolRef({ plugin: { pluginId: "automation" }, id: "propose" });

const incidentRead = defineAccessRule({ plugin: { pluginId: "incident" }, label: "Incident", labelPlural: "Incidents", resource: "incident", level: "read", description: "View incidents" });

function exposure(overrides: Partial<AiToolExposure> = {}): AiToolExposure {
  return { title: "Test tool", effect: "read", description: "List incidents.", ...overrides };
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
      userType: "authenticated",
      docs: { summary: "Test procedure" },
      access: [],
      ai: { title: "Test tool", effect: "destructive", description: "Delete a role." },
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
      userType: "authenticated",
      docs: { summary: "Test procedure" },
      access: [],
      ai: { title: "Test tool", effect: "read", description: "List." },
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
    ai: { handTool: proposeTool },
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
    userType: "authenticated",
    docs: { summary: "Test procedure" },
    ai: { title: "Test tool", effect: "read", description: "" },
  });

  test("sorts procedures into projections, handTools, and invalid", () => {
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
    expect(collected.handTools).toEqual([
      {
        pluginId: "incident",
        procedureKey: "covered",
        handTool: "automation.propose",
      },
    ]);
    expect(collected.invalid.map((i) => i.procedureKey).sort()).toEqual([
      "malformed",
      "serviceOnly",
    ]);
  });
});

describe("deriveTeamGate", () => {
  const hcManage = defineAccessRule({ plugin: { pluginId: "healthcheck" }, label: "Healthcheck", labelPlural: "Healthchecks", resource: "healthcheck", level: "manage", description: "Manage" });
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
      deriveTeamGate({ procedure: make({ instanceAccess: { by: "id", idParam: "id" } }) }),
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
    const incOperate = defineAccessRule({ plugin: { pluginId: "incident" }, label: "Incident", labelPlural: "Incidents", resource: "incident", level: "operate", description: "Operate" });
    const procedure = proc({
      operationType: "mutation",
      userType: "authenticated",
      docs: { summary: "Test procedure" },
      access: [incOperate],
      ai: exposure({ effect: "mutate" }),
      instanceAccess: { by: "id", idParam: "id" },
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

describe("generated mutation tools: the dry-run confirm card", () => {
  const getThing = proc({
    userType: "authenticated",
    docs: { summary: "Test procedure" },
    access: [incidentRead],
    ai: { title: "Test tool", effect: "read", description: "Get a thing." },
  })
    .input(z.object({ id: z.string() }))
    .output(z.unknown()) as unknown as AnyContractProcedure;

  const updateThing = (preview: object) =>
    proc({
      userType: "authenticated",
      docs: { summary: "Test procedure" },
      access: [incidentRead],
      ai: {
        title: "Update thing",
        effect: "mutate",
        description: "Update a thing. More text.",
        preview,
      },
    }).input(
      z.object({
        id: z.string(),
        title: z.string().min(3).optional(),
        severity: z.enum(["minor", "major"]).optional(),
      }),
    ) as unknown as AnyContractProcedure;

  const preview = {
    summary: 'Update "{current.title}"[ to {input.severity}].',
    current: {
      procedure: "getThing",
      args: { id: "id" },
      notFound: "No thing with that id. List things first.",
    },
    diff: { title: "title", severity: "severity" },
  };

  function build(procedure: AnyContractProcedure) {
    return buildProjectedTool({
      procedure,
      pluginId: "demo",
      procedureKey: "updateThing",
      exposure: (
        procedure as unknown as { "~orpc": { meta: { ai: AiToolExposure } } }
      )["~orpc"].meta.ai,
    });
  }

  test("renders the summary and the before -> after diff from the loaded object", async () => {
    const { client, calls } = recordingClient({
      id: "t1",
      title: "Old title",
      severity: "minor",
    });
    const result = await build(updateThing(preview)).dryRun?.({
      input: { id: "t1", title: "New title" },
      rpcClient: client,
    } as never);

    expect(calls).toEqual([
      { pluginId: "demo", procedureKey: "getThing", input: { id: "t1" } },
    ]);
    expect(result?.summary).toBe('Update "Old title".');
    // A field the call leaves out keeps its current value (no diff row for it).
    expect(result?.diff).toEqual([
      { path: "title", before: "Old title", after: "New title" },
    ]);
    expect(result?.payload).toEqual({ id: "t1", title: "New title" });
  });

  test("fails with the spec's own message when the object does not exist", async () => {
    const { client } = recordingClient(null);
    await expect(
      build(updateThing(preview)).dryRun?.({
        input: { id: "gone" },
        rpcClient: client,
      } as never),
    ).rejects.toThrow("No thing with that id. List things first.");
  });

  test("picks the object out of a list read with `match`", async () => {
    const { client } = recordingClient([
      { id: "a", title: "A" },
      { id: "b", title: "B" },
    ]);
    const result = await build(
      updateThing({
        summary: 'Update "{current.title}".',
        current: {
          procedure: "getThing",
          args: {},
          match: { field: "id", input: "id" },
          notFound: "No thing.",
        },
      }),
    ).dryRun?.({ input: { id: "b" }, rpcClient: client } as never);
    expect(result?.summary).toBe('Update "B".');
  });

  test("reports every invalid field at once, before loading anything", async () => {
    const { client, calls } = recordingClient({});
    let error: unknown;
    try {
      await build(updateThing(preview)).dryRun?.({
        input: { id: 1, title: "ab", severity: "huge" },
        rpcClient: client,
      } as never);
    } catch (caught) {
      error = caught;
    }
    expect(error).toBeInstanceOf(ToolValidationError);
    const issues = (error as ToolValidationError).issues;
    expect(issues.map((issue) => issue.path[0]).toSorted()).toEqual([
      "id",
      "severity",
      "title",
    ]);
    expect(calls).toEqual([]);
  });

  test("without a preview the card is the description's first sentence", async () => {
    const procedure = proc({
      userType: "authenticated",
      docs: { summary: "Test procedure" },
      access: [incidentRead],
      ai: { title: "Test tool", effect: "mutate", description: "Update a thing. More text." },
    }).input(z.object({ id: z.string() })) as unknown as AnyContractProcedure;
    const result = await build(procedure).dryRun?.({
      input: { id: "t1" },
      rpcClient: recordingClient({}).client,
    } as never);
    expect(result?.summary).toBe("Update a thing.");
  });

  test("a preview that points at a missing or non-read procedure is invalid", () => {
    const collected = collectContractExposures({
      contracts: new Map<string, unknown>([
        [
          "demo",
          {
            getThing,
            updateGhost: updateThing({
              ...preview,
              current: { ...preview.current, procedure: "ghost" },
            }),
            updateBadArg: updateThing({
              ...preview,
              current: { ...preview.current, args: { nope: "id" } },
            }),
            updateOk: updateThing(preview),
          },
        ],
      ]),
    });
    expect(collected.projections.map((p) => p.procedureKey).toSorted()).toEqual(
      ["getThing", "updateOk"],
    );
    expect(
      collected.invalid.map((item) => [item.procedureKey, item.reason]),
    ).toEqual([
      ["updateGhost", expect.stringContaining('"ghost" is not a procedure')],
      ["updateBadArg", expect.stringContaining('"nope"')],
    ]);
  });
});
