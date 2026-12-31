import { describe, expect, it } from "bun:test";
import { groupKindsByOwner, ownerOfResourceType } from "./kind-groups";

describe("kind groups", () => {
  it("takes the owning plugin from the qualified type", () => {
    expect(ownerOfResourceType({ resourceType: "catalog.system" })).toBe("catalog");
    expect(ownerOfResourceType({ resourceType: "plain" })).toBe("plain");
  });

  it("groups kinds under their plugin's display name, ordered by name", () => {
    const names: Record<string, string> = { healthcheck: "Health checks", catalog: "Catalog" };
    const groups = groupKindsByOwner({
      kinds: [
        { resourceType: "healthcheck.healthcheck" },
        { resourceType: "catalog.system" },
        { resourceType: "catalog.group" },
      ],
      nameOf: (id) => names[id] ?? id,
    });
    expect(groups.map((g) => [g.name, g.kinds.map((k) => k.resourceType)])).toEqual([
      ["Catalog", ["catalog.system", "catalog.group"]],
      ["Health checks", ["healthcheck.healthcheck"]],
    ]);
  });
});
