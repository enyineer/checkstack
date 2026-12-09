import { describe, it, expect } from "bun:test";
import {
  catalogGroupTarget,
  catalogSystemTarget,
} from "@checkstack/catalog-common";
import { browseSubscriptionResources } from "./BrowseSubscriptionStatusFiller";

describe("browseSubscriptionResources", () => {
  it("keys every visible system and group by its catalog notification target", () => {
    const resources = browseSubscriptionResources({
      systemIds: ["s1", "s2"],
      groupIds: ["g1"],
    });
    expect(resources).toEqual([
      {
        targetTypeId: catalogSystemTarget.targetTypeId,
        resourceKey: catalogSystemTarget.keyOf({ systemId: "s1", systemName: "" }),
      },
      {
        targetTypeId: catalogSystemTarget.targetTypeId,
        resourceKey: catalogSystemTarget.keyOf({ systemId: "s2", systemName: "" }),
      },
      {
        targetTypeId: catalogGroupTarget.targetTypeId,
        resourceKey: catalogGroupTarget.keyOf({ groupId: "g1", groupName: "" }),
      },
    ]);
  });

  it("is empty for an empty view", () => {
    expect(browseSubscriptionResources({ systemIds: [], groupIds: [] })).toEqual([]);
  });
});
