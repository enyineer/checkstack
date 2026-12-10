import { describe, expect, it } from "bun:test";
import {
  DEV_ADMIN_IDENTITY,
  DEV_PERSONA_COOKIE,
  DEV_PERSONA_TEAM,
  DEV_PERSONA_USERS,
  buildDevPersonaSeed,
  devPersonaSchema,
  identityOfPersona,
  personaFromCookieHeader,
} from "./dev-personas";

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
