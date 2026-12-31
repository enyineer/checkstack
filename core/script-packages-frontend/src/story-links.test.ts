import { describe, expect, it } from "bun:test";
import type { PluginClientFactory } from "@checkstack/frontend-api";
import { storyLinkKey } from "@checkstack/problems-common";
import { scriptPackagesStoryLinkResolver } from "./story-links";

const link = { kindId: "package", resourceType: "script-packages.package", resourceId: "axios" };

const clientWith = ({ readable }: { readable: boolean }) =>
  (() => ({
    listPackages: {
      call: async () => {
        if (!readable) throw new Error("Forbidden");
        return { items: [] };
      },
    },
  })) as unknown as PluginClientFactory;

describe("script-packages story link resolver", () => {
  it("names the package and links the settings for a reader", async () => {
    const answer = await scriptPackagesStoryLinkResolver.metadata!.resolve({
      links: [link],
      client: clientWith({ readable: true }),
    });
    expect(answer[storyLinkKey(link)]).toEqual({
      name: "axios",
      href: expect.stringContaining("/settings/script-packages"),
    });
  });

  it("hides the link when the caller cannot read script packages", async () => {
    const answer = await scriptPackagesStoryLinkResolver.metadata!.resolve({
      links: [link],
      client: clientWith({ readable: false }),
    });
    expect(answer[storyLinkKey(link)]).toBeNull();
  });
});
