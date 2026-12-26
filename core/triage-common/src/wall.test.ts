import { describe, expect, it } from "bun:test";
import { CreateWallLinkInputSchema, wallLinkViewProblems } from "./wall";

const VIEW = "dashboards.dashboard";
const dashboardScope = { kind: "dashboard" as const, dashboardId: "d1" };
const systemsScope = { kind: "systems" as const, systemIds: ["s1"] };

describe("wallLinkViewProblems", () => {
  it("leaves a contributed view's scope to its provider", () => {
    expect(wallLinkViewProblems({ view: VIEW, scope: dashboardScope })).toEqual([]);
    expect(wallLinkViewProblems({ view: VIEW, scope: systemsScope })).toEqual([]);
  });

  it("accepts a home view with systems or teams", () => {
    expect(wallLinkViewProblems({ view: "home", scope: systemsScope })).toEqual([]);
    expect(
      wallLinkViewProblems({ view: "home", scope: { kind: "teams", teamIds: ["t"] } }),
    ).toEqual([]);
  });

  it("rejects a home view with another scope", () => {
    expect(wallLinkViewProblems({ view: "home", scope: dashboardScope })).toHaveLength(1);
  });
});

describe("CreateWallLinkInputSchema", () => {
  it("defaults to the home view", () => {
    const parsed = CreateWallLinkInputSchema.parse({ name: "TV", scope: systemsScope });
    expect(parsed.view).toBe("home");
  });

  it("accepts a contributed view link and keeps its scope fields", () => {
    const parsed = CreateWallLinkInputSchema.parse({
      name: "TV",
      view: VIEW,
      scope: dashboardScope,
      expiresInDays: 7,
    });
    expect(parsed.scope).toEqual(dashboardScope);
  });

  it("rejects a home link with a foreign scope", () => {
    expect(
      CreateWallLinkInputSchema.safeParse({ name: "TV", view: "home", scope: dashboardScope })
        .success,
    ).toBe(false);
  });

  it("rejects an empty systems list instead of reading it as a view scope", () => {
    expect(
      CreateWallLinkInputSchema.safeParse({
        name: "TV",
        scope: { kind: "systems", systemIds: [] },
      }).success,
    ).toBe(false);
  });
});
