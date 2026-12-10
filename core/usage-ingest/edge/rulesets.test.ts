import { describe, expect, it } from "bun:test";
import {
  MANAGED_PREFIX,
  RATE_LIMIT_RULES,
  RateLimitRuleSchema,
  type RateLimitRule,
} from "./rate-limits";
import { fetchRules, planRules, putRules, type RemoteRule } from "./rulesets";

const desired: RateLimitRule = {
  description: `${MANAGED_PREFIX}report`,
  expression: '(http.request.uri.path eq "/v1/report")',
  action: "block",
  enabled: true,
  ratelimit: {
    characteristics: ["cf.colo.id", "ip.src"],
    period: 10,
    requests_per_period: 10,
    mitigation_timeout: 10,
  },
};

const handmade: RemoteRule = {
  id: "hand-1",
  description: "my own rule",
  expression: '(http.request.uri.path eq "/login")',
  action: "managed_challenge",
  enabled: true,
  ratelimit: { period: 10 },
  ref: "hand-1",
};

describe("RATE_LIMIT_RULES", () => {
  it("are valid and fit the Free plan", () => {
    expect(RATE_LIMIT_RULES.length).toBeLessThanOrEqual(1);
    for (const rule of RATE_LIMIT_RULES) {
      expect(() => RateLimitRuleSchema.parse(rule)).not.toThrow();
      expect(rule.ratelimit.period).toBe(10);
      expect(rule.ratelimit.mitigation_timeout).toBe(10);
      expect([...rule.ratelimit.characteristics].sort()).toEqual(["cf.colo.id", "ip.src"]);
    }
  });
});

describe("planRules", () => {
  it("adds a missing managed rule and keeps hand-made rules untouched", () => {
    const plan = planRules({ existing: [handmade], desired: [desired] });
    expect(plan.changed).toBe(true);
    expect(plan.added).toEqual([desired.description]);
    expect(plan.rules[0]).toEqual(handmade);
    expect(plan.rules[1]).toEqual({ ...desired });
  });

  it("reports no change and keeps the id when the rule already matches", () => {
    const existing: RemoteRule[] = [
      handmade,
      // Key order and extra read-only fields must not count as a change.
      { id: "m-1", last_updated: "x", ...desired, ratelimit: { ...desired.ratelimit } },
    ];
    const plan = planRules({ existing, desired: [desired] });
    expect(plan.changed).toBe(false);
    expect(plan.rules[1]).toMatchObject({ id: "m-1" });
  });

  it("finds the rule as Cloudflare stores it up to date", () => {
    // Read back from the zone after creating the rule in the dashboard.
    const live: RemoteRule = {
      id: "live-1",
      version: "1",
      ref: "live-1",
      last_updated: "2026-12-10T21:00:00Z",
      action: "block",
      description: "[usage-ingest] POST /v1/report per IP",
      enabled: true,
      expression:
        '(http.host eq "usage.checkstack.dev" and http.request.method eq "POST" and http.request.uri.path eq "/v1/report")',
      ratelimit: {
        characteristics: ["ip.src", "cf.colo.id"],
        mitigation_timeout: 10,
        period: 10,
        requests_per_period: 10,
      },
    };
    const plan = planRules({ existing: [live], desired: RATE_LIMIT_RULES });
    expect(plan.changed).toBe(false);
    expect(plan.rules[0]).toMatchObject({ id: "live-1" });
  });

  it("ignores the order of characteristics", () => {
    const reordered = {
      id: "m-1",
      ...desired,
      ratelimit: { ...desired.ratelimit, characteristics: ["ip.src", "cf.colo.id"] },
    };
    expect(planRules({ existing: [reordered], desired: [desired] }).changed).toBe(false);
  });

  it("rewrites a managed rule whose values drifted", () => {
    const drifted = { id: "m-1", ...desired, ratelimit: { ...desired.ratelimit, requests_per_period: 50 } };
    const plan = planRules({ existing: [drifted], desired: [desired] });
    expect(plan.updated).toEqual([desired.description]);
    expect(plan.rules).toEqual([{ ...desired }]);
  });

  it("removes a managed rule that is no longer desired", () => {
    const stale = { id: "m-2", ...desired, description: `${MANAGED_PREFIX}old` };
    const plan = planRules({ existing: [handmade, stale], desired: [] });
    expect(plan.removed).toEqual([`${MANAGED_PREFIX}old`]);
    expect(plan.rules).toEqual([handmade]);
  });
});

function fakeFetch(responses: unknown[]) {
  const calls: Array<{ url: string; init?: RequestInit }> = [];
  const impl = (async (url: string | URL | Request, init?: RequestInit) => {
    calls.push({ url: String(url), init });
    return new Response(JSON.stringify(responses.shift()));
  }) as typeof fetch;
  return { impl, calls };
}

describe("API client", () => {
  it("treats a missing entry point as no rules", async () => {
    const { impl } = fakeFetch([
      { success: false, errors: [{ code: 10003, message: "could not find entrypoint" }], result: null },
    ]);
    expect(await fetchRules({ token: "t", zoneId: "z", fetchImpl: impl })).toEqual([]);
  });

  it("fails on any other error", async () => {
    const { impl } = fakeFetch([{ success: false, errors: [{ code: 10000, message: "Authentication error" }] }]);
    await expect(fetchRules({ token: "t", zoneId: "z", fetchImpl: impl })).rejects.toThrow("Authentication error");
  });

  it("PUTs the rules to the zone's http_ratelimit entry point", async () => {
    const { impl, calls } = fakeFetch([{ success: true, errors: [], result: { rules: [] } }]);
    await putRules({ token: "t", zoneId: "z", rules: [{ ...desired }], fetchImpl: impl });
    expect(calls[0]?.url).toBe("https://api.cloudflare.com/client/v4/zones/z/rulesets/phases/http_ratelimit/entrypoint");
    expect(calls[0]?.init?.method).toBe("PUT");
    expect(JSON.parse(String(calls[0]?.init?.body))).toEqual({ rules: [{ ...desired }] });
  });
});
