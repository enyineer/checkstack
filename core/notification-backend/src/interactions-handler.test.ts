import { describe, expect, it } from "bun:test";
import { z } from "zod";
import { ORPCError } from "@orpc/server";
import type {
  Logger,
  NotificationInteractionHandler,
  NotificationInteractionOutcome,
  NotificationStrategy,
  NotificationStrategyRegistry,
  RpcClient,
} from "@checkstack/backend-api";
import { createAcknowledgeActionRegistry } from "./acknowledge-actions";
import {
  buildLinkUrl,
  createInteractionsHandler,
  outcomeFromError,
} from "./interactions-handler";
import { createMemoryInteractionStore } from "./test-doubles";
import type { StrategyService } from "./strategy-service";
import { stubRpcClient } from "@checkstack/test-utils-backend";

const QID = "notification-fake.fake";
const NOW = new Date("2026-03-01T10:00:00Z");
const logger = { debug() {}, info() {}, warn() {}, error() {} } as unknown as Logger;

type Reply = { outcome: NotificationInteractionOutcome };

/** A platform that "verifies" a header and replies with the outcome as JSON. */
function fakeStrategy(): NotificationStrategy<unknown, unknown, unknown> {
  return {
    qualifiedId: QID,
    displayName: "Fake chat",
    interactions: {
      isEnabled: () => true,
      handle: async ({ request }: Parameters<NotificationInteractionHandler["handle"]>[0]) => {
        if (request.headers.get("x-sig") !== "valid") {
          return {
            kind: "respond",
            response: { status: 401, body: "bad signature" },
          };
        }
        const body = JSON.parse(request.rawBody) as {
          action: string;
          user: string;
          id: string;
        };
        return {
          kind: "acknowledge",
          actionId: body.action,
          actor: { externalUserId: body.user, displayName: "Ada" },
          replayKey: `fake:${body.id}`,
          reply: (outcome: NotificationInteractionOutcome) => ({
            status: 200,
            body: JSON.stringify({ outcome } satisfies Reply),
          }),
        };
      },
    },
  } as unknown as NotificationStrategy<unknown, unknown, unknown>;
}

function setup({
  execute,
  enabled = true,
}: {
  execute?: (args: { userId: string }) => Promise<{ status: "done" | "already-done"; message: string }>;
  enabled?: boolean;
} = {}) {
  const interactions = createMemoryInteractionStore();
  const acknowledgeActions = createAcknowledgeActionRegistry();
  const executed: Array<{ userId: string; params: unknown; clientUser: string }> = [];
  acknowledgeActions.extensionPoint({
    plugin: { pluginId: "triage" } as never,
  }).registerAction({
      id: "triage.acknowledge",
      paramsSchema: z.object({ systemIds: z.array(z.string()).min(1) }),
      execute: async ({ params, userId, rpcClient }) => {
        executed.push({
          userId,
          params,
          clientUser: (rpcClient as unknown as { actingAs: string }).actingAs,
        });
        if (execute) return execute({ userId });
        return { status: "done", message: "Acknowledged 1 system." };
      },
    });
  const strategy = fakeStrategy();
  const registry = {
    getStrategy: (id: string) => (id === QID ? strategy : undefined),
    getStrategies: () => [strategy],
  } as unknown as NotificationStrategyRegistry;
  const strategyService = {
    getStrategyMeta: async () => ({ enabled }),
    getStrategyConfig: async () => ({ signingSecret: "x" }),
  } as unknown as StrategyService;
  const followUps: unknown[] = [];
  const handler = createInteractionsHandler({
    strategyRegistry: registry,
    strategyService,
    interactions,
    acknowledgeActions,
    rpcClientAsUser: async (userId) => stubRpcClient({ forPlugin: () => ({}), actingAs: userId }),
    logger,
    getBaseUrl: () => "https://cs.example.com/",
    now: () => NOW,
    postFollowUp: async (args) => {
      followUps.push(args);
    },
  });
  return { handler, interactions, executed, followUps };
}

