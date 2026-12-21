import { describe, expect, it } from "bun:test";
import { storyLinkKey } from "@checkstack/problems-common";
import type { PluginClientFactory } from "@checkstack/frontend-api";
import { resolveAnomalyLinks, resolveAnomalyStoryLinks } from "./story-links";

const link = { kindId: "system-anomalies", resourceType: "anomaly.feed", resourceId: "sys-1" };

describe("resolveAnomalyStoryLinks", () => {
  it("links the anomalies page filtered to the system when the viewer can read the feed", () => {
    expect(resolveAnomalyStoryLinks({ links: [link], canReadFeed: true })[storyLinkKey(link)]).toEqual({
      name: "Anomalies",
      href: "/anomalies?system=sys-1",
    });
  });

  it("hides the link when the viewer cannot read the feed", () => {
    expect(resolveAnomalyStoryLinks({ links: [link], canReadFeed: false })[storyLinkKey(link)]).toBeNull();
  });

  it("hides a link kind it does not own", () => {
    const other = { ...link, kindId: "other" };
    expect(resolveAnomalyStoryLinks({ links: [other], canReadFeed: true })[storyLinkKey(other)]).toBeNull();
  });
});

describe("resolveAnomalyLinks error handling", () => {
  const clientThrowing = (error: unknown) =>
    (() => ({ getAnomalyCounts: { call: async () => Promise.reject(error) } })) as unknown as PluginClientFactory;
  const run = (client: PluginClientFactory) => resolveAnomalyLinks({ links: [link], client });

  it("hides the link when the server refuses the viewer", async () => {
    const out = await run(clientThrowing(Object.assign(new Error("no"), { code: "FORBIDDEN", status: 403 })));
    expect(out[storyLinkKey(link)]).toBeNull();
  });

  it("rethrows any other failure so the page reports unresolved links instead of none", async () => {
    await expect(run(clientThrowing(new Error("backend down")))).rejects.toThrow("backend down");
  });
});
