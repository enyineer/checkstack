import { describe, expect, it } from "bun:test";
import { call, implement } from "@orpc/server";
import { z } from "zod";
import { defineAccessRule, proc } from "@checkstack/common";
import { implementContract, type RpcContext } from "./rpc";
import { createMockRpcContext } from "./internal-test-context";

const adminRule = defineAccessRule({ plugin: { pluginId: "test-plugin" }, label: "Thing", labelPlural: "Things", resource: "thing", level: "manage", description: "Manage things" });

/** One procedure per `userType`, all behind the same output. */
const contract = {
  userOnly: proc({
    userType: "user",
    ai: { exclude: "Test fixture." },
    docs: { summary: "Test procedure" },
    operationType: "query",
    access: [],
  }).output(z.object({ secret: z.string() })),
  ruleGated: proc({
    userType: "user",
    ai: { exclude: "Test fixture." },
    docs: { summary: "Test procedure" },
    operationType: "mutation",
    access: [adminRule],
  }).output(z.object({ secret: z.string() })),
  serviceOnly: proc({
    userType: "service",
    docs: { summary: "Test procedure" },
    operationType: "query",
    access: [],
  }).output(z.object({ secret: z.string() })),
  authenticated: proc({
    userType: "authenticated",
    ai: { exclude: "Test fixture." },
    docs: { summary: "Test procedure" },
    operationType: "query",
    access: [],
  }).output(z.object({ secret: z.string() })),
};

const anonymous = (): RpcContext =>
  createMockRpcContext({ user: undefined });
const userWithoutRules = (): RpcContext =>
  createMockRpcContext({
    user: { type: "user", id: "u1", accessRules: [] },
  });
const userWithRule = (): RpcContext =>
  createMockRpcContext({
    user: { type: "user", id: "u1", accessRules: ["test-plugin.thing.manage"] },
  });

describe("implementContract", () => {
  // What happened before: a router built without `autoAuthMiddleware` ran every
  // handler for EVERY caller. `userType` and `access` are only metadata until a
  // middleware reads them, so omitting it silently published every procedure to
  // anonymous callers. Nothing failed at build, boot or in a type check.
  describe("a router that forgot the auth middleware (the old failure mode)", () => {
    const os = implement(contract).$context<RpcContext>();
    const router = os.router({
      userOnly: os.userOnly.handler(() => ({ secret: "leaked" })),
      ruleGated: os.ruleGated.handler(() => ({ secret: "leaked" })),
      serviceOnly: os.serviceOnly.handler(() => ({ secret: "leaked" })),
      authenticated: os.authenticated.handler(() => ({ secret: "leaked" })),
    });

    it("runs a rule-gated, user-only handler for an anonymous caller", async () => {
      const result = await call(router.ruleGated, undefined, {
        context: anonymous(),
      });
      expect(result).toEqual({ secret: "leaked" });
    });

    it("runs a service-only handler for any caller", async () => {
      const result = await call(router.serviceOnly, undefined, {
        context: userWithoutRules(),
      });
      expect(result).toEqual({ secret: "leaked" });
    });
  });

  // What happens now: the builder always authorizes.
  describe("the builder from implementContract", () => {
    const os = implementContract(contract);
    const router = os.router({
      userOnly: os.userOnly.handler(() => ({ secret: "ok" })),
      ruleGated: os.ruleGated.handler(() => ({ secret: "ok" })),
      serviceOnly: os.serviceOnly.handler(() => ({ secret: "ok" })),
      authenticated: os.authenticated.handler(() => ({ secret: "ok" })),
    });

    it("rejects an anonymous caller on every procedure that needs a caller", async () => {
      const context = anonymous();
      const calls = [
        () => call(router.userOnly, undefined, { context }),
        () => call(router.ruleGated, undefined, { context }),
        () => call(router.serviceOnly, undefined, { context }),
        () => call(router.authenticated, undefined, { context }),
      ];
      for (const run of calls) {
        await expect(run()).rejects.toMatchObject({ code: "UNAUTHORIZED" });
      }
    });

    it("rejects a user who lacks the procedure's access rule", async () => {
      await expect(
        call(router.ruleGated, undefined, { context: userWithoutRules() }),
      ).rejects.toMatchObject({ code: "FORBIDDEN" });
    });

    it("rejects a user on a service-only procedure", async () => {
      await expect(
        call(router.serviceOnly, undefined, { context: userWithRule() }),
      ).rejects.toMatchObject({ code: "FORBIDDEN" });
    });

    it("lets a caller through when the contract admits them", async () => {
      expect(
        await call(router.ruleGated, undefined, { context: userWithRule() }),
      ).toEqual({ secret: "ok" });
      expect(
        await call(router.userOnly, undefined, {
          context: userWithoutRules(),
        }),
      ).toEqual({ secret: "ok" });
    });

    it("binds the correlation id onto the handler's logger", async () => {
      const os2 = implementContract({ userOnly: contract.userOnly });
      const r = os2.router({
        userOnly: os2.userOnly.handler(({ context }) => ({
          secret: context.logger === undefined ? "none" : "logger",
        })),
      });
      expect(
        await call(r.userOnly, undefined, { context: userWithoutRules() }),
      ).toEqual({ secret: "logger" });
    });
  });
});
