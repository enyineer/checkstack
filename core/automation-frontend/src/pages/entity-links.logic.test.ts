import { describe, expect, it } from "bun:test";
import type {
  AutomationEntityLinkMetadata,
  AutomationOptionsResolverContext,
} from "@checkstack/automation-common";
import { pickEntityLinkResolver, resolveEntityLinks } from "./entity-links.logic";

const ctx = { rpcApi: {} } as unknown as AutomationOptionsResolverContext;

const link = (label: string) => ({ label, href: `/systems/${label}` });

describe("pickEntityLinkResolver", () => {
  it("returns the first contribution for the kind", async () => {
    const first: AutomationEntityLinkMetadata = {
      buildLinkResolvers: () => ({ "catalog.system": async () => ({ a: link("first") }) }),
    };
    const second: AutomationEntityLinkMetadata = {
      buildLinkResolvers: () => ({ "catalog.system": async () => ({ a: link("second") }) }),
    };
    const resolver = pickEntityLinkResolver({
      extensions: [{ metadata: undefined }, { metadata: first }, { metadata: second }],
      kind: "catalog.system",
      ctx,
    });
    expect(await resolver?.(["a"])).toEqual({ a: link("first") });
  });

  it("is undefined when no plugin resolves the kind", () => {
    const groupsOnly: AutomationEntityLinkMetadata = {
      buildLinkResolvers: () => ({ "catalog.group": async () => ({}) }),
    };
    expect(
      pickEntityLinkResolver({
        extensions: [{ metadata: groupsOnly }],
        kind: "catalog.system",
        ctx,
      }),
    ).toBeUndefined();
  });
});

describe("resolveEntityLinks", () => {
  it("keeps only the requested ids", async () => {
    const links = await resolveEntityLinks({
      resolver: async () => ({ a: link("a"), other: link("other") }),
      ids: ["a", "b"],
    });
    expect(links).toEqual({ a: link("a") });
  });

  it("yields nothing without a resolver, without ids, or when it fails", async () => {
    expect(await resolveEntityLinks({ resolver: undefined, ids: ["a"] })).toEqual({});
    let called = false;
    expect(
      await resolveEntityLinks({
        resolver: async () => {
          called = true;
          return {};
        },
        ids: [],
      }),
    ).toEqual({});
    expect(called).toBe(false);
    expect(
      await resolveEntityLinks({
        resolver: async () => {
          throw new Error("down");
        },
        ids: ["a"],
      }),
    ).toEqual({});
  });
});
