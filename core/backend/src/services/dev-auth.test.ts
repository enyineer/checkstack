import { describe, it, expect, mock, afterAll } from "bun:test";
import { call } from "@orpc/server";
import { z } from "zod";
import {
  implementContract,
  type AuthService,
  type RealUser,
  type RpcContext,
} from "@checkstack/backend-api";
import { createMockRpcContext } from "@checkstack/test-utils-backend";
import {
  DEV_PERSONA_COOKIE,
  DEV_PERSONA_TEAM,
  DEV_PERSONA_USERS,
  defineAccessRule,
  defineCapabilities,
  defineResource,
  evaluateAccess,
  presetForLevel,
  proc,
  rulesForCapabilities,
  type ObjectTuple, testPluginMetadata } from "@checkstack/common";
import * as realJwt from "./jwt";

// Snapshot the real jwt module before mocking; restore it in afterAll so the
// stub does not leak into later core/backend suites - notably the real auth
// tests (mock.module is process-global and mock.restore() does not undo it).
const realJwtModule = { ...realJwt };

// dev-auth signs/verifies tokens via jwtService, which is backed by the
// DB-bound KeyStore. Mock it so these stay pure unit tests (no DB): tokens are
// modeled as `svc:<pluginId>` / `usr:<userId>` strings so we can assert the
// wiring without real crypto.
mock.module("./jwt", () => ({
  jwtService: {
    sign: async (payload: Record<string, unknown>) =>
      payload.userPrincipal
        ? `usr:${String(payload.userPrincipal)}`
        : `svc:${String(payload.service)}`,
    verify: async (token: string) => {
      if (token.startsWith("svc:")) return { service: token.slice(4) };
      if (token.startsWith("usr:")) return { userPrincipal: token.slice(4) };
      return undefined;
    },
  },
}));

afterAll(() => {
  mock.module("./jwt", () => realJwtModule);
});

const { createDevAuthService } = await import("./dev-auth");

// ---------------------------------------------------------------------------
// A stand-in for the PRODUCTION auth service built from the same pure pieces
// the real one uses: the capability presets (`presetForLevel`) for a role's
// rules and the relation-tuple engine (`evaluateAccess`) for object checks.
// ---------------------------------------------------------------------------

const widgetResource = defineResource({ pluginId: "widgets" }, "widget", {
  label: "Widget",
  levels: {
    read: { description: "View widgets", isPublic: true },
    manage: { description: "Edit widgets" },
  },
});
const settingsRule = defineAccessRule(
  { pluginId: "widgets" },
  { label: "Settings", resource: "settings", level: "manage", description: "Change settings" },
);

const capabilities = defineCapabilities(
  { pluginId: "widgets", title: "Widgets" },
  {
    view: {
      title: "View widgets",
      description: "See widgets.",
      level: "view",
      rules: [widgetResource.rules.read],
    },
    edit: {
      title: "Edit widgets",
      description: "Change widgets.",
      level: "edit",
      rules: [widgetResource.rules.manage, settingsRule],
      requires: ["view"],
    },
  },
);
const registry = Object.values(capabilities);
const viewerRules = rulesForCapabilities({
  ids: presetForLevel({ level: "view", registry }).capabilityIds,
  registry,
});

const TOKEN_USER_PREFIX = "usr:";
const ANONYMOUS_RULES = ["widgets.widget.read"];

/** Tuples of the seeded database: the editor's team owns widget `w1` only. */
const dbTuples: Record<string, ObjectTuple[]> = {
  w1: [
    { relation: "owner", subjectType: "team", subjectId: DEV_PERSONA_TEAM.id },
  ],
};

