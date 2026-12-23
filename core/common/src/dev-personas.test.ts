import { describe, expect, it } from "bun:test";
import {
  DEV_ADMIN_IDENTITY,
  DEV_PERSONA_COOKIE,
  DEV_PERSONA_TEAM,
  DEV_PERSONA_USERS,
  buildDevPersonaSeed,
  devPersonaPrincipal,
  devPersonaSchema,
  identityOfPersona,
  personaFromCookieHeader,
} from "./dev-personas";
import { defineAccessRule } from "./access-utils";
import {
  evaluateGate,
  NO_TEAM_GRANTS,
  teamGrantTypes,
} from "./gate";

describe("devPersonaSchema", () => {
  it("accepts the four personas and nothing else", () => {
    for (const persona of ["admin", "editor", "viewer", "guest"]) {
      expect(devPersonaSchema.safeParse(persona).success).toBe(true);
    }
    expect(devPersonaSchema.safeParse("root").success).toBe(false);
    expect(devPersonaSchema.safeParse("").success).toBe(false);
  });
});

describe("identityOfPersona", () => {
  it("maps each persona to its signed-in identity (guest has none)", () => {
    expect(identityOfPersona({ persona: "admin" })).toEqual(DEV_ADMIN_IDENTITY);
    expect(identityOfPersona({ persona: "editor" })).toEqual(
      DEV_PERSONA_USERS.editor,
    );
    expect(identityOfPersona({ persona: "viewer" })).toEqual(
      DEV_PERSONA_USERS.viewer,
    );
    expect(identityOfPersona({ persona: "guest" })).toBeUndefined();
  });
});

describe("personaFromCookieHeader", () => {
  it("reads the switcher cookie among others", () => {
    expect(
      personaFromCookieHeader({
        cookieHeader: `a=1; ${DEV_PERSONA_COOKIE}=editor; b=2`,
        fallback: "admin",
      }),
    ).toBe("editor");
  });

  it("falls back when the cookie is absent, empty or unknown", () => {
    expect(
      personaFromCookieHeader({ cookieHeader: undefined, fallback: "viewer" }),
    ).toBe("viewer");
    expect(
      personaFromCookieHeader({ cookieHeader: "a=1", fallback: "viewer" }),
    ).toBe("viewer");
    expect(
      personaFromCookieHeader({
        cookieHeader: `${DEV_PERSONA_COOKIE}=root`,
        fallback: "viewer",
      }),
    ).toBe("viewer");
  });
});

describe("buildDevPersonaSeed", () => {
  const seed = buildDevPersonaSeed({
    createCapableTypes: ["widgets.widget", "catalog.system", "widgets.widget"],
    viewerRoleId: "viewer",
  });

  it("makes editor and viewer real users holding only the viewer role", () => {
    expect(seed.users.map((u) => u.id)).toEqual(["dev-editor", "dev-viewer"]);
    expect(seed.userRoles).toEqual([
      { userId: "dev-editor", roleId: "viewer" },
      { userId: "dev-viewer", roleId: "viewer" },
    ]);
  });

  it("puts only the editor in the team", () => {
    expect(seed.teams.map((t) => t.id)).toEqual([DEV_PERSONA_TEAM.id]);
    expect(seed.userTeams).toEqual([
      { userId: "dev-editor", teamId: DEV_PERSONA_TEAM.id },
    ]);
  });

  it("grants the team creator on each create-capable type once, sorted", () => {
    expect(seed.tuples.map((t) => t.objectType)).toEqual([
      "catalog.system",
      "widgets.widget",
    ]);
    for (const tuple of seed.tuples) {
      expect(tuple).toMatchObject({
        objectId: "*",
        relation: "creator",
        subjectType: "team",
        subjectId: DEV_PERSONA_TEAM.id,
      });
    }
  });

  it("never grants an admin role", () => {
    expect(seed.userRoles.some((r) => r.roleId === "admin")).toBe(false);
  });
});

describe("devPersonaPrincipal", () => {
  const meta = { pluginId: "widgets" };
  const read = defineAccessRule({
    plugin: meta, label: "Widget", labelPlural: "Widgets",
    resource: "widget",
    level: "read",
    description: "View",
  });
  const manage = defineAccessRule({
    plugin: meta, label: "Widget", labelPlural: "Widgets",
    resource: "widget",
    level: "manage",
    description: "Edit",
  });
  const board = defineAccessRule({
    plugin: meta, label: "Board", labelPlural: "Boards",
    resource: "board",
    level: "read",
    description: "Board",
    isPublic: true,
  });
  const rules = [read, manage, board];
  const principal = (persona: Parameters<typeof devPersonaPrincipal>[0]["persona"]) =>
    devPersonaPrincipal({
      persona,
      rules,
      createCapableTypes: ["widgets.widget"],
    });

  it("the admin holds the wildcard and no team", () => {
    expect(principal("admin")).toMatchObject({
      isAuthenticated: true,
      accessRules: ["*"],
      isInAnyTeam: false,
    });
    expect(
      evaluateGate({ gate: { anyRule: [manage] }, principal: principal("admin") }),
    ).toBe(true);
  });

  it("the viewer holds every read rule, no manage rule, no team", () => {
    const viewer = principal("viewer");
    expect(viewer.isAuthenticated).toBe(true);
    expect([...viewer.accessRules].toSorted()).toEqual([
      "widgets.board.read",
      "widgets.widget.read",
    ]);
    expect(viewer.isInAnyTeam).toBe(false);
    expect(viewer.teamGrants).toEqual(NO_TEAM_GRANTS);
  });

  it("the editor is a (non-managing) team member holding the creator grants", () => {
    const editor = principal("editor");
    expect(editor.isInAnyTeam).toBe(true);
    expect(editor.managesAnyTeam).toBe(false);
    expect(editor.teamGrants).toEqual(
      teamGrantTypes({ create: ["widgets.widget"] }),
    );
    expect(editor.accessRules).toEqual(principal("viewer").accessRules);
  });

  it("the guest is signed out and holds only the public rules", () => {
    const guest = principal("guest");
    expect(guest.isAuthenticated).toBe(false);
    expect(guest.accessRules).toEqual(["widgets.board.read"]);
    expect(guest.isInAnyTeam).toBe(false);
  });

  it("takes the viewer and guest rule sets from the caller when given", () => {
    const custom = devPersonaPrincipal({
      persona: "viewer",
      rules,
      createCapableTypes: [],
      viewerRules: ["widgets.widget.read", "widgets.widget.operate"],
    });
    expect(custom.accessRules).toEqual([
      "widgets.widget.read",
      "widgets.widget.operate",
    ]);
    expect(
      devPersonaPrincipal({
        persona: "guest",
        rules,
        createCapableTypes: [],
        guestRules: [],
      }).accessRules,
    ).toEqual([]);
  });
});
