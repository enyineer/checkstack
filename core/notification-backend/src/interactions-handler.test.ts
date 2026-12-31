import { Versioned } from "@checkstack/common";
import { type NotificationInteractionHandler, type NotificationInteractionOutcome, type NotificationStrategy, type NotificationStrategyRegistry } from "@checkstack/notification-backend-api";
import { describe, expect, it } from "bun:test";
import { z } from "zod";
import { ORPCError } from "@orpc/server";
import type { RpcClient } from "@checkstack/backend-api";
import type { Logger } from "@checkstack/common";
import { createAcknowledgeActionRegistry } from "./acknowledge-actions";
import {
  buildLinkUrl,
  createInteractionsHandler,
  outcomeFromError,
} from "./interactions-handler";
import {
  createFakeVerificationService,
  createMemoryInteractionStore,
} from "./test-doubles";
import { CHAT_LINK_PURPOSE, clickerPrincipalId } from "./chat-link";
import { teamChannelRecipient } from "./team-channels";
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
    label: "Fake chat",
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
  rateLimited = false,
  issueLimitPerUser,
  knownUsers = { recipient: { name: "Rita Recipient", email: "rita@acme.com" } },
}: {
  issueLimitPerUser?: number;
  execute?: (args: { userId: string }) => Promise<{ status: "done" | "already-done"; message: string }>;
  enabled?: boolean;
  rateLimited?: boolean;
  knownUsers?: Record<string, { name: string; email?: string }>;
} = {}) {
  const interactions = createMemoryInteractionStore();
  const verification = createFakeVerificationService({
    now: () => NOW,
    rateLimited,
    issueLimitPerUser,
  });
  const acknowledgeActions = createAcknowledgeActionRegistry();
  const executed: Array<{ userId: string; params: unknown; clientUser: string }> = [];
  acknowledgeActions.extensionPoint({
    plugin: { pluginId: "triage" } as never,
  }).register({
      id: "triage.acknowledge",
      label: "Acknowledge",
      params: new Versioned({ version: 1, schema: z.object({ systemIds: z.array(z.string()).min(1) }) }),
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
    getStrategy: ({ qualifiedId: id }: { qualifiedId: string }) => (id === QID ? strategy : undefined),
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
    rpcClientAsUser: async ({ userId }) => stubRpcClient({ forPlugin: () => ({}), actingAs: userId }),
    verification,
    getUser: async ({ userId }) => knownUsers[userId],
    logger,
    getBaseUrl: () => "https://cs.example.com/",
    now: () => NOW,
    postFollowUp: async (args) => {
      followUps.push(args);
    },
  });
  return { handler, interactions, executed, followUps, verification };
}

