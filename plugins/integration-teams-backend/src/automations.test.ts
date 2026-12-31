/**
 * The Teams action and the connection test against a stand-in for the Teams
 * workflow. The connection store is faked; the request goes through the real
 * guarded transport with DNS and `fetch` replaced.
 */
import { describe, it, expect } from "bun:test";
import { toJsonSchema } from "@checkstack/common";
import type { Logger } from "@checkstack/common";
import { createMockLogger, createMockRpcClient } from "@checkstack/test-utils-backend";
import { connectionStoreRef, type ConnectionStore } from "@checkstack/integration-backend-api";
import type { ServiceRef } from "@checkstack/backend-api";

import { createTeamsActions } from "./automations";
import { createTeamsProvider } from "./provider";

const WEBHOOK_URL = "https://workflows.example.com/triggers/manual/paths/invoke?sig=top-secret";

function fakeTeams({ respond = () => new Response(null, { status: 202 }) }: { respond?: () => Response } = {}) {
  const requests: Request[] = [];
  return {
    requests,
    transport: {
      lookupFn: async () => [{ address: "93.184.215.14", family: 4 }],
      fetchImpl: (async (input: string | URL | Request, init?: RequestInit) => {
        requests.push(new Request(input, init));
        return respond();
      }) as typeof fetch,
    },
  };
}

function run({
  teams,
  config = {},
  webhookUrl = WEBHOOK_URL,
  logger = createMockLogger(),
}: {
  teams: ReturnType<typeof fakeTeams>;
  config?: Record<string, unknown>;
  webhookUrl?: string;
  logger?: Logger;
}) {
  const store = {
    getConnectionForProvider: async ({ connectionId }: { connectionId: string }) =>
      connectionId === "conn-1"
        ? { id: "conn-1", name: "Ops channel", config: { webhookUrl } }
        : undefined,
  } as unknown as ConnectionStore;
  return createTeamsActions(teams.transport)[0]!.execute({
    runId: "run-1",
    automationId: "auto-1",
    contextKey: null,
    logger,
    getService: async <T,>(ref: ServiceRef<T>): Promise<T> => {
      if (ref.id === connectionStoreRef.id) return store as unknown as T;
      throw new Error(`Unstubbed service requested: ${ref.id}`);
    },
    rpcClient: createMockRpcClient(),
    consumedArtifacts: {},
    config: { connectionId: "conn-1", body: "Something happened", ...config },
  });
}

describe("teams.post_message", () => {
  it("sends an adaptive card to the workflow and produces the message", async () => {
    const teams = fakeTeams();
    const result = await run({ teams, config: { title: "Heads up" } });
    expect(result).toMatchObject({
      ok: true,
      artifact: { connectionId: "conn-1", sentAt: expect.any(String) },
    });
    expect(teams.requests).toHaveLength(1);
    const request = teams.requests[0]!;
    expect(request.method).toBe("POST");
    expect(request.headers.get("content-type")).toBe("application/json");
    expect(await request.json()).toEqual({
      type: "message",
      attachments: [
        {
          contentType: "application/vnd.microsoft.card.adaptive",
          contentUrl: null,
          content: {
            type: "AdaptiveCard",
            $schema: "http://adaptivecards.io/schemas/adaptive-card.json",
            version: "1.4",
            body: [
              { type: "TextBlock", text: "Heads up", weight: "bolder", size: "large", wrap: true },
              { type: "TextBlock", text: "Something happened", wrap: true },
            ],
          },
        },
      ],
    });
  });

  it("sends a card without a title", async () => {
    const teams = fakeTeams();
    await run({ teams });
    expect(await teams.requests[0]!.json()).toMatchObject({
      attachments: [{ content: { body: [{ type: "TextBlock", text: "Something happened", wrap: true }] } }],
    });
  });

  it("fails when the connection is missing", async () => {
    const teams = fakeTeams();
    const result = await run({ teams, config: { connectionId: "missing" } });
    expect(result).toEqual({ ok: false, error: "This Teams connection no longer exists." });
  });

  it("says what to do when the connection has no usable workflow URL, and sends nothing", async () => {
    const teams = fakeTeams();
    expect((await run({ teams, webhookUrl: "" })).error).toContain("enter its URL in the connection");
    expect((await run({ teams, webhookUrl: "http://example.com/hook" })).error).toContain("https://");
    expect(teams.requests).toHaveLength(0);
  });

  it("fails with what Teams answered", async () => {
    const teams = fakeTeams({ respond: () => new Response("no such workflow", { status: 404 }) });
    const result = await run({ teams });
    expect(result).toEqual({ ok: false, error: "Teams answered 404: no such workflow", retryAfterMs: undefined });
  });

  it("asks for a later try when Teams limits the rate", async () => {
    const teams = fakeTeams({
      respond: () => new Response("slow down", { status: 429, headers: { "retry-after": "7" } }),
    });
    const result = await run({ teams });
    expect(result).toMatchObject({ ok: false, retryAfterMs: 7000 });
  });

  it("does not reach the cloud metadata address, and never logs the URL", async () => {
    const teams = fakeTeams();
    const lines: string[] = [];
    const record = (message: string) => void lines.push(message);
    const logger = { debug: record, info: record, warn: record, error: record };
    await run({ teams, logger });
    const blocked = await run({
      teams: { ...teams, transport: { ...teams.transport, lookupFn: async () => [{ address: "169.254.169.254", family: 4 }] } },
      logger,
    });
    expect(blocked.ok).toBe(false);
    expect(teams.requests).toHaveLength(1);
    expect(lines.length).toBeGreaterThan(0);
    expect(lines.join("\n") + blocked.error).not.toContain("top-secret");
  });
});

describe("Teams connection test", () => {
  it("posts a test message and reports the answer", async () => {
    const teams = fakeTeams();
    const provider = createTeamsProvider(teams.transport);
    expect(await provider.testConnection!({ config: { webhookUrl: WEBHOOK_URL } })).toEqual({
      ok: true,
      message: "Teams accepted a test message. Check that it appeared in the channel.",
    });
    expect(teams.requests).toHaveLength(1);
  });

  it("reports a refusal", async () => {
    const teams = fakeTeams({ respond: () => new Response("expired", { status: 401 }) });
    const provider = createTeamsProvider(teams.transport);
    expect(await provider.testConnection!({ config: { webhookUrl: WEBHOOK_URL } })).toEqual({
      ok: false,
      message: "Teams answered 401: expired",
    });
  });
});

/**
 * The fields of an action's served config JSON Schema that carry no `x-help`
 * with a summary. The form and AI agents both read the served schema.
 */
function fieldsWithoutHelp({
  schema,
  fields,
}: {
  schema: unknown;
  fields: string[];
}): string[] {
  const json = toJsonSchema(schema as never) as {
    properties: Record<string, Record<string, unknown>>;
  };
  return fields.filter((field) => {
    const help = json.properties[field]?.["x-help"] as
      | { summary?: unknown }
      | undefined;
    return typeof help?.summary !== "string" || help.summary.length === 0;
  });
}

describe("Teams actions config field help", () => {
  it("serves x-help in the config JSON Schema for fields that need explaining", () => {
    const [postMessage] = createTeamsActions();
    const cases = [
      { schema: postMessage!.config.schema, fields: ["connectionId", "title", "body"] },
    ];
    for (const { schema, fields } of cases) {
      expect(fieldsWithoutHelp({ schema, fields })).toEqual([]);
    }
  });
});