async function seedHandle({
  interactions,
  expiresAt = new Date(NOW.getTime() + 3_600_000),
}: {
  interactions: ReturnType<typeof createMemoryInteractionStore>;
  expiresAt?: Date;
}): Promise<string> {
  const handles = await interactions.createActions({
    actionId: "triage.acknowledge",
    params: { systemIds: ["s1"] },
    strategyQualifiedId: QID,
    recipients: [{ userId: "recipient", notificationId: null }],
    expiresAt,
  });
  return handles.get("recipient")!;
}

function click({
  handler,
  action,
  user = "U-SLACK-1",
  id = "evt-1",
  sig = "valid",
  method = "POST",
}: {
  handler: (req: Request) => Promise<Response>;
  action: string;
  user?: string;
  id?: string;
  sig?: string;
  method?: string;
}): Promise<Response> {
  return handler(
    new Request(`https://cs.example.com/api/notification/interactions/${QID}`, {
      method,
      headers: { "x-sig": sig, "content-type": "application/json" },
      ...(method === "POST" ? { body: JSON.stringify({ action, user, id }) } : {}),
    }),
  );
}

async function outcome(res: Response): Promise<NotificationInteractionOutcome> {
  return ((await res.json()) as Reply).outcome;
}

describe("interactions handler", () => {
  it("rejects non-POST, unknown strategies and disabled channels", async () => {
    const { handler } = setup();
    expect((await click({ handler, action: "x", method: "GET" })).status).toBe(405);
    const unknown = await handler(
      new Request("https://cs.example.com/api/notification/interactions/nope.nope", {
        method: "POST",
        body: "{}",
      }),
    );
    expect(unknown.status).toBe(404);
    const disabled = setup({ enabled: false });
    expect((await click({ handler: disabled.handler, action: "x" })).status).toBe(404);
  });

  it("returns the strategy's own response for a failed signature and does nothing else", async () => {
    const { handler, executed, interactions } = setup();
    const handle = await seedHandle({ interactions });
    interactions.identities.push({
      strategyQualifiedId: QID,
      externalUserId: "U-SLACK-1",
      userId: "ada",
      displayName: null,
      linkedAt: NOW,
    });
    const res = await click({ handler, action: handle, sig: "forged" });
    expect(res.status).toBe(401);
    expect(executed).toHaveLength(0);
  });

  it("maps a linked clicker to their user and runs the action AS that user", async () => {
    const { handler, executed, interactions } = setup();
    const handle = await seedHandle({ interactions });
    interactions.identities.push({
      strategyQualifiedId: QID,
      externalUserId: "U-SLACK-1",
      userId: "ada",
      displayName: null,
      linkedAt: NOW,
    });
    const result = await outcome(await click({ handler, action: handle }));
    expect(result.status).toBe("done");
    expect(executed).toEqual([
      { userId: "ada", params: { systemIds: ["s1"] }, clientUser: "ada" },
    ]);
  });

  it("an unmapped clicker gets a link prompt and a link request, and nothing runs", async () => {
    const { handler, executed, interactions } = setup();
    const handle = await seedHandle({ interactions });
    const result = await outcome(await click({ handler, action: handle }));
    expect(result.status).toBe("unlinked");
    expect(executed).toHaveLength(0);
    const [request] = [...interactions.linkRequests.values()];
    expect(request?.externalUserId).toBe("U-SLACK-1");
    expect(result).toMatchObject({
      linkUrl: buildLinkUrl({ baseUrl: "https://cs.example.com/", requestId: request!.id }),
    });
    expect((result as { linkUrl: string }).linkUrl).toContain(`linkChannel=${request!.id}`);
    expect((result as { message: string }).message).toContain("Link your Fake chat account");
  });

  it("is idempotent against replays: the same signed delivery runs once", async () => {
    const { handler, executed, interactions } = setup();
    const handle = await seedHandle({ interactions });
    interactions.identities.push({
      strategyQualifiedId: QID,
      externalUserId: "U-SLACK-1",
      userId: "ada",
      displayName: null,
      linkedAt: NOW,
    });
    expect((await outcome(await click({ handler, action: handle, id: "e1" }))).status).toBe("done");
    expect((await outcome(await click({ handler, action: handle, id: "e1" }))).status).toBe("already-done");
    expect(executed).toHaveLength(1);
    // A genuinely new click (new delivery id) is processed again by the action.
    expect((await outcome(await click({ handler, action: handle, id: "e2" }))).status).toBe("done");
    expect(executed).toHaveLength(2);
  });

  it("expired, unknown and malformed handles reply expired", async () => {
    const { handler, interactions } = setup();
    const expired = await seedHandle({
      interactions,
      expiresAt: new Date(NOW.getTime() - 1),
    });
    expect((await outcome(await click({ handler, action: expired, id: "a" }))).status).toBe("expired");
    expect(
      (await outcome(await click({ handler, action: "00000000-0000-4000-8000-000000000000", id: "b" }))).status,
    ).toBe("expired");
    expect((await outcome(await click({ handler, action: "not-a-uuid", id: "c" }))).status).toBe("expired");
  });

  it("a handle minted for another channel is rejected", async () => {
    const { handler, interactions } = setup();
    const handles = await interactions.createActions({
      actionId: "triage.acknowledge",
      params: { systemIds: ["s1"] },
      strategyQualifiedId: "notification-other.other",
      recipients: [{ userId: "r", notificationId: null }],
      expiresAt: new Date(NOW.getTime() + 1000),
    });
    expect(
      (await outcome(await click({ handler, action: handles.get("r")! }))).status,
    ).toBe("expired");
  });

  it("authorization comes from the real procedure: FORBIDDEN becomes a forbidden reply", async () => {
    const { handler, interactions } = setup({
      execute: async () => {
        throw new ORPCError("FORBIDDEN");
      },
    });
    const handle = await seedHandle({ interactions });
    interactions.identities.push({
      strategyQualifiedId: QID,
      externalUserId: "U-SLACK-1",
      userId: "viewer",
      displayName: null,
      linkedAt: NOW,
    });
    expect((await outcome(await click({ handler, action: handle }))).status).toBe("forbidden");
  });

  it("unexpected errors reply failed without leaking the error text", async () => {
    const { handler, interactions } = setup({
      execute: async () => {
        throw new Error("password=hunter2 connection string");
      },
    });
    const handle = await seedHandle({ interactions });
    interactions.identities.push({
      strategyQualifiedId: QID,
      externalUserId: "U-SLACK-1",
      userId: "ada",
      displayName: null,
      linkedAt: NOW,
    });
    const result = await outcome(await click({ handler, action: handle }));
    expect(result.status).toBe("failed");
    expect(JSON.stringify(result)).not.toContain("hunter2");
  });
});

describe("outcomeFromError", () => {
  it("maps ORPC codes", () => {
    expect(outcomeFromError({ error: new ORPCError("FORBIDDEN") }).status).toBe("forbidden");
    expect(outcomeFromError({ error: new ORPCError("UNAUTHORIZED") }).status).toBe("forbidden");
    expect(outcomeFromError({ error: new ORPCError("NOT_FOUND") }).status).toBe("failed");
    expect(outcomeFromError({ error: new Error("x") }).status).toBe("failed");
  });
});

describe("buildLinkUrl", () => {
  it("is absolute with a base URL and relative without", () => {
    expect(buildLinkUrl({ baseUrl: "https://a.b/", requestId: "r1" })).toBe(
      "https://a.b/settings/notifications?linkChannel=r1",
    );
    expect(buildLinkUrl({ baseUrl: undefined, requestId: "r1" })).toBe(
      "/settings/notifications?linkChannel=r1",
    );
  });
});
