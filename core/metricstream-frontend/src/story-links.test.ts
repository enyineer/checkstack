import { describe, expect, it } from "bun:test";
import { storyLinkKey } from "@checkstack/problems-common";
import { resolveMetricStreamStoryLinks } from "./story-links";

const link = (resourceId: string) => ({
  kindId: "stream",
  resourceType: "metricstream.stream",
  resourceId,
});

describe("resolveMetricStreamStoryLinks", () => {
  it("names a readable stream and links its page", () => {
    const out = resolveMetricStreamStoryLinks({
      links: [link("s-1")],
      streams: [{ id: "s-1", name: "payments" }],
    });
    expect(out[storyLinkKey(link("s-1"))]).toEqual({
      name: "payments",
      href: "/signals/metrics/streams/s-1",
    });
  });

  it("hides a stream the viewer cannot read", () => {
    const out = resolveMetricStreamStoryLinks({ links: [link("secret")], streams: [] });
    expect(out[storyLinkKey(link("secret"))]).toBeNull();
  });
});
