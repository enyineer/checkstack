import { describe, expect, it } from "bun:test";
import { storyLinkKey, type StoryLink } from "@checkstack/problems-common";
import { resolveHealthStoryLinks } from "./story-links";

const text = { key: "k", default: "Open" };
const base = { namespace: "healthcheck", resourceType: "healthcheck.configuration", label: text };
const checkLink: StoryLink = { ...base, kindId: "check", resourceId: "cfg-1", role: "subject" };
const runLink: StoryLink = {
  ...base,
  kindId: "run",
  resourceType: "healthcheck.run",
  resourceId: "cfg-1/sys-1/run-1",
  role: "related",
};

function client({ readable }: { readable: boolean }) {
  return (() => ({
    getConfiguration: { call: async ({ id }: { id: string }) => (readable ? { id, name: "Centrifugo" } : null) },
    getRunById: { call: async () => (readable ? { id: "run-1" } : null) },
  })) as never;
}

describe("resolveHealthStoryLinks", () => {
  it("points the check at its editor with its current name, and a run at its history page", async () => {
    const answer = await resolveHealthStoryLinks({ links: [checkLink, runLink], client: client({ readable: true }) });
    expect(answer[storyLinkKey(checkLink)]).toEqual({ name: "Centrifugo", href: expect.stringContaining("cfg-1") });
    expect(answer[storyLinkKey(runLink)]?.href).toContain("run-1");
  });

  it("hides links to things the viewer may not read", async () => {
    const answer = await resolveHealthStoryLinks({ links: [checkLink, runLink], client: client({ readable: false }) });
    expect(answer[storyLinkKey(checkLink)]).toBeNull();
    expect(answer[storyLinkKey(runLink)]).toBeNull();
  });

  it("hides a malformed run id and an unknown kind", async () => {
    const bad: StoryLink = { ...runLink, resourceId: "just-one" };
    const unknown: StoryLink = { ...checkLink, kindId: "mystery" };
    const answer = await resolveHealthStoryLinks({ links: [bad, unknown], client: client({ readable: true }) });
    expect(answer[storyLinkKey(bad)]).toBeNull();
    expect(answer[storyLinkKey(unknown)]).toBeNull();
  });
});
