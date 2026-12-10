import { describe, expect, test } from "bun:test";
import { qualifyAccessRuleId, validateCapabilityRegistry, flattenAccessRules } from "@checkstack/common";
import { statusPageAccess } from "./access";
import { statusPageCapabilities } from "./capabilities";
import { statusPageContract } from "./rpc-contract";

const all = Object.values(statusPageCapabilities);

describe("status page capabilities", () => {
  test("the registry validates with no issues", () => {
    expect(validateCapabilityRegistry({ capabilities: all })).toEqual([]);
  });

  test("every access rule is claimed by exactly one capability", () => {
    const claimed = all.flatMap((c) => c.ruleIds);
    const declared = flattenAccessRules(statusPageAccess).map((rule) =>
      qualifyAccessRuleId({ pluginId: "statuspage" }, rule),
    );
    expect([...claimed].toSorted()).toEqual([...declared].toSorted());
  });

  test("only the published read is public-safe (editing and publishing never are)", () => {
    expect(all.filter((c) => c.publicSafe).map((c) => c.id)).toEqual([
      "statuspage.viewPublished",
    ]);
  });

  test("publishing is an admin capability that needs page editing", () => {
    expect(statusPageCapabilities.publish.level).toBe("admin");
    expect(statusPageCapabilities.publish.requires).toEqual([
      "statuspage.manage",
    ]);
  });

  test("a platform plugin requires no domain capability", () => {
    for (const capability of all) {
      for (const required of capability.requires) {
        expect(required.startsWith("statuspage.")).toBe(true);
      }
    }
  });

  test("publish, custom domain and subscriber procedures need the publication rule, global-only", () => {
    const publication = "publication";
    for (const name of [
      "publishStatusPage",
      "setCustomDomain",
      "verifyCustomDomain",
      "removeCustomDomain",
      "listStatusPageSubscribers",
      "deleteStatusPageSubscriber",
    ] as const) {
      const meta = statusPageContract[name]["~orpc"].meta as {
        access?: Array<{ resource: string }>;
        instanceAccess?: { global?: boolean };
      };
      expect(meta.access?.[0]?.resource).toBe(publication);
      expect(meta.instanceAccess?.global).toBe(true);
    }
  });

  test("unpublishing stays with page editors", () => {
    const meta = statusPageContract.unpublishStatusPage["~orpc"].meta as {
      access?: Array<{ resource: string; level: string }>;
    };
    expect(meta.access?.[0]?.resource).toBe("page");
    expect(meta.access?.[0]?.level).toBe("manage");
  });
});
