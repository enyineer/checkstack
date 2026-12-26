import { describe, expect, it } from "bun:test";
import { storyLinkKey } from "@checkstack/problems-common";
import { resolveSloStoryLinks } from "./story-links";

const link = { kindId: "objective", resourceType: "slo.slo", resourceId: "obj-1" };

describe("resolveSloStoryLinks", () => {
  it("names the objective by its system and goal, and links its page", () => {
    const out = resolveSloStoryLinks({
      links: [link],
      objectives: new Map([["obj-1", { id: "obj-1", target: 99.9, windowDays: 30, systemName: "Payments" }]]),
    });
    expect(out[storyLinkKey(link)]).toEqual({ name: "Payments: 99.9% over 30 days", href: "/slos/obj-1" });
  });

  it("hides an objective the viewer cannot read", () => {
    expect(resolveSloStoryLinks({ links: [link], objectives: new Map() })[storyLinkKey(link)]).toBeNull();
  });
});