async function seedHandle({
  interactions,
  expiresAt = new Date(NOW.getTime() + 3_600_000),
  recipient = "recipient",
}: {
  interactions: ReturnType<typeof createMemoryInteractionStore>;
  expiresAt?: Date;
  recipient?: string;
}): Promise<string> {
  const handles = await interactions.createActions({
    actionId: "triage.acknowledge",
    params: { systemIds: ["s1"] },
    paramsVersion: 1,
    strategyQualifiedId: QID,
    recipients: [{ userId: recipient, notificationId: null }],
    expiresAt,
  });
  return handles.get(recipient)!;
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

  it("an unmapped clicker gets a private code bound to the button's recipient, and nothing runs", async () => {
    const { handler, executed, interactions, verification } = setup();
    const handle = await seedHandle({ interactions });
    const result = await outcome(await click({ handler, action: handle }));
    expect(result.status).toBe("unlinked");
    expect(executed).toHaveLength(0);

    const [issued] = verification.issued;
    expect(issued?.input).toMatchObject({
      userId: "recipient",
      purpose: CHAT_LINK_PURPOSE,
      subject: `${QID}:U-SLACK-1`,
      context: { strategyId: QID, externalUserId: "U-SLACK-1", displayName: "Ada" },
      ttlMs: 15 * 60_000,
    });
    const linkUrl = buildLinkUrl({
      baseUrl: "https://cs.example.com/",
      challengeId: issued!.challengeId,
    });
    expect(result).toMatchObject({ linkUrl });
    const message = (result as { message: string }).message;
    expect(message).toContain("Rita Recipient (rita@acme.com)");
    expect(message).toContain(linkUrl);
    // The code is shown to the clicker, formatted for reading.
    expect(message).toContain(
      `${issued!.code.slice(0, 3)} ${issued!.code.slice(3)}`,
    );
    expect(message).toContain("15 minutes");
  });

  it("a click on a button whose recipient no longer exists issues nothing", async () => {
    const { handler, interactions, verification } = setup({ knownUsers: {} });
    const handle = await seedHandle({ interactions });
    const result = await outcome(await click({ handler, action: handle }));
    expect(result.status).toBe("expired");
    expect(verification.issued).toHaveLength(0);
  });

  it("a rate-limited link code replies with when to try again", async () => {
    const { handler, interactions } = setup({ rateLimited: true });
    const handle = await seedHandle({ interactions });
    const result = await outcome(await click({ handler, action: handle }));
    expect(result).toEqual({
      status: "failed",
      message:
        "Too many link codes were requested for this account. Try again in 2 minutes.",
    });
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
      paramsVersion: 1,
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

describe("team channel buttons (no single recipient)", () => {
  it("an unlinked click issues a code bound to the CLICKER, with the clicker in the link", async () => {
    const { handler, interactions, verification, executed } = setup();
    const handle = await seedHandle({ interactions, recipient: teamChannelRecipient("ch-1") });
    const result = await outcome(await click({ handler, action: handle }));
    expect(result.status).toBe("unlinked");
    expect(executed).toHaveLength(0);
    const [issued] = verification.issued;
    expect(issued?.input.userId).toBe(
      clickerPrincipalId({ strategyId: QID, externalUserId: "U-SLACK-1" }),
    );
    expect(issued?.input.subject).toBe(`${QID}:U-SLACK-1`);
    expect((result as { linkUrl: string }).linkUrl).toBe(
      buildLinkUrl({
        baseUrl: "https://cs.example.com/",
        challengeId: issued!.challengeId,
        clicker: `${QID}:U-SLACK-1`,
      }),
    );
  });

  it("L4: the first reply carries a link but NO code", async () => {
    const { handler, interactions, verification } = setup();
    const handle = await seedHandle({ interactions, recipient: teamChannelRecipient("ch-1") });
    const result = await outcome(await click({ handler, action: handle }));
    const [issued] = verification.issued;
    const message = (result as { message: string }).message;
    expect(message).not.toContain(issued!.code);
    expect(message).not.toContain(`${issued!.code.slice(0, 3)} ${issued!.code.slice(3)}`);
  });

  it("L4: after a claim, the next click gets a code bound to the CLAIMING user, naming them", async () => {
    const { handler, interactions, verification, executed } = setup({
      knownUsers: { ada: { name: "Ada Admin", email: "ada@acme.com" } },
    });
    const handle = await seedHandle({ interactions, recipient: teamChannelRecipient("ch-1") });
    await interactions.claimChatLink({
      strategyQualifiedId: QID,
      externalUserId: "U-SLACK-1",
      userId: "ada",
      expiresAt: new Date(NOW.getTime() + 60_000),
    });
    const result = await outcome(await click({ handler, action: handle, id: "evt-2" }));
    expect(result.status).toBe("unlinked");
    expect(executed).toHaveLength(0);
    const issued = verification.issued.at(-1);
    // Bound to the claimant: only Ada's session can redeem it.
    expect(issued?.input.userId).toBe("ada");
    expect(issued?.input.subject).toBe(`${QID}:U-SLACK-1`);
    const message = (result as { message: string }).message;
    // The chat account sees whom it would act as, and the code.
    expect(message).toContain("Ada Admin (ada@acme.com)");
    expect(message).toContain(`${issued!.code.slice(0, 3)} ${issued!.code.slice(3)}`);
    // A personal link (no clicker): the confirm goes through Ada's own check.
    expect((result as { linkUrl: string }).linkUrl).toBe(
      buildLinkUrl({ baseUrl: "https://cs.example.com/", challengeId: issued!.challengeId }),
    );
    // The claim is spent.
    expect(interactions.claims.size).toBe(0);
  });

  it("L4: an expired claim falls back to a fresh claim link", async () => {
    const { handler, interactions, verification } = setup({
      knownUsers: { ada: { name: "Ada Admin" } },
    });
    const handle = await seedHandle({ interactions, recipient: teamChannelRecipient("ch-1") });
    await interactions.claimChatLink({
      strategyQualifiedId: QID,
      externalUserId: "U-SLACK-1",
      userId: "ada",
      expiresAt: new Date(NOW.getTime() - 1),
    });
    await click({ handler, action: handle });
    expect(verification.issued.at(-1)?.input.userId).toBe(
      clickerPrincipalId({ strategyId: QID, externalUserId: "U-SLACK-1" }),
    );
  });

  it("the link-code budget is per clicker: one busy clicker never blocks another", async () => {
    const { handler, interactions } = setup({ issueLimitPerUser: 2 });
    const handle = await seedHandle({ interactions, recipient: teamChannelRecipient("ch-1") });
    const statuses: string[] = [];
    for (let i = 0; i < 3; i++) {
      statuses.push(
        (await outcome(await click({ handler, action: handle, user: "U-A", id: `a-${i}` }))).status,
      );
    }
    expect(statuses).toEqual(["unlinked", "unlinked", "failed"]);
    // Another person clicking the same channel's button still gets a code.
    expect(
      (await outcome(await click({ handler, action: handle, user: "U-B", id: "b-0" }))).status,
    ).toBe("unlinked");
  });

  it("a linked clicker acts as their own user on a team button", async () => {
    const { handler, interactions, executed } = setup();
    interactions.identities.push({
      strategyQualifiedId: QID,
      externalUserId: "U-SLACK-1",
      userId: "ada",
      displayName: null,
      linkedAt: NOW,
    });
    const handle = await seedHandle({ interactions, recipient: teamChannelRecipient("ch-1") });
    expect((await outcome(await click({ handler, action: handle }))).status).toBe("done");
    expect(executed[0]?.userId).toBe("ada");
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
    expect(buildLinkUrl({ baseUrl: "https://a.b/", challengeId: "r1" })).toBe(
      "https://a.b/settings/notifications/chat-accounts?linkChannel=r1",
    );
    expect(buildLinkUrl({ baseUrl: undefined, challengeId: "r1" })).toBe(
      "/settings/notifications/chat-accounts?linkChannel=r1",
    );
  });
});
