/**
 * Contract tests: the Backstage strategy against an in-process stub of the
 * Backstage backend (notifications and catalog APIs).
 *
 * The Backstage URL is admin-configured, so the stub IS the Backstage: the
 * strategy's `egress` seam addresses it through a fake host (the SSRF guard
 * denies loopback, also as an IP literal) and connects that host to the real
 * 127.0.0.1 stub over real HTTP.
 */
import { type NotificationPayload } from "@checkstack/notification-backend-api";
import { afterAll, afterEach, beforeAll, describe, expect, it } from "bun:test";
import {
  createMockLogger,
  describeItInProcess,
  startTestHttpServer,
  type TestHttpServer,
} from "@checkstack/test-utils-backend";
import type { Logger } from "@checkstack/backend-api";

import { lookupCatalogUser, searchCatalogGroups } from "./catalog";
import { createBackstageStrategy, UPDATE_TOPIC } from "./index";

const logger = createMockLogger() as Logger;
const HOST = "backstage.it.example";
const json = (body: unknown, status = 200) =>
  new Response(JSON.stringify(body), { status, headers: { "Content-Type": "application/json" } });

const notification: NotificationPayload = {
  title: "Checkout down",
  body: "p95 above **5s**",
  importance: "critical",
  type: "healthcheck.alert",
  alertType: "healthcheck.system-health",
  action: { label: "Open incident", url: "https://checkstack.example.test/incidents/1" },
  fields: [{ name: "Region", value: "eu" }],
};

