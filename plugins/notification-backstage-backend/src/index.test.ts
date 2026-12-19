import { type NotificationPayload } from "@checkstack/notification-backend-api";
import { describe, it, expect, spyOn, mock } from "bun:test";
import type { Logger } from "@checkstack/backend-api";
import {
  backstageConfig,
  mapImportanceToSeverity,
  backstageStrategy,
  createBackstageStrategy,
  topicFor,
  UPDATE_TOPIC,
  type BackstageConfig,
} from "./index";

function makeLogger(): Logger {
  return {
    info: mock(() => {}),
    error: mock(() => {}),
    warn: mock(() => {}),
    debug: mock(() => {}),
  };
}

type BackstageSendContext = Parameters<typeof backstageStrategy.send>[0];

const config = (overrides: Partial<BackstageConfig> = {}): BackstageConfig => ({
  baseUrl: "https://backstage.example.com",
  token: "tok",
  useClientIdMetadataDocument: false,
  ...overrides,
});

function makeContext(
  baseUrl: string,
  notification: Partial<NotificationPayload> = {},
): BackstageSendContext {
  return {
    user: { userId: "u1", email: "u1@example.com" },
    contact: "user:default/u1",
    notification: {
      title: "Alert",
      body: "body",
      importance: "info",
      type: "notification",
      ...notification,
    },
    strategyConfig: config({ baseUrl }),
    userConfig: undefined,
    layoutConfig: undefined,
    logger: makeLogger(),
  };
}

/** A strategy whose POSTs are captured (public IP, no network). */
function capturing() {
  const bodies: Array<{ url: string; body: Record<string, unknown> }> = [];
  const strategy = createBackstageStrategy({
    egress: {
      lookupFn: async () => [{ address: "93.184.216.34", family: 4 }],
      fetchImpl: (async (url: RequestInfo | URL, init?: RequestInit) => {
        bodies.push({ url: String(url), body: JSON.parse(String(init?.body)) });
        return new Response(JSON.stringify([{ id: `n${bodies.length}` }]), { status: 200 });
      }) as unknown as typeof fetch,
    },
  });
  return { strategy, bodies };
}

describe("config migration", () => {
  it("moves v1 to v2: keeps URL and token, keeps the guess prefix for the upgrade check only", async () => {
    const migrated = await backstageConfig.parse({
      version: 1,
      data: { baseUrl: "https://bs.example.com", token: "t", defaultEntityPrefix: "user:corp/" },
      migratedAt: new Date(),
    });
    expect(migrated).toEqual({
      baseUrl: "https://bs.example.com",
      token: "t",
      useClientIdMetadataDocument: false,
      legacyEntityPrefix: "user:corp/",
    });
  });
});

describe("mapImportanceToSeverity", () => {
  it("maps importance to Backstage severity", () => {
    expect(mapImportanceToSeverity("info")).toBe("normal");
    expect(mapImportanceToSeverity("warning")).toBe("high");
    expect(mapImportanceToSeverity("critical")).toBe("critical");
  });
});

