import { describe, expect, it } from "bun:test";
import { extractAiToolPlaceholders } from "@checkstack/common";
import {
  buildLogstreamGuidance,
  LOG_PATTERN_ALERT_INSTRUCTION,
  LOG_PATTERN_ALERT_TOOLS,
} from "./guidance";

describe("buildLogstreamGuidance", () => {
  it("contributes one log-pattern alert section gated on the create / propose tools", () => {
    const sections = buildLogstreamGuidance();
    expect(sections).toHaveLength(1);
    const [section] = sections;
    expect(section?.id).toBe("log-pattern-alerts");
    expect(section?.tools).toEqual(LOG_PATTERN_ALERT_TOOLS);
    expect(section?.body).toBe(LOG_PATTERN_ALERT_INSTRUCTION);
  });

  it("walks the not-yet-occurred chain: maskLine -> testPattern -> createPattern -> propose", () => {
    const references = extractAiToolPlaceholders({
      text: LOG_PATTERN_ALERT_INSTRUCTION,
    });
    const order = [
      "logstream.maskLine",
      "logstream.testPattern",
      "logstream.createPattern",
      "healthcheck.propose",
    ].map((tool) => references.indexOf(tool));
    expect(order.every((index) => index >= 0)).toBe(true);
    expect(order).toEqual(order.toSorted((a, b) => a - b));
  });

  it("names the real strategy and collector ids and the health-condition polarity", () => {
    expect(LOG_PATTERN_ALERT_INSTRUCTION).toContain(
      'strategyId "logstream.logstream"',
    );
    expect(LOG_PATTERN_ALERT_INSTRUCTION).toContain(
      'collector "logstream.pattern-occurrence"',
    );
    expect(LOG_PATTERN_ALERT_INSTRUCTION).toContain(
      "assert occurrenceCount equals 0",
    );
  });
});
