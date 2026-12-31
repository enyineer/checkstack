import { describe, expect, it } from "bun:test";
import type { PluginClientFactory } from "@checkstack/frontend-api";
import { storyLinkKey } from "@checkstack/problems-common";
import { queueStoryLinkResolver } from "./story-links";

const link = {
  kindId: "settings",
  resourceType: "queue.settings",
  resourceId: "platform",
};

function clientWith({ readable }: { readable: boolean }): PluginClientFactory {
  return (() => ({
    getLagStatus: {
      call: async () => {
        if (!readable) throw new Error("Forbidden");
        return { severity: "none" };
      },
    },
  })) as unknown as PluginClientFactory;
}

function resolver() {
  const resolve = queueStoryLinkResolver.metadata?.resolve;
  if (!resolve) throw new Error("resolver missing");
  return resolve;
}

describe("queue story link resolver", () => {
  it("resolves the settings link for a caller who can read the queue", async () => {
    const answer = await resolver()({ links: [link], client: clientWith({ readable: true }) });
    const target = answer[storyLinkKey(link)];
    expect(target?.name).toBe("Queue and cache settings");
    expect(target?.href).toContain("queue-and-cache");
  });

  it("hides the link (null) when the caller cannot read the queue", async () => {
    const answer = await resolver()({ links: [link], client: clientWith({ readable: false }) });
    expect(answer[storyLinkKey(link)]).toBeNull();
  });
});
