import { describe, expect, it } from "bun:test";
import { extractAiToolPlaceholders } from "@checkstack/common";
import { announcementContract } from "./rpc-contract";

interface Meta {
  userType: string;
  ai?: {
    effect?: string;
    name?: string;
    description?: string;
    core?: boolean;
    handTool?: { name: string };
    exclude?: string;
  };
}

const procedures = Object.entries(
  announcementContract as Record<string, { "~orpc": { meta: Meta } }>,
).map(([key, proc]) => ({ key, meta: proc["~orpc"].meta }));

const exposable = procedures.filter(
  ({ meta }) => meta.userType !== "service" && meta.userType !== "anonymous",
);

/** Hand-authored tools (registered by the backend plugin) that cover a procedure. */
const COVERED_BY: Record<string, string> = {};

/** Procedures deliberately not exposed, each with a reason. */
const EXCLUDED: string[] = [];

/** Representative effect expectations. */
const EFFECTS: Record<string, string> = {
  "getActiveAnnouncements": "read",
  "listAllAnnouncements": "read",
  "createAnnouncement": "mutate",
  "updateAnnouncement": "mutate",
  "deleteAnnouncement": "destructive",
  "reorderAnnouncements": "mutate",
  "dismissAnnouncement": "mutate"
};

describe("announcement-common AI exposure", () => {
  it("declares ai on every non-service, non-anonymous procedure", () => {
    const missing = exposable.filter(({ meta }) => !meta.ai).map((p) => p.key);
    expect(missing).toEqual([]);
  });

  it("gives every exposed procedure a calm, non-empty description", () => {
    for (const { key, meta } of exposable) {
      const ai = meta.ai;
      if (!ai || ai.handTool !== undefined || ai.exclude !== undefined) continue;
      expect(ai.description?.trim().length ?? 0).toBeGreaterThan(0);
      expect(ai.description).not.toContain("Read-only");
      for (const ref of extractAiToolPlaceholders({ text: ai.description ?? "" })) {
        expect(ref.length, key).toBeGreaterThan(0);
      }
    }
  });

  it("lists every handTool target", () => {
    const actual = Object.fromEntries(
      exposable
        .filter(({ meta }) => meta.ai?.handTool !== undefined)
        .map(({ key, meta }) => [key, meta.ai?.handTool?.name]),
    );
    expect(actual).toEqual(COVERED_BY);
  });

  it("excludes only the listed procedures, each with a reason", () => {
    const excluded = exposable
      .filter(({ meta }) => meta.ai?.exclude !== undefined)
      .map(({ key, meta }) => {
        expect(meta.ai?.exclude?.trim().length ?? 0).toBeGreaterThan(10);
        return key;
      });
    expect(excluded.toSorted()).toEqual(EXCLUDED.toSorted());
  });

  it("keeps core tools to at most two", () => {
    expect(
      exposable.filter(({ meta }) => meta.ai?.core).length,
    ).toBeLessThanOrEqual(2);
  });

  for (const [key, effect] of Object.entries(EFFECTS)) {
    it(`${key} has effect ${effect}`, () => {
      expect(procedures.find((p) => p.key === key)?.meta.ai?.effect).toBe(
        effect,
      );
    });
  }
});