describeItInProcess("notification-backstage: Backstage contract (stub)", () => {
  let stub: TestHttpServer;
  let strategy: ReturnType<typeof createBackstageStrategy>;
  let baseUrl: string;

  const egress = () => ({
    lookupFn: async () => [{ address: "93.184.216.34", family: 4 }],
    fetchImpl: ((input: RequestInfo | URL, init?: RequestInit) =>
      fetch(String(input).replace(HOST, "127.0.0.1"), init)) as typeof fetch,
  });

  beforeAll(() => {
    stub = startTestHttpServer();
    baseUrl = `http://${HOST}:${stub.port}`;
    strategy = createBackstageStrategy({ egress: egress() });
  });
  afterAll(async () => {
    await stub.stop();
  });
  afterEach(() => {
    stub.clear();
    stub.setHandler(() => new Response("ok"));
  });

  const send = ({
    contact = "user:default/jane.doe",
    override = {},
    config = { baseUrl: `${baseUrl}/`, token: "static-token" },
  }: {
    contact?: string;
    override?: Partial<NotificationPayload>;
    config?: { baseUrl?: string; token?: string };
  } = {}) =>
    strategy.send({
      user: { userId: "u1" },
      contact,
      notification: { ...notification, ...override },
      strategyConfig: config as never,
      userConfig: undefined,
      layoutConfig: undefined,
      logger,
    });

  it("POSTs /api/notifications/notifications with a bearer token to an entity recipient", async () => {
    stub.setHandler(() => json([{ id: "notif-1" }]));
    const result = await send();
    expect(result).toEqual({ success: true, externalId: "notif-1" });
    const req = stub.requests[0]!;
    expect(req.method).toBe("POST");
    expect(req.path).toBe("/api/notifications/notifications");
    expect(req.headers.authorization).toBe("Bearer static-token");
    expect(req.headers["content-type"]).toBe("application/json");
    expect(req.json).toEqual({
      recipients: { type: "entity", entityRef: "user:default/jane.doe" },
      payload: {
        title: "Checkout down",
        description: expect.stringContaining("above"),
        link: "https://checkstack.example.test/incidents/1",
        severity: "critical",
        topic: "checkstack.healthcheck.system-health",
      },
    });
    expect((req.json as { payload: { description: string } }).payload.description).toContain("Region");
  });

  it.each([
    ["info", "normal"],
    ["warning", "high"],
    ["critical", "critical"],
  ] as const)("maps importance %s to Backstage severity %s", async (importance, severity) => {
    await send({ override: { importance } });
    expect((stub.requests[0]!.json as { payload: { severity: string } }).payload.severity).toBe(severity);
  });

  it("addresses a group ref for team channels", async () => {
    await send({ contact: "group:default/platform-team" });
    expect((stub.requests[0]!.json as { recipients: unknown }).recipients).toEqual({
      type: "entity",
      entityRef: "group:default/platform-team",
    });
  });

  it("uses the thread key as `scope` (one inbox entry per thread, updated in place) and the update topic for follow-ups", async () => {
    stub.setHandler(() => json([{ id: "notif-7" }]));
    const start = await send({ override: { thread: { event: "start", key: "incident.42" } } });
    expect(start.threadRoot).toEqual({ externalId: "notif-7" });
    const first = stub.requests[0]!.json as { payload: { scope?: string; topic: string } };
    expect(first.payload.scope).toBe("incident.42");
    expect(first.payload.topic).toBe("checkstack.healthcheck.system-health");

    stub.clear();
    await send({ override: { thread: { event: "update", key: "incident.42", root: start.threadRoot } } });
    const second = stub.requests[0]!.json as { payload: { scope?: string; topic: string } };
    expect(second.payload.scope).toBe("incident.42");
    expect(second.payload.topic).toBe(UPDATE_TOPIC);
  });

  it("surfaces Backstage's status and error body (401 bad token / 403 / 404)", async () => {
    stub.setHandler(() => json({ error: { name: "AuthenticationError", message: "Illegal token" } }, 401));
    const result = await send();
    expect(result.success).toBe(false);
    expect(result.error).toContain("Backstage API error: 401");
    expect(result.error).toContain("Illegal token");
    stub.setHandler(() => new Response("not here", { status: 404 }));
    expect((await send()).error).toBe("Backstage API error: 404 - not here");
  });

  it("accepts a non-JSON 2xx body (notification still delivered)", async () => {
    stub.setHandler(() => new Response("accepted", { status: 200 }));
    expect(await send()).toEqual({ success: true });
  });

  it("does not follow redirects", async () => {
    stub.setHandler(() => new Response(null, { status: 302, headers: { Location: "http://169.254.169.254/" } }));
    const result = await send();
    expect(result.success).toBe(false);
    expect(stub.requests).toHaveLength(1);
  });

  it("reports an unreachable Backstage as a delivery error", async () => {
    const result = await send({ config: { baseUrl: `http://${HOST}:1`, token: "t" } });
    expect(result.success).toBe(false);
    expect(result.error).toBeTruthy();
  });

  it("blocks a loopback Backstage URL by SSRF policy (default egress)", async () => {
    const guarded = createBackstageStrategy();
    const result = await guarded.send({
      user: { userId: "u1" },
      contact: "user:default/jane.doe",
      notification,
      strategyConfig: { baseUrl: stub.url, token: "t" } as never,
      userConfig: undefined,
      layoutConfig: undefined,
      logger,
    });
    expect(result.success).toBe(false);
    expect(result.error).toContain("private/internal/reserved");
    expect(stub.requests).toHaveLength(0);
  });

  it("refuses an unconfigured instance and a malformed recipient without calling out", async () => {
    expect((await send({ config: {} })).error).toBe("Backstage is not configured. Please configure baseUrl and token.");
    expect((await send({ contact: "component:default/x" })).error).toBe("Not a Backstage user or group ref: component:default/x");
    expect(stub.requests).toHaveLength(0);
  });

  describe("catalog reads", () => {
    const args = () => ({
      baseUrl,
      token: "static-token",
      fetchFn: egress().fetchImpl,
      logger,
    });

    it("looks a user up at /api/catalog/entities/by-name/user/<namespace>/<name>", async () => {
      stub.setHandler(() =>
        json({
          kind: "User",
          metadata: { name: "jane.doe", namespace: "default" },
          spec: { profile: { email: "jane@example.test", displayName: "Jane Doe" } },
        }),
      );
      const entry = await lookupCatalogUser({
        ...args(),
        address: { entityRef: "user:default/jane.doe" },
        fields: ["spec.profile.email"],
      });
      expect(entry).toBeDefined();
      expect(stub.requests[0]!.path).toBe("/api/catalog/entities/by-name/user/default/jane.doe");
      expect(stub.requests[0]!.headers.authorization).toBe("Bearer static-token");
    });

    it("answers undefined for an unknown user (404)", async () => {
      stub.setHandler(() => new Response("{}", { status: 404 }));
      expect(
        await lookupCatalogUser({ ...args(), address: { entityRef: "user:default/nobody" }, fields: [] }),
      ).toBeUndefined();
    });

    it("searches groups with kind=group, a full-text term and a name ordering", async () => {
      stub.setHandler(() =>
        json({
          items: [
            { kind: "Group", metadata: { name: "platform-team", namespace: "default" }, spec: { profile: { displayName: "Platform" } } },
          ],
          pageInfo: {},
        }),
      );
      const options = await searchCatalogGroups({ ...args(), query: "plat" });
      expect(options).toEqual([
        { address: { entityRef: "group:default/platform-team" }, label: "group:default/platform-team", description: "Platform" },
      ]);
      const url = new URL(stub.requests[0]!.url);
      expect(url.pathname).toBe("/api/catalog/entities/by-query");
      expect(url.searchParams.get("filter")).toBe("kind=group");
      expect(url.searchParams.get("fullTextFilterTerm")).toBe("plat");
      expect(url.searchParams.get("orderField")).toBe("metadata.name,asc");
    });

    it("throws with the HTTP status when the catalog refuses", async () => {
      stub.setHandler(() => json({ error: "forbidden" }, 403));
      await expect(searchCatalogGroups({ ...args(), query: "" })).rejects.toThrow("HTTP 403");
    });
  });
});
