import { describe, expect, it } from "bun:test";
import {
  CreateEnvironmentSchema,
  CreateGroupInputSchema,
  CreateSystemInputSchema,
} from "@checkstack/catalog-common";
import { environmentSpec, groupSpec, systemSpec } from "./catalog-gitops-kinds";

/**
 * The catalog kinds derive their specs from the create contracts, so a field
 * added to a create input either reaches GitOps or is named here as left to
 * the envelope (`metadata.name/title/description`) or the UI.
 */
function leftOut(spec: { fields: readonly { formKey: string }[] }, shape: object): string[] {
  const carried = new Set(spec.fields.map((entry) => entry.formKey));
  return Object.keys(shape)
    .filter((key) => !carried.has(key))
    .toSorted();
}

describe("catalog specs are derived from the create contracts", () => {
  it("System carries the custom fields as `fields`", () => {
    expect(Object.keys(systemSpec.specSchema.shape)).toEqual(["fields"]);
    expect(leftOut(systemSpec, CreateSystemInputSchema.shape)).toEqual(["description", "name", "teamId"]);
    expect(systemSpec.specSchema.safeParse({ fields: { tier: "1", weight: 2 } }).success).toBe(true);
  });

  it("Group carries nothing beyond the envelope", () => {
    expect(Object.keys(groupSpec.specSchema.shape)).toEqual([]);
    expect(leftOut(groupSpec, CreateGroupInputSchema.shape)).toEqual(["metadata", "name", "teamId"]);
  });

  it("Environment carries the custom fields as `fields`", () => {
    expect(Object.keys(environmentSpec.specSchema.shape)).toEqual(["fields"]);
    expect(leftOut(environmentSpec, CreateEnvironmentSchema.shape)).toEqual(["description", "name"]);
  });

  it("maps fields back to the contract's metadata", async () => {
    const value = await systemSpec.toFormValue({
      spec: { fields: { baseUrl: "https://x" } },
      resolveRef: async () => undefined,
    });
    expect(value).toEqual({ metadata: { baseUrl: "https://x" } });
  });
});
