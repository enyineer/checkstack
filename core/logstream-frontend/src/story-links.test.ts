import { describe, expect, it } from "bun:test";
import { storyLinkKey } from "@checkstack/problems-common";
import { resolveLogStreamStoryLinks } from "./story-links";

const link = (resourceId: string) => ({
  kindId: "stream",
  resourceType: "logstream.stream",
  resourceId,
});

describe("resolveLogStreamStoryLinks", () => {
  it("names a readable stream and links its page", () => {
    const out = resolveLogStreamStoryLinks({
      links: [link("s-1")],
      streams: [{ id: "s-1", name: "payments" }],
    });
    expect(out[storyLinkKey(link("s-1"))]).toEqual({
      name: "payments",
      href: "/signals/logs/streams/s-1",
    });
  });

  it("hides a stream the viewer cannot read", () => {
    const out = resolveLogStreamStoryLinks({ links: [link("secret")], streams: [] });
    expect(out[storyLinkKey(link("secret"))]).toBeNull();
  });
});