function createProductionAuthStandIn(): AuthService {
  const users: Record<string, RealUser> = {
    [DEV_PERSONA_USERS.editor.id]: {
      type: "user",
      id: DEV_PERSONA_USERS.editor.id,
      name: "Dev Editor",
      roles: ["viewer"],
      accessRules: viewerRules,
      teamIds: [DEV_PERSONA_TEAM.id],
    },
    [DEV_PERSONA_USERS.viewer.id]: {
      type: "user",
      id: DEV_PERSONA_USERS.viewer.id,
      name: "Dev Viewer",
      roles: ["viewer"],
      accessRules: viewerRules,
      teamIds: [],
    },
  };
  return {
    // The production `authenticate` resolves a user-principal bearer token to
    // the user's live enrichment.
    authenticate: async (request) => {
      const token = request.headers.get("Authorization")?.replace("Bearer ", "");
      if (!token?.startsWith(TOKEN_USER_PREFIX)) return;
      return users[token.slice(TOKEN_USER_PREFIX.length)];
    },
    getCredentials: async () => ({ headers: {} }),
    getAnonymousAccessRules: async () => ANONYMOUS_RULES,
    check: async ({ userId, objectId, action, hasGlobalAccess }) => ({
      hasAccess: evaluateAccess({
        tuples: dbTuples[objectId] ?? [],
        userTeamIds: users[userId]?.teamIds ?? [],
        action,
        hasGlobalAccess,
      }),
    }),
    listAccessibleObjectIds: async ({ objectIds }) => objectIds,
    resolveReadScope: async () => ({ kind: "all", except: [] }),
    filterPublicObjectIds: async ({ objectIds }) => objectIds,
    hasAnyTypeGrant: async () => ({ hasGrant: false }),
    hasCreateCapability: async () => ({ hasCapability: false }),
    authorizeCreate: async () => ({ ownerTeamId: null, isPrivate: false }),
    setOwner: async () => {},
    deleteObjectRelations: async () => {},
  };
}

const allRules = () => [
  { id: widgetResource.rules.read.qualifiedId },
  { id: widgetResource.rules.manage.qualifiedId },
  { id: settingsRule.qualifiedId },
];

function devAuth({
  persona,
}: {
  persona?: "admin" | "editor" | "viewer" | "guest";
}) {
  return createDevAuthService({
    getAllAccessRules: allRules,
    pluginId: "widgets",
    productionAuth: createProductionAuthStandIn(),
    persona,
  });
}

// ---------------------------------------------------------------------------
// The persona verdicts, through the REAL `autoAuthMiddleware`
// ---------------------------------------------------------------------------

const contracts = {
  // A global manage procedure (a settings change): no team scoping.
  changeSettings: proc({
    userType: "authenticated",
    ai: { exclude: "Test fixture." },
    docs: { summary: "Change settings" },
    operationType: "mutation",
    access: [settingsRule],
  }).output(z.object({ ok: z.boolean() })),
  // A team-scoped manage procedure on one widget.
  updateWidget: proc({
    userType: "authenticated",
    ai: { exclude: "Test fixture." },
    docs: { summary: "Update a widget" },
    operationType: "mutation",
    access: [widgetResource.rules.manage],
    instanceAccess: { by: "id", idParam: "id" },
  })
    .input(z.object({ id: z.string() }))
    .output(z.object({ ok: z.boolean() })),
  // A read procedure anyone with the read rule (including a guest) may call.
  listWidgets: proc({
    userType: "public",
    ai: { exclude: "Test fixture." },
    docs: { summary: "List widgets" },
    operationType: "query",
    access: [widgetResource.rules.read],
    instanceAccess: { by: "global" },
  }).output(z.object({ ok: z.boolean() })),
};

type Persona = "admin" | "editor" | "viewer" | "guest";

async function allowed({
  persona,
  procedure,
  input,
}: {
  persona: Persona;
  procedure: "changeSettings" | "updateWidget" | "listWidgets";
  input?: { id: string };
}): Promise<boolean> {
  const auth = devAuth({ persona });
  const request = new Request("http://dev.local/api");
  const user = await auth.authenticate(request);
  const os = implementContract(contracts);
  const handler = () => ({ ok: true });
  const context: RpcContext = {
    ...createMockRpcContext(),
    pluginMetadata: testPluginMetadata({ pluginId: "widgets" }),
    auth,
    user,
  };
  try {
    switch (procedure) {
      case "changeSettings": {
        await call(os.changeSettings.handler(handler), undefined, { context });
        break;
      }
      case "updateWidget": {
        await call(os.updateWidget.handler(handler), input ?? { id: "" }, {
          context,
        });
        break;
      }
      case "listWidgets": {
        await call(os.listWidgets.handler(handler), undefined, { context });
        break;
      }
    }
    return true;
  } catch {
    return false;
  }
}

