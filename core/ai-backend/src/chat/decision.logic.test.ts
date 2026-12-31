import { describe, expect, test } from "bun:test";
import { buildDecisionNote } from "./decision.logic";

describe("buildDecisionNote", () => {
  test("apply note states it is live, uses the summary, and forbids re-proposing", () => {
    const note = buildDecisionNote({
      decision: "apply",
      toolName: "healthcheck.propose",
      summary: 'Create health check "google-com-http" running every 60s',
    });
    expect(note).toContain("it has been carried out");
    expect(note).toContain('Create health check "google-com-http"');
    expect(note).toContain("Do not propose the same call again");
  });

  test("an applied test hands its result to the model, marked as outside data", () => {
    const note = buildDecisionNote({
      decision: "apply",
      toolName: "healthcheck.testNow",
      summary: "Run a health check now",
      result: { verdict: "unhealthy", statusCode: 503 },
    });
    expect(note).toContain('"statusCode":503');
    expect(note).toMatch(/<untrusted_data source="healthcheck.testNow">/);
  });

  test("a declined call has no result", () => {
    const note = buildDecisionNote({
      decision: "decline",
      toolName: "healthcheck.testNow",
      result: { statusCode: 503 },
    });
    expect(note).not.toContain("503");
  });

  test("decline note states nothing changed and asks what to adjust", () => {
    const note = buildDecisionNote({
      decision: "decline",
      toolName: "healthcheck.propose",
      summary: "Create health check X",
    });
    expect(note).toContain("declined your previous proposal");
    expect(note).toContain("Nothing was changed");
    expect(note).toContain("adjust");
    expect(note).toContain("Do not re-propose");
  });

  test("falls back to the tool name when no summary is stored", () => {
    const note = buildDecisionNote({
      decision: "apply",
      toolName: "automation.propose",
    });
    expect(note).toContain('the proposed "automation.propose" action');
  });

  test("ignores a blank summary and falls back to the tool name", () => {
    const note = buildDecisionNote({
      decision: "decline",
      toolName: "automation.propose",
      summary: "   ",
    });
    expect(note).toContain('the proposed "automation.propose" action');
  });
});
