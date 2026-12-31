import { describe, expect, it } from "bun:test";
import { call, implement } from "@orpc/server";
import { z } from "zod";
import { defineAiToolRef, defineResource, foreignResourceType, proc } from "@checkstack/common";
import {
  boundAuthToCredential,
  credentialCoversRule,
  procedureEffect,
} from "./delegated-credential";
import { createMockRpcContext } from "./internal-test-context";
import { autoAuthMiddleware, type RpcContext } from "./rpc";
import type { AuthUser, ProcedureEffect, UserTokenCredential } from "./types";

const widget = defineResource({
  plugin: { pluginId: "test-plugin" },
  id: "widget",
  label: "Widget",
  labelPlural: "Widgets",
  levels: {
    read: { description: "View widgets" },
    manage: { description: "Edit widgets" },
  },
});
const system = foreignResourceType({ qualified: "catalog.system" });
const exposure = <E extends ProcedureEffect>(effect: E) => ({
  effect,
  label: "Fixture" as const,
  description: "Test fixture.",
});
const Input = z.object({ id: z.string() });
const Output = z.object({ ok: z.boolean() });

const contract = {
  readWidget: proc({
    userType: "authenticated",
    ai: exposure("read"),
    access: [widget.rules.read],
    instanceAccess: { by: "id", idParam: "id" },
  }).input(Input).output(Output),
  updateWidget: proc({
    userType: "authenticated",
    ai: exposure("mutate"),
    access: [widget.rules.manage],
    instanceAccess: { by: "id", idParam: "id" },
  }).input(Input).output(Output),
  deleteWidget: proc({
    userType: "authenticated",
    ai: exposure("destructive"),
    access: [widget.rules.manage],
    instanceAccess: { by: "id", idParam: "id" },
  }).input(Input).output(Output),
  unclassifiedWrite: proc({
    userType: "authenticated",
    ai: { exclude: "Test fixture." },
    docs: { summary: "Test procedure" },
    operationType: "mutation",
    access: [],
  }).input(Input).output(Output),
  changeEmail: proc({
    userType: "user",
    interactiveOnly: true,
    ai: exposure("mutate"),
    access: [],
  }).input(Input).output(Output),
  shareObject: proc({
    userType: "authenticated",
    ai: exposure("mutate"),
    access: [widget.rules.manage],
    instanceAccess: { by: "object", typeParam: "type", idParam: "id" },
  }).input(Input.extend({ type: z.string() })).output(Output),
  readForSystem: proc({
    userType: "authenticated",
    ai: exposure("read"),
    access: [widget.rules.read],
    instanceAccess: { by: "parent", type: system, idParam: "id" },
  }).input(Input).output(Output),
};

const oauth = ({
  grantedRules,
  maxEffect = "destructive",
}: {
  grantedRules: string[];
  maxEffect?: ProcedureEffect;
}): UserTokenCredential => ({
  kind: "oauth-token",
  scopes: grantedRules,
  grantedRules,
  maxEffect,
});
const pat: UserTokenCredential = { kind: "personal-access-token", tokenId: "t1" };

/** A user without any global rule whose team may manage everything. */
function teamManager(credential?: UserTokenCredential): RpcContext {
  const base = createMockRpcContext();
  return {
    ...base,
    user: { type: "user", id: "u1", accessRules: [], ...(credential ? { credential } : {}) },
    auth: {
      ...base.auth,
      check: async () => ({ hasAccess: true }),
      listAccessibleObjectIds: async ({ objectIds }) => objectIds,
      hasAnyTypeGrant: async () => ({ hasGrant: true }),
      hasCreateCapability: async () => ({ hasCapability: true }),
      resolveReadScope: async () => ({ kind: "ids", ids: ["w1"] }),
    },
  };
}

type Name = keyof typeof contract;
async function run({ name, context }: { name: Name; context: RpcContext }) {
  let seen: RpcContext | undefined;
  const procedure = implement(contract[name] as (typeof contract)["shareObject"])
    .$context<RpcContext>()
    .use(autoAuthMiddleware)
    .handler(({ context: handlerContext }) => {
      seen = handlerContext;
      return { ok: true };
    });
  await call(procedure, { id: "w1", type: "test-plugin.widget" }, { context });
  return seen!;
}
const refused = async (args: { name: Name; context: RpcContext }) =>
  expect(run(args)).rejects.toMatchObject({ code: "FORBIDDEN" });

