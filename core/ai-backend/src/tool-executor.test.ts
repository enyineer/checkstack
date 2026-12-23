import { describe, expect, test } from "bun:test";
import { z } from "zod";
import type { AuthUser, RpcClient } from "@checkstack/backend-api";
import { defineAccessRule, proc } from "@checkstack/common";
import type { AnyContractProcedure } from "@orpc/contract";
import { type RegisteredAiTool } from "@checkstack/ai-backend-api";
import { createAiToolRegistry } from "./tool-registry";
import { createAiToolResolver } from "./resolver";
import { buildProjectedTool } from "./projection";
import { ToolValidationError } from "@checkstack/ai-backend-api";
import {
  createPrincipalRpcClients,
  executeTool,
  ToolExecutionError,
} from "./tool-executor";
import { stubRpcClient } from "@checkstack/test-utils-backend";

const incidentRead = defineAccessRule({ plugin: { pluginId: "incident" }, label: "Incident", labelPlural: "Incidents", resource: "incident", level: "read", description: "View incidents" });

const listIncidents = proc({
  userType: "authenticated",
  access: [incidentRead],
  ai: { title: "Test tool", effect: "read", description: "List incidents." },
}).input(
  z.object({ since: z.date().optional() }),
) as unknown as AnyContractProcedure;

const user: AuthUser = {
  type: "user",
  id: "u1",
  accessRules: ["incident.incident.read"],
};

interface Call {
  clientId: string;
  pluginId: string;
  procedureKey: string;
  input: unknown;
}

/** A client that tags every call with `clientId` so tests can see WHICH client ran. */
function taggedClient({
  clientId,
  calls,
  result,
}: {
  clientId: string;
  calls: Call[];
  result: unknown;
}): RpcClient {
  return stubRpcClient({
    forPlugin: (def: { pluginId: string }) =>
      new Proxy(
        {},
        {
          get:
            (_target, procedureKey: string) => (input: unknown) => {
              calls.push({
                clientId,
                pluginId: def.pluginId,
                procedureKey,
                input,
              });
              return Promise.resolve(result);
            },
        },
      ),
  });
}

function projected(
  overrides: Partial<Parameters<typeof buildProjectedTool>[0]["exposure"]> = {},
): RegisteredAiTool {
  return buildProjectedTool({
    procedure: listIncidents,
    pluginId: "incident",
    procedureKey: "listIncidents",
    exposure: { title: "Test tool", effect: "read", description: "List incidents.", ...overrides },
  });
}

function resolverFor(tools: RegisteredAiTool[]) {
  const registry = createAiToolRegistry();
  for (const tool of tools) registry.register(tool);
  return createAiToolResolver({ registry });
}

