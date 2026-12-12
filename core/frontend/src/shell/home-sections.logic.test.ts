import { describe, expect, it } from "bun:test";
import type { GatePrincipal } from "@checkstack/common";
import { triageAccess, triageContract } from "@checkstack/triage-common";
import { homeHeaderOwner, homeSections } from "./home-sections.logic";

const principal = (overrides: Partial<GatePrincipal> = {}): GatePrincipal => ({
  isAuthenticated: true,
  accessRules: [],
  isInAnyTeam: false,
  managesAnyTeam: false,
  manageableTypes: new Set<string>(),
  ...overrides,
});

const triage = {
  extensionId: "triage.home",
  id: "triage",
  order: 0,
  gate: { anyRule: [triageAccess.issues] },
};
const pinned = { extensionId: "dashboards.home", id: "pinned-dashboards", order: 100 };

describe("homeSections", () => {
  it("stacks every allowed section by order, then id", () => {
    const sections = homeSections({
      sections: [pinned, triage, { extensionId: "b", id: "b", order: 100 }],
      principal: principal({ accessRules: [triageAccess.issues.qualifiedId] }),
    });
    expect(sections.map((section) => section.id)).toEqual([
      "triage",
      "b",
      "pinned-dashboards",
    ]);
  });

  it("leaves out a section whose gate the visitor fails, keeping the rest", () => {
    const sections = homeSections({ sections: [triage, pinned], principal: principal() });
    expect(sections.map((section) => section.id)).toEqual(["pinned-dashboards"]);
  });

  it("evaluates a procedure gate team-aware (a team grant, no global rule)", () => {
    const teamGated = {
      extensionId: "triage.home",
      id: "triage",
      gate: { procedure: triageContract.getIssues },
    };
    const visible = homeSections({
      sections: [teamGated],
      principal: principal({
        isInAnyTeam: true,
        manageableTypes: new Set(["catalog.system"]),
      }),
    });
    const hidden = homeSections({ sections: [teamGated], principal: principal() });
    expect(visible.map((section) => section.id)).toEqual(["triage"]);
    expect(hidden).toEqual([]);
  });

  it("keeps the first registration of a duplicate id and drops empty ids", () => {
    const sections = homeSections({
      sections: [
        pinned,
        { ...pinned, extensionId: "other" },
        { extensionId: "x", id: "" },
      ],
      principal: principal(),
    });
    expect(sections).toEqual([
      {
        id: "pinned-dashboards",
        order: 100,
        extensionId: "dashboards.home",
        gate: undefined,
        pageTitle: false,
      },
    ]);
  });
});

describe("homeHeaderOwner", () => {
  const titled = {
    extensionId: "triage.open",
    id: "open-problems",
    order: 1,
    pageTitle: true,
  };

  it("lets a visible title section render Home's title and top cards", () => {
    const sections = homeSections({
      sections: [pinned, titled],
      principal: principal(),
    });
    expect(sections.map((section) => section.pageTitle)).toEqual([true, false]);
    expect(homeHeaderOwner({ sections })).toBe("section");
  });

  it("falls back to the shell when no visible section renders the title", () => {
    expect(
      homeHeaderOwner({
        sections: homeSections({ sections: [pinned], principal: principal() }),
      }),
    ).toBe("shell");
    // A title section the visitor may not see does not count.
    expect(
      homeHeaderOwner({
        sections: homeSections({
          sections: [
            { ...titled, gate: { anyRule: [triageAccess.issues] } },
            pinned,
          ],
          principal: principal(),
        }),
      }),
    ).toBe("shell");
    expect(homeHeaderOwner({ sections: [] })).toBe("shell");
  });
});
