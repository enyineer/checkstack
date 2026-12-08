import { describe, expect, it } from "bun:test";
import { CreateWallLinkInputSchema, wallLinkViewProblems } from "./wall";

const dashboardScope = { kind: "dashboard" as const, dashboardId: "d1" };
const systemsScope = { kind: "systems" as const, systemIds: ["s1"] };

describe("wallLinkViewProblems", () => {
  it("accepts a dashboard view with a dashboard scope", () => {
    expect(wallLinkViewProblems({ view: "dashboard", scope: dashboardScope })).toEqual([]);
  });

  it("accepts a home view with systems or teams", () => {
    expect(wallLinkViewProblems({ view: "home", scope: systemsScope })).toEqual([]);
    expect(
      wallLinkViewProblems({ view: "home", scope: { kind: "teams", teamIds: ["t"] } }),
    ).toEqual([]);
  });

  it("rejects a dashboard view with another scope", () => {
    expect(wallLinkViewProblems({ view: "dashboard", scope: systemsScope })).toHaveLength(1);
  });

  it("rejects a dashboard view with an environment", () => {
    expect(
      wallLinkViewProblems({ view: "dashboard", scope: dashboardScope, environmentId: "e" }),
    ).toHaveLength(1);
  });

  it("rejects a home view with a dashboard scope", () => {
    expect(wallLinkViewProblems({ view: "home", scope: dashboardScope })).toHaveLength(1);
  });
});

describe("CreateWallLinkInputSchema", () => {
  it("defaults to the home view", () => {
    const parsed = CreateWallLinkInputSchema.parse({ name: "TV", scope: systemsScope });
    expect(parsed.view).toBe("home");
  });

  it("accepts a dashboard link", () => {
    const parsed = CreateWallLinkInputSchema.parse({
      name: "TV",
      view: "dashboard",
      scope: dashboardScope,
      expiresInDays: 7,
    });
    expect(parsed.scope).toEqual(dashboardScope);
  });

  it("rejects mismatched view and scope", () => {
    expect(
      CreateWallLinkInputSchema.safeParse({ name: "TV", view: "dashboard", scope: systemsScope })
        .success,
    ).toBe(false);
    expect(
      CreateWallLinkInputSchema.safeParse({ name: "TV", view: "home", scope: dashboardScope })
        .success,
    ).toBe(false);
  });

  it("rejects a dashboard dashboardId that is empty", () => {
    expect(
      CreateWallLinkInputSchema.safeParse({
        name: "TV",
        view: "dashboard",
        scope: { kind: "dashboard", dashboardId: "" },
      }).success,
    ).toBe(false);
  });
});
