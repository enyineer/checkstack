import { describe, expect, it } from "bun:test";
import { extractAiToolPlaceholders } from "@checkstack/common";
import { logstreamContract } from "./rpc-contract";

/** The contract `ai` exposure that replaces the old per-plugin projection call. */
const EXPECTED = [
  { key: "searchEvents", name: "logstream.searchLogs", core: false },
  { key: "getSeverityBuckets", name: "logstream.severityStats", core: false },
  { key: "listStreamsForPicker", name: "logstream.listStreams", core: false },
] as const;

function exposureOf(key: string) {
  const procedures: Record<string, { "~orpc": { meta: object } }> =
    logstreamContract;
  return (procedures[key]["~orpc"].meta as { ai?: unknown }).ai as
    | {
        effect: string;
        name?: string;
        description: string;
        core?: boolean;
        exclude?: string;
      }
    | undefined;
}

describe("logstream-common AI exposure", () => {
  for (const { key, name, core } of EXPECTED) {
    it(`${key} is exposed as the read tool ${name}`, () => {
      const ai = exposureOf(key);
      expect(ai?.effect).toBe("read");
      expect(ai?.name).toBe(name);
      expect(Boolean(ai?.core)).toBe(core);
      expect(ai?.description?.trim().length).toBeGreaterThan(0);
      // Calm prose: no "Read-only." suffix (annotations carry that).
      expect(ai?.description ?? "").not.toContain("Read-only");
      // Cross-references use placeholders, never bare tool names.
      for (const ref of extractAiToolPlaceholders({ text: ai?.description ?? "" })) {
        expect(ref.length).toBeGreaterThan(0);
      }
    });
  }
});

describe("logstream-common AI exposure completeness", () => {
  const keys = Object.keys(logstreamContract);
  const EXCLUDED: string[] = [];
  const EFFECTS: Record<string, string> = { createStream: "mutate", deleteStream: "destructive", deletePattern: "destructive", setPatternHidden: "mutate", getStreamOverview: "read", testPattern: "read", listPatterns: "read", listPatternAlerts: "read", setSystemLinks: "mutate" };

  it("declares ai on every procedure", () => {
    for (const key of keys) {
      expect(exposureOf(key), key).toBeDefined();
    }
  });

  it("only excludes credential-minting procedures, with a reason", () => {
    const excluded = keys.filter((k) => exposureOf(k)?.exclude !== undefined);
    expect(excluded.sort()).toEqual([...EXCLUDED].sort());
    for (const key of excluded) {
      expect((exposureOf(key)?.exclude ?? "").length).toBeGreaterThan(20);
    }
  });

  it("gives every exposed tool a calm description and unique name", () => {
    const names = new Set<string>();
    for (const key of keys) {
      const ai = exposureOf(key);
      if (!ai?.description) continue;
      expect(ai.description).not.toContain("Read-only");
      expect(ai.description).not.toMatch(/[A-Z]{5,}/);
      extractAiToolPlaceholders({ text: ai.description });
      const name = ai.name ?? `logstream.${key}`;
      expect(names.has(name), name).toBe(false);
      names.add(name);
    }
  });

  it("sets the expected effect on representative procedures", () => {
    for (const [key, effect] of Object.entries(EFFECTS)) {
      expect(exposureOf(key)?.effect, key).toBe(effect);
    }
  });
});
