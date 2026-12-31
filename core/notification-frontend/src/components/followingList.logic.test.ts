import { describe, expect, it } from "bun:test";
import type { MyFollow } from "@checkstack/notification-common";
import { groupFollows, kindHeading } from "./followingList.logic";

describe("kindHeading", () => {
  it("pluralizes and keeps acronyms", () => {
    expect(kindHeading("system")).toBe("Systems");
    expect(kindHeading("health-check")).toBe("Health checks");
    expect(kindHeading("slo-digest")).toBe("SLO digests");
    expect(kindHeading("maintenance")).toBe("Maintenances");
    expect(kindHeading("status")).toBe("Status");
  });
});

const follow = (targetLabel: string, label: string): MyFollow => ({
  targetTypeId: `x.${targetLabel}`,
  resourceKey: label,
  mode: "follow",
  alertTypeIds: null,
  minImportance: "info",
  label,
  targetLabel,
  updatedAt: new Date(0),
});

describe("groupFollows", () => {
  it("puts Everything first and sorts kinds and names", () => {
    const groups = groupFollows([
      follow("system", "b"),
      follow("group", "z"),
      follow("Everything", "all"),
      follow("system", "a"),
    ]);
    expect(groups.map((g) => g.heading)).toEqual(["Everything", "Groups", "Systems"]);
    expect(groups[2]?.follows.map((f) => f.label)).toEqual(["a", "b"]);
  });
});
