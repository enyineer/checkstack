import { NO_TEAM_GRANTS, teamGrantTypes } from "@checkstack/common";
import { describe, expect, it } from "bun:test";
import type { GatePrincipal } from "@checkstack/common";
import { triageAccess, triageContract } from "@checkstack/triage-common";
import {
  homeBands,
  homeHeaderOwner,
  homeSections,
  isSectionCollapsed,
  toggleHiddenSection,
} from "./home-sections.logic";

const principal = (overrides: Partial<GatePrincipal> = {}): GatePrincipal => ({
  isAuthenticated: true,
  accessRules: [],
  isInAnyTeam: false,
  managesAnyTeam: false,
  teamGrants: NO_TEAM_GRANTS,
  ...overrides,
});

const triage = {
  extensionId: "triage.home",
  id: "triage",
  title: "Triage",
  order: 0,
  gate: { anyRule: [triageAccess.issues] },
};
const pinned = { extensionId: "dashboards.home", id: "pinned-dashboards", title: "Test section", order: 100 };

describe("homeSections", () => {
  it("stacks every allowed section by order, then id", () => {
    const sections = homeSections({
      sections: [pinned, triage, { extensionId: "b", id: "b", title: "Test section", order: 100 }],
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
      id: "triage", title: "Section",
      gate: { procedure: triageContract.getIssues },
    };
    const visible = homeSections({
      sections: [teamGated],
      principal: principal({
        isInAnyTeam: true,
        teamGrants: teamGrantTypes({ manage: ["catalog.system"], create: ["catalog.system"] }),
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
        { extensionId: "x", id: "", title: "Empty" },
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
        band: "top",
        title: "Test section",
        hideable: false,
      },
    ]);
  });
});

describe("homeHeaderOwner", () => {
  const titled = {
    extensionId: "triage.open",
    id: "open-problems", title: "Section",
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

describe("homeBands", () => {
  const sections = homeSections({
    sections: [
      { extensionId: "t", id: "triage", title: "Test section", order: 0, pageTitle: true, band: "lower" },
      { extensionId: "i", id: "incidents", title: "Test section", order: 5 },
      { extensionId: "r", id: "reliability", order: 220, band: "lower", title: "Reliability" },
      { extensionId: "a", id: "announcements", title: "Test section", order: 500, band: "lower", hideable: false },
      { extensionId: "d", id: "pinned-dashboards", title: "Test section", order: 100, band: "lower" },
    ],
    principal: principal(),
  });

  it("defaults to the top band; a title section is always top and never hideable", () => {
    const { top } = homeBands({ sections, hiddenSections: [] });
    expect(top.map((section) => section.id)).toEqual(["triage", "incidents"]);
    expect(top.every((section) => !section.hideable)).toBe(true);
  });

  it("orders the lower band by order and keeps declared titles", () => {
    const { lower } = homeBands({ sections, hiddenSections: [] });
    expect(lower.map((section) => section.id)).toEqual([
      "pinned-dashboards",
      "reliability",
      "announcements",
    ]);
    expect(lower.find((section) => section.id === "reliability")?.title).toBe("Reliability");
  });

  it("leaves out hidden hideable sections, keeps them in the Customize list", () => {
    const { lower, customizable } = homeBands({
      sections,
      hiddenSections: ["reliability"],
    });
    expect(lower.map((section) => section.id)).toEqual(["pinned-dashboards", "announcements"]);
    expect(customizable.map((section) => section.id)).toEqual([
      "pinned-dashboards",
      "reliability",
    ]);
  });

  it("ignores hidden ids that name top-band or non-hideable sections", () => {
    const { top, lower } = homeBands({
      sections,
      hiddenSections: ["triage", "incidents", "announcements", "nope"],
    });
    expect(top.map((section) => section.id)).toEqual(["triage", "incidents"]);
    expect(lower.map((section) => section.id)).toContain("announcements");
  });

  it("never lists the top band in the Customize menu", () => {
    const { customizable } = homeBands({ sections, hiddenSections: [] });
    expect(customizable.map((section) => section.id)).not.toContain("triage");
    expect(customizable.map((section) => section.id)).not.toContain("incidents");
  });
});

describe("isSectionCollapsed", () => {
  const none = {};
  const red = { red: true, loaded: true };
  it("never collapses the top band", () => {
    expect(
      isSectionCollapsed({ band: "top", attention: red, choices: { x: true }, id: "x" }),
    ).toBe(false);
  });
  it("collapses the lower band by default while red", () => {
    expect(isSectionCollapsed({ band: "lower", attention: red, choices: none, id: "x" })).toBe(true);
  });
  it("lets the user unfold and fold in both directions, whatever the attention state", () => {
    expect(isSectionCollapsed({ band: "lower", attention: red, choices: { x: false }, id: "x" })).toBe(false);
    expect(isSectionCollapsed({ band: "lower", attention: red, choices: { x: false }, id: "y" })).toBe(true);
    const green = { red: false, loaded: true };
    expect(isSectionCollapsed({ band: "lower", attention: green, choices: { x: true }, id: "x" })).toBe(true);
  });
  it("stays expanded when nothing is red or the answer is unknown", () => {
    expect(
      isSectionCollapsed({ band: "lower", attention: { red: false, loaded: true }, choices: none, id: "x" }),
    ).toBe(false);
    expect(
      isSectionCollapsed({ band: "lower", attention: { red: true, loaded: false }, choices: none, id: "x" }),
    ).toBe(false);
  });
});


describe("toggleHiddenSection", () => {
  const customizable = [{ id: "reliability" }, { id: "announcements" }];
  it("hides a visible section and shows a hidden one", () => {
    expect(toggleHiddenSection({ hiddenSections: [], id: "reliability", customizable })).toEqual(["reliability"]);
    expect(
      toggleHiddenSection({ hiddenSections: ["reliability"], id: "reliability", customizable }),
    ).toEqual([]);
  });
  it("keeps stored ids it does not know and refuses a non-customizable id", () => {
    expect(
      toggleHiddenSection({ hiddenSections: ["gone"], id: "announcements", customizable }),
    ).toEqual(["gone", "announcements"]);
    expect(toggleHiddenSection({ hiddenSections: ["gone"], id: "triage", customizable })).toEqual(["gone"]);
  });
});
