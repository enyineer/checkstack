import { describe, expect, it } from "bun:test";
import type { PluginClientFactory } from "@checkstack/frontend-api";
import { resolveStoryLinks, storyLinkKey, type StoryLinkResolver } from "./story-links";
import type { StoryLink } from "./story";

const client = (() => {
  throw new Error("not used");
}) as unknown as PluginClientFactory;

const link = (resourceId: string, namespace = "hc", role: StoryLink["role"] = "related"): StoryLink => ({
  namespace,
  kindId: "check",
  label: { key: "demo.l", default: "Check" },
  resourceType: "hc.check",
  resourceId,
  role,
});

describe("resolveStoryLinks", () => {
  it("makes ONE resolver call per namespace and keeps story order", async () => {
    const calls: string[][] = [];
    const resolve: StoryLinkResolver["resolve"] = async ({ links }) => {
      calls.push(links.map((l) => l.resourceId));
      return Object.fromEntries(
        links.map((l) => [storyLinkKey(l), { name: `Name ${l.resourceId}`, href: `/c/${l.resourceId}` }]),
      );
    };
    const result = await resolveStoryLinks({
      links: [link("a"), link("b"), link("c")],
      resolvers: new Map([["hc", resolve]]),
      client,
    });
    expect(calls).toEqual([["a", "b", "c"]]);
    expect(result.links.map((l) => l.name)).toEqual(["Name a", "Name b", "Name c"]);
    expect(result.incomplete).toBe(false);
  });

  it("hides links the viewer cannot read (null or omitted)", async () => {
    const resolve: StoryLinkResolver["resolve"] = async ({ links }) => ({
      [storyLinkKey(links[0]!)]: { name: "Visible", href: "/v" },
      [storyLinkKey(links[1]!)]: null,
    });
    const result = await resolveStoryLinks({
      links: [link("a"), link("b"), link("c")],
      resolvers: new Map([["hc", resolve]]),
      client,
    });
    expect(result.links.map((l) => l.link.resourceId)).toEqual(["a"]);
    expect(result.incomplete).toBe(false);
  });

  it("hides a namespace whose resolver fails or is missing and reports incomplete", async () => {
    const failing: StoryLinkResolver["resolve"] = async () => {
      throw new Error("boom");
    };
    const result = await resolveStoryLinks({
      links: [link("a"), link("b", "other")],
      resolvers: new Map([["hc", failing]]),
      client,
    });
    expect(result.links).toEqual([]);
    expect(result.incomplete).toBe(true);
  });
});
