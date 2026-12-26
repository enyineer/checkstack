import { describe, expect, it } from "bun:test";
import { implementContract, type RpcContext } from "@checkstack/backend-api";
import { defineAccessRule, proc, testPluginMetadata } from "@checkstack/common";
import { implement, lazy, os } from "@orpc/server";
import { z } from "zod";
import { registerVersionedRouter } from "./versioned-router";

const metadata = testPluginMetadata({ pluginId: "acme" });
const contract = {
  secretStuff: proc({
    docs: { summary: "Secret", description: "Secret." },
    ai: { exclude: "Test." },
    operationType: "query",
    userType: "user",
    access: [
      defineAccessRule({
        plugin: metadata,
        resource: "thing",
        label: "Thing",
        labelPlural: "Things",
        level: "read",
        description: "See.",
      }),
    ],
  }).output(z.object({ ok: z.boolean() })),
};

function register(routers: unknown[], versions: Array<number | undefined> = []) {
  const registered = new Map<string, unknown>();
  for (const [index, router] of routers.entries()) {
    registerVersionedRouter({
      routers: registered,
      contracts: new Map(),
      metadata,
      router,
      contract,
      version: versions[index],
    });
  }
  return registered;
}

const guarded = () => {
  const builder = implementContract(contract);
  return builder.router({
    secretStuff: builder.secretStuff.handler(async () => ({ ok: true })),
  });
};

describe("registerVersionedRouter", () => {
  it("serves a router built with implementContract, once per version", () => {
    expect(register([guarded(), guarded()], [1, 2]).size).toBe(2);
  });

  it("refuses a second router for the same version instead of dropping the first", () => {
    expect(() => register([guarded(), guarded()])).toThrow(
      "Plugin 'acme' registered a second router for API version 1.",
    );
  });

  it("refuses procedures that would answer without authorization", () => {
    const raw = implement(contract).$context<RpcContext>();
    const typed = raw.router({
      secretStuff: raw.secretStuff.handler(async () => ({ ok: true })),
    });
    const bare = { nested: { open: os.handler(async () => ({ ok: true })) } };
    const loadedLater = { later: lazy(async () => ({ default: typed })) };
    for (const [router, path] of [
      [typed, "secretStuff"],
      [bare, "nested.open"],
      [loadedLater, "later"],
    ] as const) {
      expect(() => register([router])).toThrow(
        new RegExp(`without authorization: ${path.replace(".", String.raw`\.`)}.*CSP411`),
      );
    }
  });
});
