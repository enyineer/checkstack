import { describe, expect, it } from "bun:test";
import type { PluginClientFactory } from "@checkstack/frontend-api";
import { automationRunLinkId } from "@checkstack/automation-common";
import { storyLinkKey } from "@checkstack/problems-common";
import { automationStoryLinkResolver } from "./story-links";

const automation = { kindId: "automation", resourceType: "automation.automation", resourceId: "auto-1" };
const run = {
  kindId: "run",
  resourceType: "automation.run",
  resourceId: automationRunLinkId({ automationId: "auto-1", runId: "run-9" }),
};
const hidden = { ...automation, resourceId: "auto-2" };
const garbage = { kindId: "run", resourceType: "automation.run", resourceId: "nonsense" };

const client = (() => ({
  getAutomation: {
    call: async ({ id }: { id: string }) => {
      if (id === "auto-1") return { id, name: "Page on-call for checkout" };
      throw Object.assign(new Error("Forbidden"), { code: "FORBIDDEN" });
    },
  },
})) as unknown as PluginClientFactory;

describe("automation story link resolver", () => {
  it("resolves the automation and its run with their current names and pages", async () => {
    const answer = await automationStoryLinkResolver.metadata!.resolve({ links: [automation, run], client });
    expect(answer[storyLinkKey(automation)]).toEqual({
      name: "Page on-call for checkout",
      href: "/automations/auto-1",
    });
    expect(answer[storyLinkKey(run)]).toEqual({
      name: "Run of Page on-call for checkout",
      href: "/automations/auto-1/runs/run-9",
    });
  });

  it("hides links to automations the caller cannot read and malformed run links", async () => {
    const answer = await automationStoryLinkResolver.metadata!.resolve({ links: [hidden, garbage], client });
    expect(answer[storyLinkKey(hidden)]).toBeNull();
    expect(answer[storyLinkKey(garbage)]).toBeNull();
  });
});
