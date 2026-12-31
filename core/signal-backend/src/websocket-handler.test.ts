import { describe, it, expect, beforeEach, mock } from "bun:test";
import {
  createWebSocketHandler,
  type WebSocketData,
} from "../src/websocket-handler";
import { SIGNAL_BROADCAST_HOOK, SIGNAL_USER_HOOK } from "../src/hooks";
import { coreHooks, type EventBus } from "@checkstack/backend-api";
import type { Logger } from "@checkstack/common";
import type { Server, ServerWebSocket } from "bun";

describe("createWebSocketHandler", () => {
  let mockEventBus: EventBus;
  let mockLogger: Logger;
  let subscriptions: Array<{
    group: string;
    hook: unknown;
    handler: (payload: unknown) => Promise<void>;
    mode: string;
  }>;

  beforeEach(() => {
    subscriptions = [];

    mockEventBus = {
      emit: mock(async () => {}),
      subscribe: mock(async ({ pluginId: group, hook, listener: handler, options }: { pluginId: string; hook: unknown; listener: (payload: unknown) => Promise<void>; options?: { mode?: string } }) => {
        subscriptions.push({ group, hook, handler, mode: options?.mode || "" });
      }),
      shutdown: mock(async () => {}),
    } as unknown as EventBus;

    mockLogger = {
      debug: mock(() => {}),
      info: mock(() => {}),
      warn: mock(() => {}),
      error: mock(() => {}),
      child: mock(() => mockLogger),
    } as unknown as Logger;
  });

  describe("initialization", () => {
    it("should create handler with websocket configuration", () => {
      const handler = createWebSocketHandler({
        eventBus: mockEventBus,
        logger: mockLogger,
      });

      expect(handler).toHaveProperty("setServer");
      expect(handler).toHaveProperty("websocket");
      expect(handler.websocket).toHaveProperty("open");
      expect(handler.websocket).toHaveProperty("message");
      expect(handler.websocket).toHaveProperty("close");
    });

    it("should subscribe to EventBus hooks when server is set", async () => {
      const handler = createWebSocketHandler({
        eventBus: mockEventBus,
        logger: mockLogger,
      });

      const mockServer = {
        publish: mock(() => {}),
      } as unknown as Server<WebSocketData>;

      handler.setServer(mockServer);

      // Wait for async subscription setup
      await new Promise((resolve) => setTimeout(resolve, 10));

      expect(subscriptions).toHaveLength(2);
      expect(subscriptions[0].hook).toBe(SIGNAL_BROADCAST_HOOK);
      expect(subscriptions[1].hook).toBe(SIGNAL_USER_HOOK);
    });

    it("should subscribe with broadcast mode", async () => {
      const handler = createWebSocketHandler({
        eventBus: mockEventBus,
        logger: mockLogger,
      });

      const mockServer = {
        publish: mock(() => {}),
      } as unknown as Server<WebSocketData>;

      handler.setServer(mockServer);
      await new Promise((resolve) => setTimeout(resolve, 10));

      expect(subscriptions[0].mode).toBe("broadcast");
      expect(subscriptions[1].mode).toBe("broadcast");
    });
  });

  describe("websocket.open", () => {
    it("should subscribe authenticated user to broadcast and user channels", () => {
      const handler = createWebSocketHandler({
        eventBus: mockEventBus,
        logger: mockLogger,
      });

      const subscribedChannels: string[] = [];
      const mockWs = {
        data: { userId: "user-123", createdAt: Date.now() },
        subscribe: mock((channel: string) => subscribedChannels.push(channel)),
        send: mock(() => {}),
      } as unknown as ServerWebSocket<WebSocketData>;

      handler.websocket.open(mockWs);

      expect(subscribedChannels).toContain("signals:broadcast");
      expect(subscribedChannels).toContain("signals:user:user-123");
    });

    it("should subscribe anonymous user to the anonymous broadcast channel only", () => {
      const handler = createWebSocketHandler({
        eventBus: mockEventBus,
        logger: mockLogger,
      });

      const subscribedChannels: string[] = [];
      const mockWs = {
        data: { userId: undefined, createdAt: Date.now() },
        subscribe: mock((channel: string) => subscribedChannels.push(channel)),
        send: mock(() => {}),
      } as unknown as ServerWebSocket<WebSocketData>;

      handler.websocket.open(mockWs);

      expect(subscribedChannels).toEqual(["signals:broadcast:anonymous"]);
    });

    it("should send connected message with userId", () => {
      const handler = createWebSocketHandler({
        eventBus: mockEventBus,
        logger: mockLogger,
      });

      let sentMessage: string | undefined;
      const mockWs = {
        data: { userId: "user-456", createdAt: Date.now() },
        subscribe: mock(() => {}),
        send: mock((msg: string) => {
          sentMessage = msg;
        }),
      } as unknown as ServerWebSocket<WebSocketData>;

      handler.websocket.open(mockWs);

      expect(sentMessage).toBeDefined();
      const parsed = JSON.parse(sentMessage!);
      expect(parsed.type).toBe("connected");
      expect(parsed.userId).toBe("user-456");
    });

    it("should send 'anonymous' userId for unauthenticated connections", () => {
      const handler = createWebSocketHandler({
        eventBus: mockEventBus,
        logger: mockLogger,
      });

      let sentMessage: string | undefined;
      const mockWs = {
        data: { userId: undefined, createdAt: Date.now() },
        subscribe: mock(() => {}),
        send: mock((msg: string) => {
          sentMessage = msg;
        }),
      } as unknown as ServerWebSocket<WebSocketData>;

      handler.websocket.open(mockWs);

      const parsed = JSON.parse(sentMessage!);
      expect(parsed.type).toBe("connected");
      expect(parsed.userId).toBe("anonymous");
    });
  });

  describe("websocket.message", () => {
    it("should respond to ping with pong", () => {
      const handler = createWebSocketHandler({
        eventBus: mockEventBus,
        logger: mockLogger,
      });

      let sentMessage: string | undefined;
      const mockWs = {
        data: { userId: "user-123", createdAt: Date.now() },
        send: mock((msg: string) => {
          sentMessage = msg;
        }),
      } as unknown as ServerWebSocket<WebSocketData>;

      handler.websocket.message(mockWs, JSON.stringify({ type: "ping" }));

      expect(sentMessage).toBeDefined();
      const parsed = JSON.parse(sentMessage!);
      expect(parsed.type).toBe("pong");
    });

    it("should handle invalid JSON gracefully", () => {
      const handler = createWebSocketHandler({
        eventBus: mockEventBus,
        logger: mockLogger,
      });

      const mockWs = {
        data: { userId: "user-123", createdAt: Date.now() },
        send: mock(() => {}),
      } as unknown as ServerWebSocket<WebSocketData>;

      // Should not throw
      expect(() => {
        handler.websocket.message(mockWs, "invalid json {{{");
      }).not.toThrow();

      expect(mockLogger.warn).toHaveBeenCalled();
    });

    it("should ignore unknown message types", () => {
      const handler = createWebSocketHandler({
        eventBus: mockEventBus,
        logger: mockLogger,
      });

      let sentMessage: string | undefined;
      const mockWs = {
        data: { userId: "user-123", createdAt: Date.now() },
        send: mock((msg: string) => {
          sentMessage = msg;
        }),
      } as unknown as ServerWebSocket<WebSocketData>;

      handler.websocket.message(mockWs, JSON.stringify({ type: "unknown" }));

      // Should not send any response for unknown types
      expect(sentMessage).toBeUndefined();
    });
  });

  describe("websocket.close", () => {
    it("should log close event with user info", () => {
      const handler = createWebSocketHandler({
        eventBus: mockEventBus,
        logger: mockLogger,
      });

      const mockWs = {
        data: { userId: "user-789", createdAt: Date.now() },
      } as unknown as ServerWebSocket<WebSocketData>;

      handler.websocket.close(mockWs, 1000, "Normal closure");

      expect(mockLogger.debug).toHaveBeenCalled();
    });

    it("should handle anonymous user close", () => {
      const handler = createWebSocketHandler({
        eventBus: mockEventBus,
        logger: mockLogger,
      });

      const mockWs = {
        data: { userId: undefined, createdAt: Date.now() },
      } as unknown as ServerWebSocket<WebSocketData>;

      expect(() => {
        handler.websocket.close(mockWs, 1001, "Going away");
      }).not.toThrow();
    });
  });

  describe("signal relay", () => {
    it("should publish broadcast signals to broadcast channel", async () => {
      const handler = createWebSocketHandler({
        eventBus: mockEventBus,
        logger: mockLogger,
      });

      let publishedChannel: string | undefined;
      let publishedMessage: string | undefined;
      const mockServer = {
        publish: mock((channel: string, message: string) => {
          publishedChannel = channel;
          publishedMessage = message;
        }),
      } as unknown as Server<WebSocketData>;

      handler.setServer(mockServer);
      await new Promise((resolve) => setTimeout(resolve, 10));

      // Find the broadcast handler and call it
      const broadcastSubscription = subscriptions.find(
        (s) => s.hook === SIGNAL_BROADCAST_HOOK
      );
      expect(broadcastSubscription).toBeDefined();

      await broadcastSubscription!.handler({
        signalId: "test.signal",
        pluginId: "test",
        payload: { data: "test" },
        timestamp: new Date().toISOString(),
      });

      expect(publishedChannel).toBe("signals:broadcast");
      expect(publishedMessage).toBeDefined();

      const parsed = JSON.parse(publishedMessage!);
      expect(parsed.type).toBe("signal");
      expect(parsed.signalId).toBe("test.signal");
      expect(parsed.pluginId).toBe("test");
    });

    it("should publish user signals to user-specific channel", async () => {
      const handler = createWebSocketHandler({
        eventBus: mockEventBus,
        logger: mockLogger,
      });

      let publishedChannel: string | undefined;
      let publishedMessage: string | undefined;
      const mockServer = {
        publish: mock((channel: string, message: string) => {
          publishedChannel = channel;
          publishedMessage = message;
        }),
      } as unknown as Server<WebSocketData>;

      handler.setServer(mockServer);
      await new Promise((resolve) => setTimeout(resolve, 10));

      // Find the user handler and call it
      const userSubscription = subscriptions.find(
        (s) => s.hook === SIGNAL_USER_HOOK
      );
      expect(userSubscription).toBeDefined();

      await userSubscription!.handler({
        userId: "target-user",
        message: {
          signalId: "notification.received",
          pluginId: "notification",
          payload: { id: "n-1" },
          timestamp: new Date().toISOString(),
        },
      });

      expect(publishedChannel).toBe("signals:user:target-user");
      expect(publishedMessage).toBeDefined();

      const parsed = JSON.parse(publishedMessage!);
      expect(parsed.type).toBe("signal");
      expect(parsed.signalId).toBe("notification.received");
      expect(parsed.pluginId).toBe("notification");
    });
  });

  describe("anonymous relay", () => {
    const statusRule = {
      id: "healthcheck.status.read",
      resource: "healthcheck.status",
      level: "read" as const,
      pluginId: "healthcheck",
    };

    async function setup({
      anonymousRules,
      anonymousSocket = true,
    }: {
      anonymousRules: string[];
      anonymousSocket?: boolean;
    }) {
      const published: string[] = [];
      const sent: Array<{ channel: string; message: unknown }> = [];
      const lookups: number[] = [];
      const handler = createWebSocketHandler({
        eventBus: mockEventBus,
        logger: mockLogger,
        getAnonymousAccessRules: async () => {
          lookups.push(1);
          return anonymousRules;
        },
      });
      handler.setServer({
        publish: mock((channel: string, message: string) => {
          published.push(channel);
          sent.push({ channel, message: JSON.parse(message) });
        }),
      } as unknown as Server<WebSocketData>);
      await new Promise((resolve) => setTimeout(resolve, 10));
      if (anonymousSocket) {
        handler.websocket.open({
          data: { userId: undefined, createdAt: Date.now() },
          subscribe: mock(() => {}),
          send: mock(() => {}),
        } as unknown as ServerWebSocket<WebSocketData>);
      }
      const broadcast = subscriptions.find((s) => s.hook === SIGNAL_BROADCAST_HOOK)!;
      const send = (accessRule?: typeof statusRule) =>
        broadcast.handler({
          signalId: "healthcheck.run.completed",
          pluginId: "healthcheck",
          payload: { systemName: "billing-db" },
          resourceKey: "private-1",
          timestamp: "2026-01-01T00:00:00.000Z",
          ...(accessRule ? { accessRule } : {}),
        });
      return { published, sent, lookups, send };
    }

    it("keeps a run signal off anonymous sockets when the Anonymous role lacks the rule", async () => {
      const { published, send } = await setup({ anonymousRules: [] });
      await send(statusRule);
      expect(published).toEqual(["signals:broadcast"]);
    });

    it("relays it to anonymous sockets once the Anonymous role holds the rule", async () => {
      const { published, send } = await setup({
        anonymousRules: ["healthcheck.healthcheck.status.read"],
      });
      await send(statusRule);
      expect(published).toEqual(["signals:broadcast", "signals:broadcast:anonymous"]);
    });

    it("tells them that something changed, never what or where", async () => {
      const { sent, send } = await setup({
        anonymousRules: ["healthcheck.healthcheck.status.read"],
      });
      await send(statusRule);
      const [signedIn, anonymous] = sent;
      expect(signedIn!.message).toMatchObject({
        payload: { systemName: "billing-db" },
        resourceKey: "private-1",
      });
      expect(anonymous).toEqual({
        channel: "signals:broadcast:anonymous",
        message: {
          type: "signal",
          signalId: "healthcheck.run.completed",
          pluginId: "healthcheck",
          timestamp: "2026-01-01T00:00:00.000Z",
        },
      });
    });

    it("never relays a signal without a declared rule to anonymous sockets", async () => {
      const { published, send } = await setup({ anonymousRules: ["*"] });
      await send();
      expect(published).toEqual(["signals:broadcast"]);
    });

    it("skips the anonymous-rules lookup while no anonymous socket is open", async () => {
      const { published, lookups, send } = await setup({
        anonymousRules: ["healthcheck.healthcheck.status.read"],
        anonymousSocket: false,
      });
      await send(statusRule);
      expect(published).toEqual(["signals:broadcast"]);
      expect(lookups).toHaveLength(0);
    });
  });

  describe("checking sign-ins again", () => {
    async function setup() {
      const signedIn = new Map<string, string>();
      let unavailable = false;
      const checks: string[] = [];
      const handler = createWebSocketHandler({
        eventBus: mockEventBus,
        logger: mockLogger,
        resolveUserId: async (request) => {
          const session = request.headers.get("cookie")!;
          checks.push(session);
          await Promise.resolve();
          if (unavailable) throw new Error("database restart");
          return signedIn.get(session);
        },
      });
      handler.setServer({ publish: () => 0 } as unknown as Server<WebSocketData>);
      await new Promise((resolve) => setTimeout(resolve, 10));
      const open = ({ userId, session }: { userId?: string; session: string }) => {
        const closed: number[] = [];
        if (userId) signedIn.set(session, userId);
        const ws = {
          data: {
            userId,
            createdAt: 0,
            ...(userId
              ? { request: new Request("http://x", { headers: { cookie: session } }) }
              : {}),
          },
          subscribe: () => {},
          send: () => 0,
          close: (code: number) => {
            closed.push(code);
            handler.websocket.close(ws, code, "");
          },
        } as unknown as ServerWebSocket<WebSocketData>;
        handler.websocket.open(ws);
        return closed;
      };
      const revoked = subscriptions.find((s) => s.hook === coreHooks.signInsRevoked)!;
      return {
        handler,
        open,
        checks,
        signedIn,
        revoked,
        setUnavailable: (value: boolean) => (unavailable = value),
      };
    }

    it("closes only the sockets of a revoked sign-in, on every instance", async () => {
      const { open, signedIn, revoked, handler, checks } = await setup();
      const stolen = open({ userId: "u1", session: "laptop" });
      const own = open({ userId: "u1", session: "phone" });
      const guest = open({ session: "none" });
      expect(revoked.mode).toBe("broadcast");

      signedIn.delete("laptop");
      await revoked.handler({});
      expect(stolen).toEqual([1008]);
      expect(own).toEqual([]);
      expect(guest).toEqual([]);

      // A closed socket is not asked about again.
      checks.length = 0;
      await handler.recheckSignIns();
      expect(checks).toEqual(["phone"]);
      handler.stop();
    });

    it("closes a socket whose session now belongs to someone else", async () => {
      const { open, signedIn, handler } = await setup();
      const closed = open({ userId: "u1", session: "s" });
      signedIn.set("s", "u2");
      await handler.recheckSignIns();
      expect(closed).toEqual([1008]);
      handler.stop();
    });

    it("keeps the sockets while nobody can answer", async () => {
      const { open, handler, setUnavailable } = await setup();
      const closed = open({ userId: "u1", session: "s" });
      setUnavailable(true);
      await handler.recheckSignIns();
      expect(closed).toEqual([]);
      handler.stop();
    });

    it("a revocation during a check leads to one more check, not to one each", async () => {
      const { open, handler, signedIn, checks } = await setup();
      const closed = open({ userId: "u1", session: "s" });
      const first = handler.recheckSignIns();
      signedIn.delete("s");
      const later = [1, 2, 3].map(() => handler.recheckSignIns());
      await Promise.all([first, ...later]);
      expect(closed).toEqual([1008]);
      expect(checks.length).toBeLessThanOrEqual(2);
      handler.stop();
    });
  });
});
