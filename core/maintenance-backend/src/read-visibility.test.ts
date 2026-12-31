import { describe, expect, test } from "bun:test";
import type { AuthService, RealUser, ServiceUser } from "@checkstack/backend-api";
import {
  maintenanceAccess,
  pluginMetadata,
  type MaintenanceVisibility,
} from "@checkstack/maintenance-common";
import {
  isVisibleAtAudience,
  filterByAudience,
  scopeAuthors,
  scopeEditHistory,
  resolveMaintenanceAudience,
  resolveMaintenanceManage,
  canEditMaintenanceUpdate,
  type ReadAudience,
} from "./read-visibility";

const MANAGE_ID = maintenanceAccess.maintenance.manage.qualifiedId;

const INTERNAL_ID = maintenanceAccess.internal.qualifiedId;
const OPERATE_ID = maintenanceAccess.maintenance.operate.qualifiedId;

/** Auth stub whose `check` returns a fixed verdict. */
function fakeAuth(hasAccess: boolean): Pick<AuthService, "check"> {
  return {
    check: async () => ({ hasAccess }),
  };
}

describe("isVisibleAtAudience", () => {
  const rows: Array<[MaintenanceVisibility, ReadAudience, boolean]> = [
    ["public", "public", true],
    ["logged_in", "public", false],
    ["internal", "public", false],
    ["public", "authenticated", true],
    ["logged_in", "authenticated", true],
    ["internal", "authenticated", false],
    ["internal", "manager", true],
  ];
  test.each(rows)("%s @ %s => %s", (visibility, audience, expected) => {
    expect(isVisibleAtAudience(visibility, audience)).toBe(expected);
  });
});

describe("filterByAudience", () => {
  const items: Array<{ id: string; visibility: MaintenanceVisibility }> = [
    { id: "p", visibility: "public" },
    { id: "l", visibility: "logged_in" },
    { id: "i", visibility: "internal" },
  ];

  test("anonymous sees only public", () => {
    expect(filterByAudience(items, "public").map((i) => i.id)).toEqual(["p"]);
  });
  test("authenticated excludes internal", () => {
    expect(filterByAudience(items, "authenticated").map((i) => i.id)).toEqual([
      "p",
      "l",
    ]);
  });
  test("manager sees all", () => {
    expect(filterByAudience(items, "manager").map((i) => i.id)).toEqual([
      "p",
      "l",
      "i",
    ]);
  });
});

describe("scopeEditHistory", () => {
  // A now-public update whose PRIOR version was internal: exposing the history
  // to a non-manager would leak the prior internal content.
  const updates = [
    {
      id: "u1",
      visibility: "public" as MaintenanceVisibility,
      editHistory: [
        {
          message: "secret internal note",
          visibility: "internal",
          createdAt: "2026-01-01T00:00:00.000Z",
          editedAt: "2026-01-01T01:00:00.000Z",
        },
      ],
    },
  ];

  test("manager keeps the edit history", () => {
    const [u] = scopeEditHistory(updates, "manager");
    expect(u.editHistory).toHaveLength(1);
  });

  test("authenticated non-manager gets history stripped", () => {
    const [u] = scopeEditHistory(updates, "authenticated");
    expect(u.editHistory).toBeUndefined();
  });

  test("public reader gets history stripped (no prior internal leak)", () => {
    const [u] = scopeEditHistory(updates, "public");
    expect(u.editHistory).toBeUndefined();
  });
});

describe("scopeAuthors", () => {
  const updates = [
    { id: "own", createdBy: "u1" },
    { id: "other", createdBy: "u2" },
    { id: "automatic", createdBy: undefined },
  ];
  const authors = (audience: ReadAudience, userId?: string) =>
    scopeAuthors({ updates, audience, userId }).map((u) => u.createdBy);

  test("manager sees who wrote each update", () => {
    expect(authors("manager", "u3")).toEqual(["u1", "u2", undefined]);
  });

  test("a signed-in reader recognizes only their own updates", () => {
    expect(authors("authenticated", "u1")).toEqual(["u1", undefined, undefined]);
    expect(authors("authenticated", "u3")).toEqual([undefined, undefined, undefined]);
  });

  test("an anonymous reader sees no author", () => {
    expect(authors("public")).toEqual([undefined, undefined, undefined]);
  });
});

