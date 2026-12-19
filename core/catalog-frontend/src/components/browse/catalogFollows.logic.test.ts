import { describe, expect, it } from "bun:test";
import {
  catalogGroupTarget,
  catalogSystemTarget,
} from "@checkstack/catalog-common";
import { catalogFollowRefs } from "./catalogFollows.logic";

describe("catalogFollowRefs", () => {
  it("refs every visible system and group by its catalog notification target", () => {
    expect(
      catalogFollowRefs({ systemIds: ["s1", "s2"], groupIds: ["g1"] }),
    ).toEqual([
      { targetTypeId: catalogSystemTarget.targetTypeId, resourceKey: "s1" },
      { targetTypeId: catalogSystemTarget.targetTypeId, resourceKey: "s2" },
      { targetTypeId: catalogGroupTarget.targetTypeId, resourceKey: "g1" },
    ]);
  });

  it("keys systems and groups apart even with the same id", () => {
    const refs = catalogFollowRefs({ systemIds: ["x"], groupIds: ["x"] });
    expect(new Set(refs.map((r) => r.targetTypeId)).size).toBe(2);
  });

  it("is empty for an empty view", () => {
    expect(catalogFollowRefs({ systemIds: [], groupIds: [] })).toEqual([]);
  });
});
