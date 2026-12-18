/**
 * Real-protocol tests: the Gotify strategy against a real Gotify server.
 *
 * The strategy's SSRF guard denies loopback addresses (also as IP literals) by
 * policy, and the compose server listens on 127.0.0.1. Tests therefore address
 * it as `GOTIFY_NAME`, and use the strategy's `egress` seam: a DNS stub that
 * resolves that name to a public IP for the guard, and a `fetch` that connects
 * the name to the real server. The request still goes over real HTTP to Gotify.
 */
import { type NotificationPayload } from "@checkstack/notification-backend-api";
import { afterAll, beforeAll, describe, expect, it } from "bun:test";
import { createMockLogger, describeItService, itServices } from "@checkstack/test-utils-backend";
import type { Logger } from "@checkstack/backend-api";

import { createGotifyStrategy } from "./index";

const logger = createMockLogger() as Logger;
const { url, adminUser, adminPassword } = itServices.gotify;
const adminAuth = `Basic ${Buffer.from(`${adminUser}:${adminPassword}`).toString("base64")}`;

const GOTIFY_NAME = "gotify.it.example";
const GOTIFY_URL = `http://${GOTIFY_NAME}:${itServices.gotify.port}`;

const strategy = createGotifyStrategy({
  egress: {
    lookupFn: async () => [{ address: "93.184.216.34", family: 4 }],
    fetchImpl: ((input: RequestInfo | URL, init?: RequestInit) =>
      fetch(String(input).replace(GOTIFY_NAME, itServices.gotify.host), init)) as typeof fetch,
  },
});

interface GotifyMessage {
  id: number;
  appid: number;
  title: string;
  message: string;
  priority: number;
  extras?: Record<string, Record<string, unknown>>;
}

async function admin<T>({ path, method = "GET", body }: { path: string; method?: string; body?: unknown }): Promise<T> {
  const response = await fetch(`${url}${path}`, {
    method,
    headers: { Authorization: adminAuth, "Content-Type": "application/json" },
    ...(body === undefined ? {} : { body: JSON.stringify(body) }),
  });
  if (!response.ok) throw new Error(`gotify ${method} ${path} -> ${response.status}`);
  return (response.headers.get("content-type")?.includes("json") ? response.json() : undefined) as Promise<T>;
}

describeItService("gotify", "notification-gotify against Gotify", () => {
  let app: { id: number; token: string };

  beforeAll(async () => {
    app = await admin({
      path: "/application",
      method: "POST",
      body: { name: `it-${Date.now().toString(36)}`, description: "checkstack IT" },
    });
  });
  afterAll(async () => {
    await admin({ path: `/application/${app.id}`, method: "DELETE" });
  });

  const messages = async () => (await admin<{ messages: GotifyMessage[] }>({ path: `/application/${app.id}/message` })).messages;
  const send = ({ notification, token = app.token, serverUrl = GOTIFY_URL }: { notification: NotificationPayload; token?: string; serverUrl?: string }) =>
    strategy.send({
      user: { userId: "u1" },
      contact: token,
      notification,
      strategyConfig: { serverUrl },
      userConfig: { appToken: token },
      layoutConfig: undefined,
      logger,
    });

  it("delivers title, plain-text message and a click action, and returns the message id", async () => {
    const title = `Checkout down ${Date.now()}`;
    const result = await send({
      notification: {
        title,
        body: "p95 is **above 5s**",
        importance: "info",
        type: "t",
        action: { label: "Open", url: "https://checkstack.example.test/incidents/1" },
        source: "Incidents",
      },
    });
    expect(result.success).toBe(true);
    const stored = (await messages()).find((m) => m.title === title)!;
    expect(stored).toBeDefined();
    expect(result.externalId).toBe(String(stored.id));
    expect(stored.appid).toBe(app.id);
    // Gotify treats the message as plain text: markdown is rendered away.
    expect(stored.message).toContain("above 5s");
    expect(stored.message).not.toContain("**");
    expect(stored.message).toContain("https://checkstack.example.test/incidents/1");
    expect(stored.extras?.["client::notification"]).toEqual({
      click: { url: "https://checkstack.example.test/incidents/1" },
    });
  });

  it.each([
    ["info", 5],
    ["warning", 7],
    ["critical", 10],
  ] as const)("maps importance %s to Gotify priority %d", async (importance, priority) => {
    const title = `prio-${importance}-${Date.now()}`;
    expect((await send({ notification: { title, importance, type: "t" } })).success).toBe(true);
    expect((await messages()).find((m) => m.title === title)?.priority).toBe(priority);
  });

  it("passes an image URL as bigImageUrl", async () => {
    const title = `image-${Date.now()}`;
    await send({
      notification: { title, importance: "info", type: "t", imageUrl: "https://checkstack.example.test/chart.png" },
    });
    const stored = (await messages()).find((m) => m.title === title)!;
    expect(stored.extras?.["client::notification"]).toMatchObject({ bigImageUrl: "https://checkstack.example.test/chart.png" });
  });

  it("truncates an oversized title to Gotify-safe bounds and still delivers", async () => {
    const result = await send({ notification: { title: "T".repeat(600), body: "b".repeat(9000), importance: "info", type: "t" } });
    expect(result.success).toBe(true);
    const latest = (await messages())[0]!;
    expect(latest.title.length).toBeLessThanOrEqual(250);
    expect(latest.message.length).toBeLessThanOrEqual(4000);
  });

  it("reports an error for an invalid application token (401 from Gotify)", async () => {
    const result = await send({ notification: { title: "nope", importance: "info", type: "t" }, token: "A-not-a-token" });
    expect(result.success).toBe(false);
    expect(result.error).toContain("401");
  });

  it("reports an error when the server is unreachable", async () => {
    const result = await send({ notification: { title: "nope", importance: "info", type: "t" }, serverUrl: `http://${GOTIFY_NAME}:1` });
    expect(result.success).toBe(false);
    expect(result.error).toContain("Gotify");
  });

  it("refuses a loopback server by SSRF policy when no test egress seam is used", async () => {
    const guarded = createGotifyStrategy();
    const result = await guarded.send({
      user: { userId: "u1" },
      contact: app.token,
      notification: { title: "blocked", importance: "info", type: "t" },
      strategyConfig: { serverUrl: url },
      userConfig: { appToken: app.token },
      layoutConfig: undefined,
      logger,
    });
    expect(result.success).toBe(false);
    expect(result.error).toContain("private/internal/reserved");
  });
});
