import { describe, expect, it } from "bun:test";
import { call, implement } from "@orpc/server";
import { z } from "zod";
import { defineAccessRule, proc, type AccessLevel } from "@checkstack/common";
import { autoAuthMiddleware, type RpcContext } from "./rpc";
import { createMockRpcContext } from "./internal-test-context";

const contract = (level: AccessLevel) =>
  proc({
    userType: "authenticated",
    ai: { exclude: "Test fixture." },
    docs: { summary: "Test procedure" },
    operationType: "query",
    access: [defineAccessRule({ plugin: { pluginId: "test-plugin" }, label: "Widget", labelPlural: "Widgets", resource: "widget", level: level, description: "Test" })],
  }).output(z.object({ ok: z.boolean() }));

async function attempt({
  level,
  granted,
}: {
  level: AccessLevel;
  granted: string[];
}): Promise<boolean> {
  const procedure = implement(contract(level))
    .$context<RpcContext>()
    .use(autoAuthMiddleware)
    .handler(() => ({ ok: true }));
  const context = {
    ...createMockRpcContext(),
    user: { type: "user" as const, id: "u1", accessRules: granted },
  };
  try {
    await call(procedure, {}, { context });
    return true;
  } catch {
    return false;
  }
}

describe("RPC middleware: a higher rule level implies the lower ones", () => {
  it("lets a role holding only widget.manage pass read and operate procedures", async () => {
    const granted = ["test-plugin.widget.manage"];
    expect(await attempt({ level: "read", granted })).toBe(true);
    expect(await attempt({ level: "operate", granted })).toBe(true);
    expect(await attempt({ level: "manage", granted })).toBe(true);
  });

  it("lets widget.operate pass read and operate but not manage", async () => {
    const granted = ["test-plugin.widget.operate"];
    expect(await attempt({ level: "read", granted })).toBe(true);
    expect(await attempt({ level: "operate", granted })).toBe(true);
    expect(await attempt({ level: "manage", granted })).toBe(false);
  });

  it("does NOT let widget.read pass operate or manage", async () => {
    const granted = ["test-plugin.widget.read"];
    expect(await attempt({ level: "read", granted })).toBe(true);
    expect(await attempt({ level: "operate", granted })).toBe(false);
    expect(await attempt({ level: "manage", granted })).toBe(false);
  });

  it("does not leak across resources", async () => {
    const granted = ["test-plugin.gadget.manage"];
    expect(await attempt({ level: "read", granted })).toBe(false);
  });

  it("wildcard passes every level", async () => {
    expect(await attempt({ level: "manage", granted: ["*"] })).toBe(true);
  });
});