describe("topics and scope", () => {
  it("uses the alert's own topic for start and resolve, checkstack.update in between", () => {
    const base = { title: "t", importance: "critical" as const, type: "notification", alertType: "healthcheck.system-health" };
    expect(topicFor({ notification: { ...base, thread: { event: "start", key: "k" } } })).toBe(
      "checkstack.healthcheck.system-health",
    );
    expect(topicFor({ notification: { ...base, thread: { event: "update", key: "k" } } })).toBe(UPDATE_TOPIC);
    expect(topicFor({ notification: { ...base, thread: { event: "resolve", key: "k" } } })).toBe(
      "checkstack.healthcheck.system-health",
    );
    // A code or test message has no alert type: its own type.
    expect(topicFor({ notification: { title: "t", importance: "info", type: "verification" } })).toBe(
      "checkstack.verification",
    );
  });

  it("sends one inbox entry per thread (scope = thread key) and returns a thread root", async () => {    const { strategy, bodies } = capturing();
    const result = await strategy.send(
      makeContext("https://bs.example.com", {
        alertType: "healthcheck.system-health",
        thread: { event: "start", key: "healthcheck.system-health.sys_1" },
      }),
    );
    expect(result).toMatchObject({ success: true, externalId: "n1", threadRoot: { externalId: "n1" } });
    expect(bodies[0].url).toBe("https://bs.example.com/api/notifications/notifications");
    expect(bodies[0].body).toMatchObject({
      recipients: { type: "entity", entityRef: "user:default/u1" },
      payload: {
        topic: "checkstack.healthcheck.system-health",
        scope: "healthcheck.system-health.sys_1",
        severity: "normal",
      },
    });
  });

  it("refuses a contact that is not a user ref", async () => {
    const { strategy, bodies } = capturing();
    const ctx = makeContext("https://bs.example.com");
    const result = await strategy.send({ ...ctx, contact: "not a ref!" });
    expect(result.success).toBe(false);
    expect(bodies).toHaveLength(0);
  });
});

/**
 * Backstage's notifications email processor drops a message when its topic is
 * in `excludedTopics`, by exact, case-sensitive array membership (no wildcard):
 * `plugins/notifications-backend/src/service/router.ts`, `filterProcessors`,
 * `filters.excludedTopics.includes(payload.topic)`; the list is read verbatim
 * from `filter.excludedTopics` in `plugins/notifications-common/src/filters.ts`.
 * This mirrors that check so the topic strings we document stay exact.
 */
describe("Backstage email excludedTopics", () => {
  const emailed = ({ topic, excludedTopics }: { topic: string; excludedTopics: string[] }) =>
    !excludedTopics.includes(topic);
  const alert = (alertType: string, event: "start" | "update" | "resolve") =>
    topicFor({ notification: { title: "t", importance: "info", type: "notification", alertType, thread: { event, key: "k" } } });

  it("excludes in-between updates with the documented checkstack.update", () => {
    expect(alert("healthcheck.health", "update")).toBe("checkstack.update");
    expect(emailed({ topic: "checkstack.update", excludedTopics: ["checkstack.update"] })).toBe(false);
    // The first alert and the recovery keep the alert's own topic: still emailed.
    expect(alert("healthcheck.health", "start")).toBe("checkstack.healthcheck.health");
    expect(alert("healthcheck.health", "resolve")).toBe("checkstack.healthcheck.health");
    expect(emailed({ topic: "checkstack.healthcheck.health", excludedTopics: ["checkstack.update"] })).toBe(true);
  });

  it("uses the registered alert type ids, so the documented topics are exact", () => {
    expect(alert("incident.incidents", "start")).toBe("checkstack.incident.incidents");
    expect(alert("maintenance.maintenance", "start")).toBe("checkstack.maintenance.maintenance");
    // A code or test message has no alert type: its own type.
    expect(topicFor({ notification: { title: "t", importance: "info", type: "verification" } })).toBe(
      "checkstack.verification",
    );
  });

  it("treats checkstack.* as a literal, not a pattern (matching is exact)", () => {
    expect(emailed({ topic: "checkstack.healthcheck.health", excludedTopics: ["checkstack.*"] })).toBe(true);
    expect(emailed({ topic: "checkstack.update", excludedTopics: ["checkstack.*"] })).toBe(true);
  });
});