describe("dev personas run through the real authorization path", () => {
  it("admin may call every procedure, including a team-scoped one it has no grant on", async () => {
    expect(await allowed({ persona: "admin", procedure: "changeSettings" })).toBe(true);
    expect(await allowed({ persona: "admin", procedure: "updateWidget", input: { id: "w2" } })).toBe(true);
    expect(await allowed({ persona: "admin", procedure: "listWidgets" })).toBe(true);
  });

  it("editor is denied a global manage procedure (no global manage rule)", async () => {
    expect(await allowed({ persona: "editor", procedure: "changeSettings" })).toBe(false);
  });

  it("editor may manage the widget its team owns but not another", async () => {
    expect(await allowed({ persona: "editor", procedure: "updateWidget", input: { id: "w1" } })).toBe(true);
    expect(await allowed({ persona: "editor", procedure: "updateWidget", input: { id: "w2" } })).toBe(false);
  });

  it("editor may call a read procedure", async () => {
    expect(await allowed({ persona: "editor", procedure: "listWidgets" })).toBe(true);
  });

  it("viewer may read but is denied global manage and team-scoped manage", async () => {
    expect(await allowed({ persona: "viewer", procedure: "listWidgets" })).toBe(true);
    expect(await allowed({ persona: "viewer", procedure: "changeSettings" })).toBe(false);
    expect(await allowed({ persona: "viewer", procedure: "updateWidget", input: { id: "w1" } })).toBe(false);
  });

  it("guest is denied everything that needs sign-in and reads through the anonymous role", async () => {
    expect(await allowed({ persona: "guest", procedure: "changeSettings" })).toBe(false);
    expect(await allowed({ persona: "guest", procedure: "updateWidget", input: { id: "w1" } })).toBe(false);
    expect(await allowed({ persona: "guest", procedure: "listWidgets" })).toBe(true);
  });
});

