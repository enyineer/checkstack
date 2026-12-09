import { describe, test, expect } from "bun:test";
import { isAccessRuleSatisfied } from "@checkstack/common";
import {
  dependencyAccess,
  dependencyAccessRules,
} from "@checkstack/dependency-common";

const QUALIFIED_MAP = "dependency.map.read";
const QUALIFIED_READ = "dependency.dependency.read";

describe("dependency-common access rules", () => {
  describe("dependency.map (deprecated legacy rule)", () => {
    test("is its own resource/level with the dependency pluginId", () => {
      expect(dependencyAccess.map.id).toBe("map.read");
      expect(dependencyAccess.map.resource).toBe("map");
      expect(dependencyAccess.map.level).toBe("read");
      expect(dependencyAccess.map.pluginId).toBe("dependency");
    });

    test("is NOT public", () => {
      expect(dependencyAccess.map.isPublic).toBeUndefined();
    });

    test("is still registered so existing role rows stay valid", () => {
      expect(dependencyAccessRules).toContain(dependencyAccess.map);
    });

    test("the qualified map grant satisfies the map rule", () => {
      expect(isAccessRuleSatisfied([QUALIFIED_MAP], dependencyAccess.map)).toBe(
        true,
      );
    });
  });

  describe("dependency.read", () => {
    test("is not granted to anonymous visitors by default (opt-in via the Anonymous role)", () => {
      expect(dependencyAccess.dependency.read.isPublic).toBeUndefined();
    });

    test("is not satisfied by the map grant (the two are independent)", () => {
      expect(
        isAccessRuleSatisfied([QUALIFIED_MAP], dependencyAccess.dependency.read),
      ).toBe(false);
    });
  });
});
