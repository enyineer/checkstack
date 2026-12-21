import { describe, expect, it } from "bun:test";
import type { PluginClientFactory } from "@checkstack/frontend-api";
import { storyLinkKey } from "@checkstack/problems-common";
import { gitopsStoryLinkResolver } from "./story-links";

const link = { kindId: "provider", resourceType: "gitops.provider", resourceId: "prov-1" };
const gone = { ...link, resourceId: "prov-2" };

const clientWith = ({ readable }: { readable: boolean }) =>
  (() => ({
    listProviders: {
      call: async () => {
        if (!readable) throw Object.assign(new Error("Forbidden"), { code: "FORBIDDEN" });
        return [{ id: "prov-1", type: "gitops-github.github", target: "acme/infra" }];
      },
    },
  })) as unknown as PluginClientFactory;

describe("gitops story link resolver", () => {
  it("names the provider by its repository and links the providers section", async () => {
    const answer = await gitopsStoryLinkResolver.metadata!.resolve({
      links: [link, gone],
      client: clientWith({ readable: true }),
    });
    expect(answer[storyLinkKey(link)]).toEqual({
      name: "acme/infra",
      href: expect.stringContaining("/settings/gitops"),
    });
    expect(answer[storyLinkKey(gone)]).toBeNull();
  });

  it("hides every link when the caller cannot read providers", async () => {
    const answer = await gitopsStoryLinkResolver.metadata!.resolve({
      links: [link],
      client: clientWith({ readable: false }),
    });
    expect(answer[storyLinkKey(link)]).toBeNull();
  });
});