describe("an OAuth token is bounded by what the user granted", () => {
  const readOnly = teamManager(oauth({ grantedRules: ["test-plugin.widget.read"] }));

  it("uses the user's team role only for the granted rules", async () => {
    await run({ name: "readWidget", context: readOnly });
    await refused({ name: "updateWidget", context: readOnly });
    await refused({
      name: "readWidget",
      context: teamManager(oauth({ grantedRules: ["catalog.system.read"] })),
    });
  });

  it("a higher granted level covers the lower one", async () => {
    await run({
      name: "readWidget",
      context: teamManager(oauth({ grantedRules: ["test-plugin.widget.manage"] })),
    });
  });

  it("needs the object type's own rule to share an object", async () => {
    await refused({ name: "shareObject", context: readOnly });
    await run({
      name: "shareObject",
      context: teamManager(oauth({ grantedRules: ["test-plugin.widget.manage"] })),
    });
  });

  it("needs access to the parent type to read through a parent", async () => {
    await refused({ name: "readForSystem", context: readOnly });
    await run({
      name: "readForSystem",
      context: teamManager(
        oauth({ grantedRules: ["test-plugin.widget.read", "catalog.system.read"] }),
      ),
    });
  });

  it("holds for a team role the handler looks up itself", async () => {
    const { auth } = await run({ name: "readWidget", context: readOnly });
    const mine = { userId: "u1", userType: "user", objectType: "catalog.system" } as const;
    expect(
      await auth.check({ ...mine, objectId: "s1", action: "read", hasGlobalAccess: false }),
    ).toEqual({ hasAccess: false });
    expect(
      await auth.listAccessibleObjectIds({
        ...mine,
        objectIds: ["s1"],
        action: "read",
        hasGlobalAccess: false,
      }),
    ).toEqual([]);
    expect(
      await auth.resolveReadScope({ ...mine, action: "read", hasGlobalAccess: false }),
    ).toEqual({ kind: "ids", ids: [] });
    expect(await auth.hasAnyTypeGrant({ ...mine, action: "read" })).toEqual({ hasGrant: false });
    expect(await auth.hasCreateCapability(mine)).toEqual({ hasCapability: false });
    await expect(
      auth.authorizeCreate({ ...mine, hasGlobalManage: false }),
    ).rejects.toMatchObject({ code: "FORBIDDEN" });
    // Another principal's access is not this token's to bound.
    expect(
      await auth.check({
        ...mine,
        userId: "u2",
        objectId: "s1",
        action: "read",
        hasGlobalAccess: false,
      }),
    ).toEqual({ hasAccess: true });
  });

  it("is capped at the connection's write level on every call", async () => {
    const all = ["test-plugin.widget.manage"];
    const none = teamManager(oauth({ grantedRules: all, maxEffect: "read" }));
    const safe = teamManager(oauth({ grantedRules: all, maxEffect: "mutate" }));
    await run({ name: "readWidget", context: none });
    await refused({ name: "updateWidget", context: none });
    await run({ name: "updateWidget", context: safe });
    await refused({ name: "deleteWidget", context: safe });
    await refused({ name: "unclassifiedWrite", context: safe });
    await run({
      name: "deleteWidget",
      context: teamManager(oauth({ grantedRules: all })),
    });
  });
});

describe("interactive-only procedures", () => {
  it("refuse every delegated credential and accept the person's own session", async () => {
    await refused({ name: "changeEmail", context: teamManager(pat) });
    await refused({ name: "changeEmail", context: teamManager(oauth({ grantedRules: ["*"] })) });
    await run({ name: "changeEmail", context: teamManager() });
  });
});

describe("callers without an OAuth token", () => {
  it("keep their full access: a session and a personal access token", async () => {
    for (const context of [teamManager(), teamManager(pat)]) {
      await run({ name: "updateWidget", context });
      const { auth } = await run({ name: "deleteWidget", context });
      expect(auth).toBe(context.auth);
    }
  });

  it("applications and services are never bounded", () => {
    const users: AuthUser[] = [
      { type: "service", pluginId: "x" },
      { type: "application", id: "a", name: "A", accessRules: [] },
    ];
    const { auth } = teamManager();
    for (const user of users) {
      expect(credentialCoversRule({ user, rule: "a.b.manage" })).toBe(true);
      expect(boundAuthToCredential({ auth, user })).toBe(auth);
    }
  });
});

describe("procedureEffect", () => {
  it("takes the declared effect, and never understates an undeclared write", () => {
    const exclude = { exclude: "Fixture." };
    expect(procedureEffect({ meta: { ai: exposure("read"), operationType: "mutation" } })).toBe("read");
    expect(procedureEffect({ meta: { ai: exclude, operationType: "query" } })).toBe("read");
    expect(procedureEffect({ meta: { ai: exclude, operationType: "mutation" } })).toBe("destructive");
    const ai = { handTool: defineAiToolRef({ plugin: { pluginId: "x" }, id: "propose" }) };
    expect(procedureEffect({ meta: { ai, operationType: "mutation" } })).toBe("mutate");
    expect(procedureEffect({ meta: { ai, operationType: "mutation" }, method: "DELETE" })).toBe("destructive");
  });
});
