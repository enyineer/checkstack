import { describe, expect, it } from "bun:test";
import { readdirSync, readFileSync } from "node:fs";
import { join } from "node:path";

/**
 * Source-level guards for pages (`urgency: "page"`): a page must never be
 * held for quiet hours or a digest, and no delivery path may forget the
 * urgency. A pure decision test cannot catch a NEW call site that decides
 * delivery without it, so these read the source.
 */
const dir = import.meta.dir;
const sources = readdirSync(dir)
  .filter(
    (f) =>
      f.endsWith(".ts") &&
      !f.endsWith(".test.ts") &&
      !f.endsWith(".it.test.ts") &&
      f !== "test-doubles.ts",
  )
  .map((f) => ({ file: f, text: readFileSync(join(dir, f), "utf8") }));

/** The text of every `decideDelivery({ ... })` call (balanced braces). */
function callsOf({ text }: { text: string }): string[] {
  const out: string[] = [];
  let from = 0;
  for (;;) {
    const at = text.indexOf("decideDelivery(", from);
    if (at === -1) return out;
    from = at + 1;
    if (text.slice(Math.max(0, at - 9), at).includes("function ")) continue;
    let depth = 0;
    let end = at + "decideDelivery".length;
    for (; end < text.length; end += 1) {
      if (text[end] === "(") depth += 1;
      if (text[end] === ")") {
        depth -= 1;
        if (depth === 0) break;
      }
    }
    out.push(text.slice(at, end + 1));
  }
}

describe("page urgency guards", () => {
  it("every decideDelivery call site passes `urgency` explicitly", () => {
    const calls = sources.flatMap(({ file, text }) =>
      callsOf({ text })
        .filter((call) => !/\burgency\b/.test(call))
        .map((call) => `${file}: ${call.slice(0, 80)}`),
    );
    expect(calls).toEqual([]);
    expect(
      sources.flatMap(({ text }) => callsOf({ text })).length,
    ).toBeGreaterThanOrEqual(2);
  });

  it("the notifyUsers engine never writes to the digest store", () => {
    const text = sources.find((s) => s.file === "notify-users.ts")?.text ?? "";
    expect(text.length).toBeGreaterThan(0);
    expect(text).not.toMatch(
      /digests?\b\s*\.\s*insert|DigestStore|digestStore/,
    );
  });

  it("the page bypass lives in decideDelivery: urgency page returns send before any hold", () => {
    const text =
      sources.find((s) => s.file === "delivery-schedule.ts")?.text ?? "";
    expect(text).toMatch(/urgency === "page"\) return \{ kind: "send" \}/);
  });
});
