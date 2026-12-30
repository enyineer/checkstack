import { describe, expect, test } from "bun:test";
import type { AuthService, RealUser, ServiceUser } from "@checkstack/backend-api";
import {
  incidentAccess,
  pluginMetadata,
  type IncidentVisibility,
} from "@checkstack/incident-common";
import {
  isVisibleAtAudience,
  filterByAudience,
  scopeAuthors,
  scopeEditHistory,
  resolveIncidentAudience,
  resolveIncidentManage,
  canEditIncidentUpdate,
  type ReadAudience,
} from "./read-visibility";

const MANAGE_ID = incidentAccess.incident.manage.qualifiedId;

const INTERNAL_ID = incidentAccess.internal.qualifiedId;
const OPERATE_ID = incidentAccess.incident.operate.qualifiedId;

/** Auth stub whose `check` returns a fixed verdict and records its calls. */
function fakeAuth(hasAccess: boolean): Pick<AuthService, "check"> {
  return {
    check: async () => ({ hasAccess }),
  };
}

describe("isVisibleAtAudience", () => {
  const rows: Array<[IncidentVisibility, ReadAudience, boolean]> = [
    ["public", "public", true],
    ["logged_in", "public", false],
    ["internal", "public", false],
    ["public", "authenticated", true],
    ["logged_in", "authenticated", true],
    ["internal", "authenticated", false],
    ["public", "manager", true],
    ["logged_in", "manager", true],
    ["internal", "manager", true],
  ];
  test.each(rows)("%s @ %s => %s", (visibility, audience, expected) => {
    expect(isVisibleAtAudience(visibility, audience)).toBe(expected);
  });
});

describe("filterByAudience", () => {
  const items: Array<{ id: string; visibility: IncidentVisibility }> = [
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
      visibility: "public" as IncidentVisibility,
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

describe("resolveIncidentAudience", () => {
  test("no user => public", async () => {
    const audience = await resolveIncidentAudience({
      context: { user: undefined, auth: fakeAuth(false) },
      incidentId: "inc1",
    });
    expect(audience).toBe("public");
  });

  test("service user => manager (trusted)", async () => {
    const user: ServiceUser = { type: "service", pluginId: "other" };
    const audience = await resolveIncidentAudience({
      context: { user, auth: fakeAuth(false) },
      incidentId: "inc1",
    });
    expect(audience).toBe("manager");
  });

  test("global manage rule => manager", async () => {
    const user: RealUser = { type: "user", id: "u1", accessRules: [MANAGE_ID] };
    const audience = await resolveIncidentAudience({
      context: { user, auth: fakeAuth(false) },
      incidentId: "inc1",
    });
    expect(audience).toBe("manager");
  });

  test("wildcard rule => manager", async () => {
    const user: RealUser = { type: "user", id: "u1", accessRules: ["*"] };
    const audience = await resolveIncidentAudience({
      context: { user, auth: fakeAuth(false) },
      incidentId: "inc1",
    });
    expect(audience).toBe("manager");
  });

  test("team grant on this incident => manager", async () => {
    const user: RealUser = { type: "user", id: "u1", accessRules: [] };
    const audience = await resolveIncidentAudience({
      context: { user, auth: fakeAuth(true) },
      incidentId: "inc1",
    });
    expect(audience).toBe("manager");
  });

  test("authenticated non-manager => authenticated", async () => {
    const user: RealUser = { type: "user", id: "u1", accessRules: [] };
    const audience = await resolveIncidentAudience({
      context: { user, auth: fakeAuth(false) },
      incidentId: "inc1",
    });
    expect(audience).toBe("authenticated");
  });
});

describe("internal detail is its own rule (View internal incident updates)", () => {
  test("holding only the internal rule => manager audience (sees internal)", async () => {
    const user: RealUser = {
      type: "user",
      id: "u1",
      accessRules: [INTERNAL_ID],
    };
    const audience = await resolveIncidentAudience({
      context: { user, auth: fakeAuth(false) },
      incidentId: "inc1",
    });
    expect(audience).toBe("manager");
  });

  test("responding (operate) alone does NOT reveal internal detail", async () => {
    const user: RealUser = {
      type: "user",
      id: "u1",
      accessRules: [OPERATE_ID],
    };
    const audience = await resolveIncidentAudience({
      context: { user, auth: fakeAuth(false) },
      incidentId: "inc1",
    });
    expect(audience).toBe("authenticated");
  });

  test("the internal rule does not make the caller a manager", async () => {
    const user: RealUser = {
      type: "user",
      id: "u1",
      accessRules: [INTERNAL_ID, OPERATE_ID],
    };
    expect(
      await resolveIncidentManage({
        context: { user, auth: fakeAuth(false) },
        incidentId: "inc1",
      }),
    ).toBe(false);
  });
});

describe("resolveIncidentManage", () => {
  test("anonymous is not a manager", async () => {
    expect(
      await resolveIncidentManage({
        context: { user: undefined, auth: fakeAuth(true) },
        incidentId: "inc1",
      }),
    ).toBe(false);
  });
  test("global manage and a team grant both manage", async () => {
    const withRule: RealUser = { type: "user", id: "u1", accessRules: [MANAGE_ID] };
    const withoutRule: RealUser = { type: "user", id: "u2", accessRules: [] };
    expect(
      await resolveIncidentManage({
        context: { user: withRule, auth: fakeAuth(false) },
        incidentId: "inc1",
      }),
    ).toBe(true);
    expect(
      await resolveIncidentManage({
        context: { user: withoutRule, auth: fakeAuth(true) },
        incidentId: "inc1",
      }),
    ).toBe(true);
  });
});

describe("canEditIncidentUpdate (respond edits own updates, manage edits any)", () => {
  test("manager edits anyone's update", () => {
    expect(
      canEditIncidentUpdate({ isManager: true, updateCreatedBy: "a", userId: "b" }),
    ).toBe(true);
  });
  test("responder edits their own update", () => {
    expect(
      canEditIncidentUpdate({ isManager: false, updateCreatedBy: "a", userId: "a" }),
    ).toBe(true);
  });
  test("responder cannot edit someone else's update", () => {
    expect(
      canEditIncidentUpdate({ isManager: false, updateCreatedBy: "a", userId: "b" }),
    ).toBe(false);
  });
  test("responder cannot edit an update with no recorded author", () => {
    expect(
      canEditIncidentUpdate({ isManager: false, updateCreatedBy: undefined, userId: "b" }),
    ).toBe(false);
  });
});
