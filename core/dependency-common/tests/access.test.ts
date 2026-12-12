import { describe, test, expect } from "bun:test";
import { flattenAccessRules } from "@checkstack/common";
import { dependencyAccess } from "@checkstack/dependency-common";

describe("dependency-common access rules", () => {
  test("registers exactly the read and manage rules (the old map rule is gone)", () => {
    expect(flattenAccessRules(dependencyAccess)).toEqual([
      dependencyAccess.dependency.read,
      dependencyAccess.dependency.manage,
    ]);
  });

  describe("dependency.read", () => {
    test("is not granted to anonymous visitors by default (opt-in via the Anonymous role)", () => {
      expect(dependencyAccess.dependency.read.isPublic).toBeUndefined();
    });
  });
});
