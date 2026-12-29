import { describe, expect, it } from "bun:test";
import { readProviderTypeId, storedProviderTypeId } from "./provider-type-id";

describe("provider type ids", () => {
  it.each([
    ["github", "gitops-github.github"],
    ["gitlab", "gitops-gitlab.gitlab"],
    ["backstage.import", "backstage.import"],
  ])("stores %s for %s", (stored, id) => {
    expect(storedProviderTypeId(id)).toBe(stored);
    expect(storedProviderTypeId(stored)).toBe(stored);
    expect(readProviderTypeId(stored)).toBe(id);
    expect(readProviderTypeId(id)).toBe(id);
  });
});
