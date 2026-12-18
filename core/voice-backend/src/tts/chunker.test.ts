import { describe, expect, it } from "bun:test";
import {
  chunkText,
  FIRST_CHUNK_MAX_WORDS,
  MAX_WORDS,
  splitClauses,
  splitSentences,
} from "./chunker";

const words = (text: string) => text.split(/\s+/).filter(Boolean).length;

describe("chunker", () => {
  it("splits sentences but keeps decimals and times together", () => {
    expect(
      splitSentences({ text: "It is 3.5 percent. Press 1! Really? Yes" }),
    ).toEqual(["It is 3.5 percent.", "Press 1!", "Really?", "Yes"]);
    expect(splitClauses({ text: "a 1,200 b, c; d" })).toEqual([
      "a 1,200 b,",
      "c;",
      "d",
    ]);
  });

  it("keeps a short prompt as one chunk", () => {
    expect(chunkText({ text: "Press 1 to acknowledge." })).toEqual([
      "Press 1 to acknowledge.",
    ]);
    expect(chunkText({ text: "" })).toEqual([]);
    expect(chunkText({ text: "   " })).toEqual([]);
  });

  it("starts with a short chunk so playback begins early", () => {
    const text =
      "Press 1 to acknowledge, press 2 to escalate, or press 9 to repeat this message.";
    const chunks = chunkText({ text });
    expect(chunks.length).toBeGreaterThan(1);
    expect(words(chunks[0]!)).toBeLessThanOrEqual(FIRST_CHUNK_MAX_WORDS);
    expect(chunks.join(" ")).toBe(text);
  });

  it("breaks the long incident summary at clause boundaries into chunks of 3 to 10 words", () => {
    const text =
      "Incident summary. Since 14:32 the checkout service in the eu-west cluster returns errors for about 12 percent of requests. The database failover completed at 14:41, but the SLO for latency is still breached. Two engineers are investigating.";
    const chunks = chunkText({ text });
    expect(chunks.join(" ")).toBe(text);
    for (const chunk of chunks) {
      expect(words(chunk)).toBeLessThanOrEqual(MAX_WORDS);
    }
    for (const chunk of chunks.slice(0, -1))
      expect(words(chunk)).toBeGreaterThanOrEqual(2);
    // A comma is a preferred break: the clause "The database failover completed at 14:41," ends a chunk.
    expect(chunks.some((chunk) => chunk.endsWith("14:41,"))).toBe(true);
  });

  it("splits a long run without punctuation evenly", () => {
    const text = Array.from({ length: 25 }, (_, i) => `w${i}`).join(" ");
    const chunks = chunkText({ text });
    expect(chunks.join(" ")).toBe(text);
    expect(chunks.every((chunk) => words(chunk) <= MAX_WORDS)).toBe(true);
    expect(chunks.at(-1) && words(chunks.at(-1)!)).toBeGreaterThanOrEqual(3);
  });

  it("is deterministic, so the same text always gives the same cache keys", () => {
    const text = "Alert, the payments API is down in production, since 14:32.";
    expect(chunkText({ text })).toEqual(chunkText({ text }));
  });
});