describe("executeTool", () => {
  test("a projected tool runs <pluginId>.<procedureKey> through the supplied user-scoped client", async () => {
    const tool = projected();
    const calls: Call[] = [];
    const result = await executeTool({
      tool,
      input: {},
      principal: user,
      transport: "chat",
      rpcClient: taggedClient({
        clientId: "user-scoped",
        calls,
        result: { incidents: [{ id: "a" }] },
      }),
      resolver: resolverFor([tool]),
      validateInput: false,
    });

    expect(result.output).toEqual({ incidents: [{ id: "a" }] });
    expect(calls).toEqual([
      {
        clientId: "user-scoped",
        pluginId: "incident",
        procedureKey: "listIncidents",
        input: {},
      },
    ]);
  });

  test("a hand-authored tool runs its own execute with the same user-scoped client", async () => {
    const calls: Call[] = [];
    const handAuthored: RegisteredAiTool = {
      name: "incident.summarize",
      title: "Test tool",
      description: "hand-authored",
      effect: "read",
      input: z.object({}),
      requiredAccessRules: [],
      execute: async ({ rpcClient }) => {
        const client = rpcClient.forPlugin({
          pluginId: "incident",
        } as never) as unknown as {
          listIncidents: (input: unknown) => Promise<unknown>;
        };
        return { fromHandler: await client.listIncidents({}) };
      },
    };
    const result = await executeTool({
      tool: handAuthored,
      input: {},
      principal: user,
      transport: "chat",
      rpcClient: taggedClient({ clientId: "user-scoped", calls, result: [1] }),
      resolver: resolverFor([handAuthored]),
    });
    expect(result.output).toEqual({ fromHandler: [1] });
    expect(calls[0]?.clientId).toBe("user-scoped");
  });

  test("applies projectResult to the model output but keeps the full output", async () => {
    const tool = projected({
      projectResult: (output) => ({
        ids: (output as { incidents: Array<{ id: string }> }).incidents.map(
          (i) => i.id,
        ),
      }),
    });
    const result = await executeTool({
      tool,
      input: {},
      principal: user,
      transport: "mcp",
      rpcClient: taggedClient({
        clientId: "c",
        calls: [],
        result: { incidents: [{ id: "a", noisy: "x".repeat(50) }] },
      }),
      resolver: resolverFor([tool]),
    });
    expect(result.modelOutput).toEqual({ ids: ["a"] });
    expect(result.output).toEqual({ incidents: [{ id: "a", noisy: "x".repeat(50) }] });
  });

  test("clamps an oversized read result", async () => {
    const tool = projected();
    const rows = Array.from({ length: 500 }, (_, i) => ({ id: i, pad: "x".repeat(40) }));
    const result = await executeTool({
      tool,
      input: {},
      principal: user,
      transport: "chat",
      rpcClient: taggedClient({ clientId: "c", calls: [], result: { rows } }),
      resolver: resolverFor([tool]),
      resultCharBudget: 2000,
    });
    const shaped = result.modelOutput as { rows: unknown[]; _truncated?: unknown };
    expect(shaped.rows.length).toBeLessThan(500);
    expect(shaped._truncated).toBeDefined();
  });

  test("refuses a principal that lacks the required access rule, before running", async () => {
    const tool = projected();
    const calls: Call[] = [];
    await expect(
      executeTool({
        tool,
        input: {},
        principal: { type: "user", id: "u2", accessRules: [] },
        transport: "chat",
        rpcClient: taggedClient({ clientId: "c", calls, result: {} }),
        resolver: resolverFor([tool]),
      }),
    ).rejects.toMatchObject({ code: "forbidden" });
    expect(calls).toEqual([]);
  });

  test("refuses a tool that is not offered on the calling transport", async () => {
    const tool = projected({ transports: ["chat"] });
    const calls: Call[] = [];
    const attempt = executeTool({
      tool,
      input: {},
      principal: user,
      transport: "mcp",
      rpcClient: taggedClient({ clientId: "c", calls, result: {} }),
      resolver: resolverFor([tool]),
    });
    await expect(attempt).rejects.toBeInstanceOf(ToolExecutionError);
    await expect(attempt).rejects.toMatchObject({ code: "transport_not_allowed" });
    expect(calls).toEqual([]);
  });

  test("refuses a service principal", async () => {
    const tool = projected();
    await expect(
      executeTool({
        tool,
        input: {},
        principal: { type: "service", pluginId: "x" } as AuthUser,
        transport: "chat",
        rpcClient: taggedClient({ clientId: "c", calls: [], result: {} }),
        resolver: resolverFor([tool]),
      }),
    ).rejects.toMatchObject({ code: "service_principal" });
  });

  test("validates raw input and coerces offset dates when validateInput is on", async () => {
    const tool = projected();
    const calls: Call[] = [];
    await executeTool({
      tool,
      input: { since: "2026-07-01T00:00:00Z" },
      principal: user,
      transport: "mcp",
      rpcClient: taggedClient({ clientId: "c", calls, result: {} }),
      resolver: resolverFor([tool]),
    });
    expect((calls[0]?.input as { since: Date }).since).toBeInstanceOf(Date);

    await expect(
      executeTool({
        tool,
        input: { since: "yesterday" },
        principal: user,
        transport: "mcp",
        rpcClient: taggedClient({ clientId: "c", calls, result: {} }),
        resolver: resolverFor([tool]),
      }),
    ).rejects.toBeInstanceOf(ToolValidationError);
  });

  test("z.coerce.date() inputs accept the model's ISO string and reach the router as a Date", async () => {
    const coerceProc = proc({
      userType: "authenticated",
      access: [incidentRead],
      ai: { title: "Test tool", effect: "read", description: "Daily trend." },
    }).input(
      z.object({ startDate: z.coerce.date(), endDate: z.coerce.date() }),
    ) as unknown as AnyContractProcedure;
    const tool = buildProjectedTool({
      procedure: coerceProc,
      pluginId: "incident",
      procedureKey: "trend",
      exposure: { title: "Test tool", effect: "read", description: "Daily trend." },
    });
    const calls: Call[] = [];
    await executeTool({
      tool,
      input: {
        startDate: "2026-07-01T00:00:00Z",
        endDate: "2026-07-02T00:00:00+02:00",
      },
      principal: user,
      transport: "mcp",
      rpcClient: taggedClient({ clientId: "c", calls, result: {} }),
      resolver: resolverFor([tool]),
    });
    const sent = calls[0]?.input as { startDate: Date; endDate: Date };
    expect(sent.startDate).toBeInstanceOf(Date);
    expect(sent.endDate.toISOString()).toBe("2026-07-01T22:00:00.000Z");

    // A zone-less string is rejected with a model-readable issue, not
    // interpreted in the pod's local timezone.
    await expect(
      executeTool({
        tool,
        input: { startDate: "2026-07-01T00:00:00", endDate: "2026-07-02T00:00:00Z" },
        principal: user,
        transport: "mcp",
        rpcClient: taggedClient({ clientId: "c", calls, result: {} }),
        resolver: resolverFor([tool]),
      }),
    ).rejects.toBeInstanceOf(ToolValidationError);
  });

  test("a mutate result goes through projectResult for the model; the raw output is kept", async () => {
    const mutate: RegisteredAiTool = {
      name: "telemetry.createSource",
      title: "Test tool",
      description: "Create a source.",
      effect: "mutate",
      input: z.object({}),
      requiredAccessRules: [],
      projectResult: (output) => ({
        ...(output as Record<string, unknown>),
        secret: "[redacted]",
      }),
      execute: () => Promise.resolve({ id: "s1", secret: "hunter2" }),
    };
    const result = await executeTool({
      tool: mutate,
      input: {},
      principal: user,
      transport: "automation",
      rpcClient: taggedClient({ clientId: "c", calls: [], result: {} }),
      resolver: resolverFor([mutate]),
    });
    expect(result.modelOutput).toEqual({ id: "s1", secret: "[redacted]" });
    expect(result.output).toEqual({ id: "s1", secret: "hunter2" });
  });

  test("a mutate result without projectResult is returned as is", async () => {
    const mutate: RegisteredAiTool = {
      name: "incident.resolve",
      title: "Test tool",
      description: "Resolve.",
      effect: "mutate",
      input: z.object({}),
      requiredAccessRules: [],
      execute: () => Promise.resolve({ ok: true }),
    };
    const result = await executeTool({
      tool: mutate,
      input: {},
      principal: user,
      transport: "mcp",
      rpcClient: taggedClient({ clientId: "c", calls: [], result: {} }),
      resolver: resolverFor([mutate]),
    });
    expect(result.modelOutput).toEqual({ ok: true });
  });
});

describe("createPrincipalRpcClients", () => {
  test("builds a bearer client and a header client without throwing", () => {
    const clients = createPrincipalRpcClients({ internalUrl: "http://localhost:3000" });
    expect(typeof clients.forBearer("token").forPlugin).toBe("function");
    expect(
      typeof clients.forHeaders({ cookie: "a=b" }).forPlugin,
    ).toBe("function");
  });
});
