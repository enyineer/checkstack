import { describe, expect, it } from "bun:test";
import { triageAccess } from "@checkstack/triage-common";
import { homeSections } from "./home-sections.logic";

const triage = {
  extensionId: "triage.home",
  id: "triage",
  order: 0,
  accessRule: triageAccess.issues,
};
const pinned = { extensionId: "dashboards.home", id: "pinned-dashboards", order: 100 };

describe("homeSections", () => {
  it("stacks every allowed section by order, then id", () => {
    const sections = homeSections({
      sections: [pinned, triage, { extensionId: "b", id: "b", order: 100 }],
      grantedRules: [triageAccess.issues.qualifiedId],
    });
    expect(sections.map((section) => section.id)).toEqual([
      "triage",
      "b",
      "pinned-dashboards",
    ]);
  });

  it("leaves out a section whose rule the visitor lacks, keeping the rest", () => {
    const sections = homeSections({ sections: [triage, pinned], grantedRules: [] });
    expect(sections.map((section) => section.id)).toEqual(["pinned-dashboards"]);
  });

  it("keeps the first registration of a duplicate id and drops empty ids", () => {
    const sections = homeSections({
      sections: [
        pinned,
        { ...pinned, extensionId: "other" },
        { extensionId: "x", id: "" },
      ],
      grantedRules: [],
    });
    expect(sections).toEqual([
      { id: "pinned-dashboards", order: 100, extensionId: "dashboards.home", accessRule: undefined },
    ]);
  });
});