describe("createDevAuthService identities", () => {
  it("admin authenticates as the stable all-rules dev user", async () => {
    const user = await devAuth({}).authenticate(new Request("http://x"));
    if (!user || user.type !== "user") throw new Error("expected RealUser");
    expect(user.id).toBe("dev-user");
    expect(user.email).toBe("dev@checkstack.local");
    expect(user.roles).toEqual(["admin"]);
    expect(user.teamIds).toEqual([]);
    expect(user.accessRules).toEqual(allRules().map((r) => r.id));
  });

  it("re-reads access rules on each authenticate (rules registered later still apply)", async () => {
    const rules = [{ id: "first.rule" }];
    const svc = createDevAuthService({
      getAllAccessRules: () => rules,
      pluginId: "dev",
      productionAuth: createProductionAuthStandIn(),
    });
    const before = await svc.authenticate(new Request("http://x"));
    if (!before || before.type !== "user") throw new Error("expected RealUser");
    expect(before.accessRules).toEqual(["first.rule"]);
    rules.push({ id: "second.rule" });
    const after = await svc.authenticate(new Request("http://x"));
    if (!after || after.type !== "user") throw new Error("expected RealUser");
    expect(after.accessRules).toEqual(["first.rule", "second.rule"]);
  });

  it("editor and viewer come from the production service, not the synthetic user", async () => {
    const editor = await devAuth({ persona: "editor" }).authenticate(
      new Request("http://x"),
    );
    if (!editor || editor.type !== "user") throw new Error("expected RealUser");
    expect(editor.id).toBe(DEV_PERSONA_USERS.editor.id);
    expect(editor.teamIds).toEqual([DEV_PERSONA_TEAM.id]);
    expect(editor.accessRules).toEqual(viewerRules);
    expect(editor.accessRules).not.toContain(settingsRule.qualifiedId);

    const viewer = await devAuth({ persona: "viewer" }).authenticate(
      new Request("http://x"),
    );
    if (!viewer || viewer.type !== "user") throw new Error("expected RealUser");
    expect(viewer.id).toBe(DEV_PERSONA_USERS.viewer.id);
    expect(viewer.teamIds).toEqual([]);
  });

  it("guest has no principal", async () => {
    expect(
      await devAuth({ persona: "guest" }).authenticate(new Request("http://x")),
    ).toBeUndefined();
  });

  it("the switcher cookie overrides the default persona per request", async () => {
    const svc = devAuth({ persona: "admin" });
    const asViewer = await svc.authenticate(
      new Request("http://x", {
        headers: { cookie: `a=b; ${DEV_PERSONA_COOKIE}=viewer` },
      }),
    );
    if (!asViewer || asViewer.type !== "user") throw new Error("expected RealUser");
    expect(asViewer.id).toBe(DEV_PERSONA_USERS.viewer.id);

    const asGuest = await svc.authenticate(
      new Request("http://x", {
        headers: { cookie: `${DEV_PERSONA_COOKIE}=guest` },
      }),
    );
    expect(asGuest).toBeUndefined();
  });

  it("an unknown cookie value falls back to the default persona", async () => {
    const user = await devAuth({ persona: "viewer" }).authenticate(
      new Request("http://x", {
        headers: { cookie: `${DEV_PERSONA_COOKIE}=root` },
      }),
    );
    if (!user || user.type !== "user") throw new Error("expected RealUser");
    expect(user.id).toBe(DEV_PERSONA_USERS.viewer.id);
  });

  it("honors real SERVICE tokens for every persona (S2S calls stay services)", async () => {
    for (const persona of ["admin", "editor", "viewer", "guest"] as const) {
      const principal = await devAuth({ persona }).authenticate(
        new Request("http://x", {
          headers: { Authorization: "Bearer svc:incident" },
        }),
      );
      expect(principal).toEqual({ type: "service", pluginId: "incident" });
    }
  });

  it("admin falls back to the dev user for tokens it cannot verify", async () => {
    const principal = await devAuth({}).authenticate(
      new Request("http://x", {
        headers: { Authorization: "Bearer not-a-real-token" },
      }),
    );
    if (!principal || principal.type !== "user") {
      throw new Error("expected RealUser");
    }
    expect(principal.id).toBe("dev-user");
  });

  it("getCredentials mints a service token scoped to this plugin", async () => {
    const svc = createDevAuthService({
      getAllAccessRules: () => [],
      pluginId: "notification",
      productionAuth: createProductionAuthStandIn(),
    });
    const creds = await svc.getCredentials();
    expect(creds.headers.Authorization).toBe("Bearer svc:notification");
  });
});

describe("createDevAuthService object checks", () => {
  const params = {
    userType: "user" as const,
    objectType: "widgets.widget",
    objectId: "w2",
    action: "manage" as const,
    hasGlobalAccess: false,
  };

  it("the dev admin is granted every object check", async () => {
    const svc = devAuth({});
    expect(await svc.check({ ...params, userId: "dev-user" })).toEqual({
      hasAccess: true,
    });
    expect(
      await svc.listAccessibleObjectIds({
        ...params,
        userId: "dev-user",
        objectIds: ["a", "b"],
        action: "read",
      }),
    ).toEqual(["a", "b"]);
    expect(
      await svc.resolveReadScope({
        userId: "dev-user",
        objectType: "widgets.widget",
        action: "read",
        hasGlobalAccess: true,
      }),
    ).toEqual({ kind: "all", except: [] });
  });

  it("every other principal is delegated to the production engine", async () => {
    const svc = devAuth({});
    expect(
      await svc.check({ ...params, userId: DEV_PERSONA_USERS.editor.id }),
    ).toEqual({ hasAccess: false });
    expect(
      await svc.check({
        ...params,
        objectId: "w1",
        userId: DEV_PERSONA_USERS.editor.id,
      }),
    ).toEqual({ hasAccess: true });
    expect(
      await svc.hasAnyTypeGrant({
        userId: DEV_PERSONA_USERS.viewer.id,
        userType: "user",
        objectType: "widgets.widget",
        action: "manage",
      }),
    ).toEqual({ hasGrant: false });
  });

  it("anonymous rules come from the production anonymous role", async () => {
    expect(await devAuth({}).getAnonymousAccessRules()).toEqual(
      ANONYMOUS_RULES,
    );
  });
});
