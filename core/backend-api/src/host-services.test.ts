import { describe, expect, it } from "bun:test";
import { coreServices } from "./core-services";
import { hostServices } from "./host-services";
import {
  createExtensionPoint,
  createSingleOwnerExtensionPoint,
} from "./extension-point";
import {
  namesToResources,
  resourceNamesOf,
  type ResourceResolver,
} from "./resource-resolver";

describe("hostServices", () => {
  it("marks every privileged service with the host scope", () => {
    for (const [name, ref] of Object.entries(hostServices)) {
      expect({ name, scope: ref.scope }).toEqual({ name, scope: "host" });
    }
  });

  it("keeps plugin-facing services unscoped and the two sets disjoint", () => {
    const hostIds = new Set(Object.values(hostServices).map((ref) => ref.id));
    for (const [name, ref] of Object.entries(coreServices)) {
      expect({ name, scope: ref.scope }).toEqual({ name, scope: undefined });
      expect({ name, inHost: hostIds.has(ref.id) }).toEqual({
        name,
        inHost: false,
      });
    }
  });

  it("keeps the persisted ids of the services that moved", () => {
    expect(hostServices.rpcClientAs.id).toBe("core.rpcClientAs");
    expect(hostServices.contractRegistry.id).toBe("core.contractRegistry");
    expect(hostServices.resourceResolverRegistry.id).toBe(
      "core.resourceResolverRegistry",
    );
  });
});

describe("extension point options", () => {
  it("builds the reference from one options object", () => {
    const ref = createExtensionPoint<{ add(): void }>({
      plugin: { pluginId: "owner" },
      id: "point",
      description: "Add things.",
      since: "1.0.0",
    });
    expect(ref).toMatchObject({
      id: "owner.point",
      description: "Add things.",
      since: "1.0.0",
    });
  });

  it("marks a single-owner point", () => {
    const ref = createSingleOwnerExtensionPoint<{ set(): void }>({
      plugin: { pluginId: "owner" },
      id: "slot",
    });
    expect(ref.singleContributor).toBe(true);
  });
});

describe("resolved resources", () => {
  const resolver: ResourceResolver = {
    resolve: async ({ ids }) =>
      new Map(
        ids
          .filter((id) => id !== "gone")
          .map((id) => [
            id,
            { id, name: `name-${id}`, archived: id === "old" },
          ]),
      ),
    search: async () => ({ items: [] }),
  };

  it("reads display names through resourceNamesOf, leaving unknown ids out", async () => {
    const names = await resourceNamesOf({
      resolver,
      ids: ["a", "gone", "old"],
    });
    expect([...names]).toEqual([
      ["a", "name-a"],
      ["old", "name-old"],
    ]);
  });

  it("lifts a name map into resolved resources", () => {
    const resolved = namesToResources({ names: new Map([["a", "Alpha"]]) });
    expect(resolved.get("a")).toEqual({ id: "a", name: "Alpha" });
  });
});
