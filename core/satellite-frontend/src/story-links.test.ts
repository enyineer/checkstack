import { describe, expect, it } from "bun:test";
import type { PluginClientFactory } from "@checkstack/frontend-api";
import { storyLinkKey } from "@checkstack/problems-common";
import { satelliteStoryLinkResolver } from "./story-links";

const readable = { kindId: "satellite", resourceType: "satellite.satellite", resourceId: "sat-1" };
const unreadable = { ...readable, resourceId: "sat-2" };
const missing = { ...readable, resourceId: "sat-3" };

const client = (() => ({
  getSatellite: {
    call: async ({ id }: { id: string }) => {
      if (id === "sat-1") return { id, name: "office-berlin" };
      if (id === "sat-2") throw Object.assign(new Error("Forbidden"), { code: "FORBIDDEN" });
      return null;
    },
  },
})) as unknown as PluginClientFactory;

describe("satellite story link resolver", () => {
  it("resolves the current name, hides unreadable and deleted satellites", async () => {
    const resolve = satelliteStoryLinkResolver.metadata!.resolve;
    const answer = await resolve({ links: [readable, unreadable, missing], client });
    expect(answer[storyLinkKey(readable)]).toEqual({
      name: "office-berlin",
      href: expect.stringContaining("/settings/satellites"),
    });
    expect(answer[storyLinkKey(unreadable)]).toBeNull();
    expect(answer[storyLinkKey(missing)]).toBeNull();
  });
});
