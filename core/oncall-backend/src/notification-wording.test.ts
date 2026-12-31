import { describe, expect, it } from "bun:test";
import { readdirSync, readFileSync } from "node:fs";
import { join } from "node:path";
import { pageBody } from "./paging-service";

/**
 * A notification body is written once, at send time, and then lives in the
 * inbox for good. A body that asserts the CURRENT state ("nobody has
 * acknowledged this yet") turns into a lie the moment the state changes, so
 * bodies must only carry timeless facts and guidance.
 */
const STATE_CLAIMS = [
  /nobody has/i,
  /not yet acknowledged/i,
  /hasn'?t been acknowledged/i,
  /has not been acknowledged/i,
  /still (open|unacknowledged)/i,
];

describe("on-call notification bodies", () => {
  it("pageBody carries no claim about the page's current state", () => {
    const body = pageBody({
      page: { id: "p1", systemId: "s1", title: "DB down" } as never,
      systemName: "Payments",
    });
    for (const claim of STATE_CLAIMS) expect(body).not.toMatch(claim);
    expect(body).toContain("Payments");
    expect(body).toContain("Acknowledge the alert to stop the escalation.");
  });

  it("no oncall source builds a notification body that asserts a state", () => {
    const dir = __dirname;
    const offenders: string[] = [];
    for (const file of readdirSync(dir)) {
      if (!file.endsWith(".ts") || file.includes(".test.")) continue;
      const source = readFileSync(join(dir, file), "utf8");
      // Only string literals that sit in a `body:` / pageBody context.
      for (const match of source.matchAll(/body:\s*(`[^`]*`|"[^"]*")/g)) {
        if (/nobody has|not yet acknowledged/i.test(match[1] ?? "")) {
          offenders.push(`${file}: ${match[1]}`);
        }
      }
      if (/Nobody has acknowledged this yet/.test(source)) {
        offenders.push(`${file}: stale acknowledgement claim`);
      }
    }
    expect(offenders).toEqual([]);
  });
});
