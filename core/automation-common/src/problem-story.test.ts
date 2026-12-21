import { describe, expect, it } from "bun:test";
import { resolveStoredText } from "@checkstack/common";
import {
  automationRunLinkId,
  automationRunStoryLink,
  automationStoryLink,
  parseAutomationRunLinkId,
} from "./problem-story";

describe("automation story links", () => {
  it("round-trips a run link id and rejects malformed ones", () => {
    const resourceId = automationRunLinkId({ automationId: "a-1", runId: "r-2" });
    expect(parseAutomationRunLinkId({ resourceId })).toEqual({ automationId: "a-1", runId: "r-2" });
    expect(parseAutomationRunLinkId({ resourceId: "nope" })).toBeNull();
    expect(parseAutomationRunLinkId({ resourceId: "a:" })).toBeNull();
    expect(parseAutomationRunLinkId({ resourceId: ":r" })).toBeNull();
  });

  it("labels links with names, never ids", () => {
    const link = automationStoryLink({ automationId: "a-1", automationName: "Nightly", role: "subject" });
    expect(resolveStoredText(link.label)).toBe("Automation 'Nightly'");
    expect(resolveStoredText(automationRunStoryLink({ automationId: "a-1", runId: "r", role: "primary" }).label)).toBe(
      "Open run",
    );
  });
});
