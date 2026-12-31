import { describe, expect, it } from "bun:test";
import { storyLinkKey } from "@checkstack/problems-common";
import { resolveSystemStoryLinks } from "./story-links";

const link = (resourceId: string) => ({
  kindId: "system",
  resourceType: "catalog.system",
  resourceId,
});

describe("resolveSystemStoryLinks", () => {
  it("names a readable system and links its page", () => {
    const out = resolveSystemStoryLinks({
      links: [link("sys-1")],
      systems: [{ id: "sys-1", name: "Payments API" }],
    });
    expect(out[storyLinkKey(link("sys-1"))]).toEqual({
      name: "Payments API",
      href: "/systems/sys-1",
    });
  });

  it("answers null for a system the viewer cannot read (not in the readable list)", () => {
    const out = resolveSystemStoryLinks({
      links: [link("secret")],
      systems: [{ id: "sys-1", name: "Payments API" }],
    });
    expect(out[storyLinkKey(link("secret"))]).toBeNull();
  });

  it("answers null for a kind it does not own", () => {
    const other = { ...link("sys-1"), kindId: "group" };
    const out = resolveSystemStoryLinks({
      links: [other],
      systems: [{ id: "sys-1", name: "Payments API" }],
    });
    expect(out[storyLinkKey(other)]).toBeNull();
  });
});
