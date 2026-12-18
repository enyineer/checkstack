import { describe, expect, it } from "bun:test";
import type { WallLink } from "@checkstack/triage-common";
import {
  expiryChoiceLabel,
  sortWallLinks,
  validateWallLinkDraft,
  visibleWallLinkErrors,
  wallLinkScopeSummary,
  wallLinkStatusDisplay,
  wallLinkUrl,
} from "./wallLinks.logic";
import { wallTokenFromHash } from "./wall.logic";

const link = ({
  id,
  status,
  createdAt,
}: {
  id: string;
  status: WallLink["status"];
  createdAt: string;
}): WallLink => ({
  id,
  name: id,
  prefix: "ckwall_ab",
  view: "home",
  scope: { kind: "systems", systemIds: ["s1"] },
  environmentId: null,
  createdByName: "Ada",
  createdAt: new Date(createdAt),
  expiresAt: null,
  lastUsedAt: null,
  revokedAt: null,
  status,
});

describe("wallLinks.logic", () => {
  it("labels expiry choices", () => {
    expect(expiryChoiceLabel(0)).toBe("Never (until revoked)");
    expect(expiryChoiceLabel(30)).toBe("30 days");
  });

  it("maps status to a chip", () => {
    expect(wallLinkStatusDisplay({ link: { status: "active" } }).label).toBe("Active");
    expect(wallLinkStatusDisplay({ link: { status: "expired" } }).status).toBe("down");
    expect(wallLinkStatusDisplay({ link: { status: "revoked" } }).status).toBe("neutral");
  });

  it("sorts active first, then newest", () => {
    const sorted = sortWallLinks([
      link({ id: "old", status: "active", createdAt: "2026-01-01" }),
      link({ id: "rev", status: "revoked", createdAt: "2026-06-01" }),
      link({ id: "new", status: "active", createdAt: "2026-05-01" }),
      link({ id: "exp", status: "expired", createdAt: "2026-06-01" }),
    ]);
    expect(sorted.map((l) => l.id)).toEqual(["new", "old", "exp", "rev"]);
  });

  it("summarises a scope with known names and a remainder", () => {
    const names = new Map([
      ["a", "API"],
      ["b", "Billing"],
      ["c", "Checkout"],
    ]);
    expect(
      wallLinkScopeSummary({
        scope: { kind: "systems", systemIds: ["a", "b", "c", "x"] },
        names,
      }),
    ).toBe("API, Billing +2 more");
    expect(
      wallLinkScopeSummary({ scope: { kind: "systems", systemIds: ["a"] }, names }),
    ).toBe("API");
    expect(
      wallLinkScopeSummary({ scope: { kind: "teams", teamIds: ["t1"] }, names }),
    ).toBe("1 team");
    expect(
      wallLinkScopeSummary({ scope: { kind: "teams", teamIds: ["t1", "t2"] }, names }),
    ).toBe("2 teams");
  });

  it("validates the draft with every problem at once", () => {
    expect(validateWallLinkDraft({ name: " ", selectedIds: [], kind: "teams" })).toEqual({
      name: "Give the link a name, e.g. the screen it runs on.",
      scope: "Pick at least one team.",
    });
    expect(
      validateWallLinkDraft({ name: "Lobby TV", selectedIds: ["s1"], kind: "systems" }),
    ).toEqual({});
  });

  it("builds a URL whose fragment round-trips to the token", () => {
    const token = "ckwall_0b9f_abc-DEF_123";
    const url = wallLinkUrl({
      origin: "https://checkstack.example",
      wallPath: "/triage/wall",
      token,
    });
    expect(url).toBe(`https://checkstack.example/triage/wall#${token}`);
    expect(wallTokenFromHash({ hash: new URL(url).hash })).toBe(token);
  });

  it("summarizes a dashboard link by its name, or generically when unknown", () => {
    const scope = { kind: "dashboard" as const, dashboardId: "d1" };
    const viewTarget = { label: "Dashboard", targetId: "d1" };
    expect(
      wallLinkScopeSummary({ scope, names: new Map([["d1", "Ops"]]), viewTarget }),
    ).toBe("Dashboard: Ops");
    expect(wallLinkScopeSummary({ scope, names: new Map(), viewTarget })).toBe("A dashboard");
  });

  it("asks for a dashboard when none is picked", () => {
    expect(
      validateWallLinkDraft({ name: "TV", selectedIds: [], kind: "dashboard" }).scope,
    ).toBe("Pick a dashboard.");
    expect(
      validateWallLinkDraft({ name: "TV", selectedIds: ["d1"], kind: "dashboard" }),
    ).toEqual({});
  });
});

describe("visibleWallLinkErrors", () => {
  const errors = { name: "Give the link a name.", scope: "Pick a dashboard." };

  it("shows nothing on a pristine form", () => {
    expect(
      visibleWallLinkErrors({ errors, nameTouched: false, submitted: false }),
    ).toEqual({});
  });

  it("leaving the name field shows only the name error, never the scope one", () => {
    expect(
      visibleWallLinkErrors({ errors, nameTouched: true, submitted: false }),
    ).toEqual({ name: errors.name });
  });

  it("shows every error after a submit attempt", () => {
    expect(
      visibleWallLinkErrors({ errors, nameTouched: false, submitted: true }),
    ).toEqual(errors);
  });

  it("shows nothing when the draft is valid", () => {
    expect(
      visibleWallLinkErrors({ errors: {}, nameTouched: true, submitted: true }),
    ).toEqual({});
  });
});
