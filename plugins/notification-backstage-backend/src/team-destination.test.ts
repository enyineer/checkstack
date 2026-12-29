import { resolveNotificationInstructions } from "@checkstack/notification-backend-api";
import { describe, expect, it, mock } from "bun:test";
import type { Logger } from "@checkstack/common";
import { backstageStrategy, createBackstageStrategy, type BackstageConfig } from "./index";
import { parseGroupRefInput, parseRecipientRef, searchCatalogGroups } from "./catalog";

// A team channel's address must validate, describe itself, map onto what
// send() reads and be findable in the catalog, or team alerts go nowhere.
const team = backstageStrategy.team!;
const address = { entityRef: "group:default/payments" };

const logger: Logger = {
  info: mock(() => {}),
  error: mock(() => {}),
  warn: mock(() => {}),
  debug: mock(() => {}),
};

const config: BackstageConfig = {
  baseUrl: "https://backstage.example.com",
  token: "tok",
  useClientIdMetadataDocument: false,
};

/** Public IP, captured requests, no network. */
function egress(handler: (url: URL, init?: RequestInit) => Response) {
  const requests: Array<{ url: URL; init?: RequestInit }> = [];
  return {
    requests,
    egress: {
      lookupFn: async () => [{ address: "93.184.216.34", family: 4 }],
      fetchImpl: (async (input: RequestInfo | URL, init?: RequestInit) => {
        const url = new URL(String(input));
        requests.push({ url, init });
        return handler(url, init);
      }) as unknown as typeof fetch,
    },
  };
}

describe("backstage team destination", () => {
  it("accepts a group ref and rejects a user ref or junk", () => {
    expect(team.address.safeValidate(address).success).toBe(true);
    expect(team.address.safeValidate({ entityRef: "user:default/jane" }).success).toBe(false);
    expect(team.address.safeValidate({ entityRef: "group:default/Pay ments" }).success).toBe(
      false,
    );
  });

  it("describes the address by its entity ref", () => {
    expect(team.describe({ address })).toBe("group:default/payments");
  });

  it("hands send() the group ref as contact", () => {
    expect(team.toRecipient({ address })).toEqual({
      contact: "group:default/payments",
      userConfig: undefined,
    });
  });

  it("explains where the code arrives", () => {
    expect(resolveNotificationInstructions({ instructions: team.instructions, publicBaseUrl: undefined })?.length ?? 0).toBeGreaterThan(20);
  });

  it("sends a team alert to the group entity", async () => {
    const bodies: unknown[] = [];
    const { egress: options } = egress((_url, init) => {
      bodies.push(JSON.parse(String(init?.body)));
      return Response.json([{ id: "n1" }]);
    });
    const strategy = createBackstageStrategy({ egress: options });
    const result = await strategy.send({
      user: { userId: "team:t1", displayName: "Payments" },
      contact: "group:default/payments",
      notification: {
        title: "Down",
        importance: "critical",
        type: "notification",
        alertType: "healthcheck.system-health",
        thread: { event: "start", key: "healthcheck.system-health.sys_1" },
      },
      strategyConfig: config,
      userConfig: undefined,
      layoutConfig: undefined,
      logger,
    });
    expect(result.ok).toBe(true);
    expect(bodies[0]).toMatchObject({
      recipients: { type: "entity", entityRef: "group:default/payments" },
      payload: {
        topic: "checkstack.healthcheck.system-health",
        scope: "healthcheck.system-health.sys_1",
        severity: "critical",
      },
    });
  });

  it("lists catalog groups matching the query for the picker", async () => {
    const { egress: options, requests } = egress(() =>
      Response.json({
        items: [
          {
            kind: "Group",
            metadata: { name: "Payments", namespace: "default" },
            spec: { profile: { displayName: "Payments team" } },
          },
          { kind: "Group", metadata: { name: "pay-ops", namespace: "ops", title: "Pay ops" } },
          { kind: "Group", metadata: {} },
        ],
      }),
    );
    const strategy = createBackstageStrategy({ egress: options });
    const options_ = await strategy.team!.list!({ strategyConfig: config, query: "pay", logger });
    expect(options_).toEqual([
      {
        address: { entityRef: "group:default/payments" },
        label: "group:default/payments",
        description: "Payments team",
      },
      {
        address: { entityRef: "group:ops/pay-ops" },
        label: "group:ops/pay-ops",
        description: "Pay ops",
      },
    ]);
    const url = requests[0].url;
    expect(url.pathname).toBe("/api/catalog/entities/by-query");
    expect(url.searchParams.get("filter")).toBe("kind=group");
    expect(url.searchParams.get("fullTextFilterTerm")).toBe("pay");
    expect(new Headers(requests[0].init?.headers).get("Authorization")).toBe("Bearer tok");
  });

  it("refuses to search before Backstage is configured", async () => {
    await expect(
      team.list!({ strategyConfig: { useClientIdMetadataDocument: false }, query: "", logger }),
    ).rejects.toThrow(/not configured/);
  });
});

describe("group refs", () => {
  it("parses what a manager types into a lower-case group ref", () => {
    expect(parseGroupRefInput({ input: "Payments" })).toEqual(address);
    expect(parseGroupRefInput({ input: "default/payments" })).toEqual(address);
    expect(parseGroupRefInput({ input: "group:ops/Pay-Ops" })).toEqual({
      entityRef: "group:ops/pay-ops",
    });
    expect(parseGroupRefInput({ input: "user:default/jane" })).toBeUndefined();
  });

  it("send() accepts a person's user ref and a team's group ref, nothing else", () => {
    expect(parseRecipientRef({ contact: "user:default/jane" })).toEqual({
      entityRef: "user:default/jane",
    });
    expect(parseRecipientRef({ contact: "group:default/payments" })).toEqual(address);
    expect(parseRecipientRef({ contact: "component:default/api" })).toBeUndefined();
  });

  it("an empty query lists groups without a full-text filter", async () => {
    const urls: URL[] = [];
    const fetchFn = (async (input: RequestInfo | URL) => {
      urls.push(new URL(String(input)));
      return Response.json({ items: [] });
    }) as unknown as typeof fetch;
    await searchCatalogGroups({
      baseUrl: "https://bs.example/",
      token: "tok",
      fetchFn,
      logger,
      query: "  ",
    });
    expect(urls[0].searchParams.has("fullTextFilterTerm")).toBe(false);
    expect(urls[0].searchParams.get("limit")).toBe("20");
  });
});

describe("requests to Backstage end", () => {
  it("a send and a catalog read carry a deadline", async () => {
    const { requests, egress: stub } = egress((url) =>
      url.pathname.includes("/catalog/") ? Response.json({ items: [] }) : Response.json([{ id: "n1" }]),
    );
    const strategy = createBackstageStrategy({ egress: stub });
    await strategy.send({
      user: { userId: "team:t1" },
      contact: address.entityRef,
      notification: { title: "t", importance: "info", type: "n" },
      strategyConfig: config,
      userConfig: undefined,
      layoutConfig: undefined,
      logger,
    });
    await strategy.team!.list!({ strategyConfig: config, query: "", logger });
    expect(requests).toHaveLength(2);
    for (const { init } of requests) expect(init?.signal).toBeInstanceOf(AbortSignal);
  });
});
