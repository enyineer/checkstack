import { describe, expect, it } from "bun:test";
import { storyLinkKey } from "@checkstack/problems-common";
import { resolveAnomalyStoryLinks } from "./story-links";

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