describe("resolveMaintenanceAudience", () => {
  test("no user => public", async () => {
    expect(
      await resolveMaintenanceAudience({
        context: { user: undefined, auth: fakeAuth(false) },
        maintenanceId: "m1",
      }),
    ).toBe("public");
  });

  test("service user => manager (trusted)", async () => {
    const user: ServiceUser = { type: "service", pluginId: "other" };
    expect(
      await resolveMaintenanceAudience({
        context: { user, auth: fakeAuth(false) },
        maintenanceId: "m1",
      }),
    ).toBe("manager");
  });

  test("global manage rule => manager", async () => {
    const user: RealUser = { type: "user", id: "u1", accessRules: [MANAGE_ID] };
    expect(
      await resolveMaintenanceAudience({
        context: { user, auth: fakeAuth(false) },
        maintenanceId: "m1",
      }),
    ).toBe("manager");
  });

  test("team grant on this maintenance => manager", async () => {
    const user: RealUser = { type: "user", id: "u1", accessRules: [] };
    expect(
      await resolveMaintenanceAudience({
        context: { user, auth: fakeAuth(true) },
        maintenanceId: "m1",
      }),
    ).toBe("manager");
  });

  test("authenticated non-manager => authenticated", async () => {
    const user: RealUser = { type: "user", id: "u1", accessRules: [] };
    expect(
      await resolveMaintenanceAudience({
        context: { user, auth: fakeAuth(false) },
        maintenanceId: "m1",
      }),
    ).toBe("authenticated");
  });
});

describe("internal detail is its own rule (View internal maintenance updates)", () => {
  test("holding only the internal rule => manager audience (sees internal)", async () => {
    const user: RealUser = { type: "user", id: "u1", accessRules: [INTERNAL_ID] };
    expect(
      await resolveMaintenanceAudience({
        context: { user, auth: fakeAuth(false) },
        maintenanceId: "m1",
      }),
    ).toBe("manager");
  });

  test("responding (operate) alone does NOT reveal internal detail", async () => {
    const user: RealUser = { type: "user", id: "u1", accessRules: [OPERATE_ID] };
    expect(
      await resolveMaintenanceAudience({
        context: { user, auth: fakeAuth(false) },
        maintenanceId: "m1",
      }),
    ).toBe("authenticated");
  });

  test("the internal rule does not make the caller a manager", async () => {
    const user: RealUser = {
      type: "user",
      id: "u1",
      accessRules: [INTERNAL_ID, OPERATE_ID],
    };
    expect(
      await resolveMaintenanceManage({
        context: { user, auth: fakeAuth(false) },
        maintenanceId: "m1",
      }),
    ).toBe(false);
  });

  test("global manage and a team grant both manage", async () => {
    const withRule: RealUser = { type: "user", id: "u1", accessRules: [MANAGE_ID] };
    const withoutRule: RealUser = { type: "user", id: "u2", accessRules: [] };
    expect(
      await resolveMaintenanceManage({
        context: { user: withRule, auth: fakeAuth(false) },
        maintenanceId: "m1",
      }),
    ).toBe(true);
    expect(
      await resolveMaintenanceManage({
        context: { user: withoutRule, auth: fakeAuth(true) },
        maintenanceId: "m1",
      }),
    ).toBe(true);
  });
});

describe("canEditMaintenanceUpdate (respond edits own updates, manage edits any)", () => {
  test("manager edits anyone's update", () => {
    expect(
      canEditMaintenanceUpdate({ isManager: true, updateCreatedBy: "a", userId: "b" }),
    ).toBe(true);
  });
  test("responder edits their own update", () => {
    expect(
      canEditMaintenanceUpdate({ isManager: false, updateCreatedBy: "a", userId: "a" }),
    ).toBe(true);
  });
  test("responder cannot edit someone else's or an unattributed update", () => {
    expect(
      canEditMaintenanceUpdate({ isManager: false, updateCreatedBy: "a", userId: "b" }),
    ).toBe(false);
    expect(
      canEditMaintenanceUpdate({ isManager: false, updateCreatedBy: undefined, userId: "b" }),
    ).toBe(false);
  });
});