describe("personal channel", () => {
  const personal = backstageStrategy.personal;
  if (!personal) throw new Error("Backstage declares a personal channel");

  it("parses what people type into a lower-case user ref", () => {
    expect(personal.parseInput({ input: "jane.doe", config: config() })).toEqual({ entityRef: "user:default/jane.doe" });
    expect(personal.parseInput({ input: "Corp/Jane", config: config() })).toEqual({ entityRef: "user:corp/jane" });
    expect(personal.parseInput({ input: "user:default/jane", config: config() })).toEqual({ entityRef: "user:default/jane" });
    expect(personal.parseInput({ input: "group:default/team", config: config() })).toBeUndefined();
    expect(personal.parseInput({ input: "https://x/y", config: config() })).toBeUndefined();
  });

  it("reads a saved v1 entity ref, and guesses only with the old prefix", () => {
    expect(
      personal.legacy?.fromUserConfig?.({ userConfig: { entityRef: "user:default/Ann" }, config: config() }),
    ).toEqual({ entityRef: "user:default/ann" });
    expect(personal.legacy?.fromUserConfig?.({ userConfig: { entityRef: "" }, config: config() })).toBeUndefined();
    expect(
      personal.legacy?.guess?.({ email: "Bob.Smith@corp.example", config: config({ legacyEntityPrefix: "user:corp/" }) }),
    ).toEqual({ entityRef: "user:corp/bob.smith" });
  });

  it("offers sign-in with a static client or a client metadata document, else none", () => {
    expect(personal.login?.({ config: config() })).toBeUndefined();
    const staticSpec = personal.login?.({ config: config({ oauthClientId: "checkstack", oauthClientSecret: "s" }) });
    expect(staticSpec).toMatchObject({
      discoveryUrl: "https://backstage.example.com/api/auth/.well-known/openid-configuration",
      client: { type: "static", clientId: "checkstack", clientSecret: "s" },
      audiences: ["checkstack", "backstage"],
      nonce: "if-present",
    });
    expect(staticSpec?.toAddress({ claims: { sub: "user:default/jane" } })).toEqual({ entityRef: "user:default/jane" });
    expect(staticSpec?.toAddress({ claims: { sub: "group:default/x" } })).toBeUndefined();
    expect(personal.login?.({ config: config({ useClientIdMetadataDocument: true }) })?.client).toEqual({
      type: "metadata-document",
    });
  });
});

describe("Backstage SSRF hardening", () => {
  it("rejects a baseUrl that resolves to a blocked host before dispatch", async () => {
    const fetchSpy = spyOn(globalThis, "fetch");
    try {
      const result = await backstageStrategy.send(makeContext("http://169.254.169.254"));
      expect(result.success).toBe(false);
      expect(fetchSpy).not.toHaveBeenCalled();
    } finally {
      fetchSpy.mockRestore();
    }
  });

  it("refuses redirects so a 302 to a blocked host is not followed", async () => {
    const requested: string[] = [];
    const strategy = createBackstageStrategy({
      egress: {
        fetchImpl: (async (url: RequestInfo | URL) => {
          requested.push(String(url));
          return new Response(null, {
            status: 302,
            headers: { Location: "http://169.254.169.254/latest/meta-data" },
          });
        }) as unknown as typeof fetch,
      },
    });
    const result = await strategy.send(makeContext("https://93.184.216.34"));
    expect(result.success).toBe(false);
    expect(result.error).toContain("redirect");
    expect(requested).toHaveLength(1);
    expect(requested[0]).toContain("93.184.216.34");
  });

  it("never delivers when the host rebinds to an internal address after the pre-flight", async () => {
    let delivered = false;
    let lookups = 0;
    const strategy = createBackstageStrategy({
      egress: {
        lookupFn: async () => {
          lookups++;
          const address = lookups === 1 ? "93.184.216.34" : "169.254.169.254";
          return [{ address, family: 4 }];
        },
        fetchImpl: (async () => {
          delivered = true;
          return new Response(null, { status: 204 });
        }) as unknown as typeof fetch,
      },
    });
    const result = await strategy.send(makeContext("https://rebind.example"));
    expect(result.success).toBe(false);
    expect(delivered).toBe(false);
    expect(lookups).toBe(2);
  });

  it("refuses the catalog on a blocked host too", async () => {
    const directory = backstageStrategy.personal?.directory;
    await expect(
      directory?.list({ config: config({ baseUrl: "http://169.254.169.254" }), fields: [], logger: makeLogger() }) ??
        Promise.resolve(),
    ).rejects.toThrow();
  });
});
