import { describe, expect, test } from "bun:test";
import type { ZodType } from "zod";
import { auditConfigBounds } from "@checkstack/backend-api";
import { toJsonSchema } from "@checkstack/common";
import { HttpHealthCheckStrategy as StrategyHttpHealthCheckStrategy } from "./strategy";
import { RequestCollector as RequestRequestCollector } from "./request-collector";
import { FlowCollector } from "./flow-collector";

/** Every strategy and collector config schema of this plugin, by role. */
const schemas: Record<string, ZodType> = {
  strategy: new StrategyHttpHealthCheckStrategy().config.schema,
  request: new RequestRequestCollector().config.schema,
  flow: new FlowCollector().config.schema,
};

/** `patch` must be rejected on top of a `base` that is itself valid. */
function expectRejected({
  role,
  base,
  patch,
}: {
  role: string;
  base: Record<string, unknown>;
  patch: Record<string, unknown>;
}): void {
  const schema = schemas[role];
  if (!schema) throw new Error(`unknown role ${role}`);
  expect(schema.safeParse(base).success).toBe(true);
  expect(schema.safeParse({ ...base, ...patch }).success).toBe(false);
}

describe("HTTP config bounds", () => {
  for (const [role, schema] of Object.entries(schemas)) {
    test(`${role}: every field is described and bounded`, () => {
      expect(auditConfigBounds({ schema })).toEqual([]);
    });
  }

  test("strategy: rejects more than 100 denied CIDRs", () => {
    expectRejected({
      role: "strategy",
      base: {},
      patch: {
        egressDenyCidrs: Array.from({ length: 101 }, () => "10.0.0.0/8"),
      },
    });
  });

  test("strategy: rejects a password above 1024 characters", () => {
    expectRejected({
      role: "strategy",
      base: {},
      patch: { authPassword: "x".repeat(1025) },
    });
  });

  test("strategy: rejects a proxy URL longer than 2048 characters", () => {
    expectRejected({
      role: "strategy",
      base: {},
      patch: { proxyUrl: "x".repeat(2049) },
    });
  });

  test("flow: rejects more than 25 steps", () => {
    const step = (id: string) => ({ type: "request", id, name: id, url: "https://x.test" });
    expectRejected({
      role: "flow",
      base: { steps: [step("a")] },
      patch: { steps: Array.from({ length: 26 }, (_, i) => step(`s${i}`)) },
    });
  });

  test("flow: rejects a step URL longer than 2048 characters", () => {
    expectRejected({
      role: "flow",
      base: { steps: [{ type: "request", id: "a", name: "a", url: "https://x.test" }] },
      patch: { steps: [{ type: "request", id: "a", name: "a", url: "x".repeat(2049) }] },
    });
  });

  test("request: rejects a URL longer than 2048 characters", () => {
    expectRejected({
      role: "request",
      base: { url: "https://example.com" },
      patch: { url: "x".repeat(2049) },
    });
  });

  test("request: rejects more than 100 headers", () => {
    expectRejected({
      role: "request",
      base: { url: "https://example.com" },
      patch: {
        headers: Array.from({ length: 101 }, (_, i) => ({
          name: `h${i}`,
          value: "v",
        })),
      },
    });
  });

  test("request: rejects a header name above 256 characters", () => {
    expectRejected({
      role: "request",
      base: { url: "https://example.com" },
      patch: { headers: [{ name: "x".repeat(257), value: "v" }] },
    });
  });

  test("request: rejects a header value above 8192 characters", () => {
    expectRejected({
      role: "request",
      base: { url: "https://example.com" },
      patch: { headers: [{ name: "h", value: "x".repeat(8193) }] },
    });
  });

  test("request: rejects a request body above 100000 characters", () => {
    expectRejected({
      role: "request",
      base: { url: "https://example.com" },
      patch: { body: "x".repeat(100001) },
    });
  });

  test("request: rejects a timeout above ten minutes", () => {
    expectRejected({
      role: "request",
      base: { url: "https://example.com" },
      patch: { timeout: 600_001 },
    });
  });
});

/**
 * The labelled enums the editor renders and the dry run (`validateConfiguration`)
 * checks: a value outside the enum is rejected, and every value has a label.
 */
describe("labelled enums", () => {
  test("strategy: authType rejects a value outside the enum and labels every value", () => {
    expectRejected({ role: "strategy", base: {}, patch: { authType: "oauth" } });
    const schema = schemas["strategy"];
    if (!schema) throw new Error("unknown role strategy");
    const json = toJsonSchema(schema) as {
      properties: Record<string, { enum?: string[]; "x-enum-labels"?: Record<string, unknown> }>;
    };
    const node = json.properties["authType"];
    expect(node?.enum?.length ?? 0).toBeGreaterThan(0);
    expect(Object.keys(node?.["x-enum-labels"] ?? {}).toSorted()).toEqual(
      [...(node?.enum ?? [])].toSorted(),
    );
  });
  test("request: method rejects a value outside the enum and labels every value", () => {
    expectRejected({ role: "request", base: { url: "https://example.com" }, patch: { method: "PATCH" } });
    const schema = schemas["request"];
    if (!schema) throw new Error("unknown role request");
    const json = toJsonSchema(schema) as {
      properties: Record<string, { enum?: string[]; "x-enum-labels"?: Record<string, unknown> }>;
    };
    const node = json.properties["method"];
    expect(node?.enum?.length ?? 0).toBeGreaterThan(0);
    expect(Object.keys(node?.["x-enum-labels"] ?? {}).toSorted()).toEqual(
      [...(node?.enum ?? [])].toSorted(),
    );
  });
});
