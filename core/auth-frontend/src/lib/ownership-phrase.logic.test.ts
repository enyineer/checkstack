import { describe, expect, test } from "bun:test";
import { ownershipPhrase } from "./ownership-phrase.logic";

describe("ownershipPhrase", () => {
  test("says Owned by only for a team that holds the Owner role", () => {
    expect(
      ownershipPhrase({
        ownership: {
          kind: "managed",
          teams: [
            { teamName: "Payments", relation: "owner" },
            { teamName: "Test", relation: "editor" },
          ],
        },
      }),
    ).toEqual({ kind: "owned", text: "Owned by Payments", teamsText: "Payments" });
  });

  test("an Editor team alone is looked after, never owned (the system header bug)", () => {
    const phrase = ownershipPhrase({
      ownership: { kind: "managed", teams: [{ teamName: "Test", relation: "editor" }] },
    });
    expect(phrase?.kind).toBe("looked-after");
    expect(phrase?.text).toBe("Looked after by Test (Editor)");
    expect(phrase?.text).not.toContain("Owned");
  });

  test("lists several teams highest role first and skips read-level ones", () => {
    const phrase = ownershipPhrase({
      ownership: {
        kind: "managed",
        teams: [
          { teamName: "Zed", relation: "editor" },
          { teamName: "Alpha", relation: "editor" },
          { teamName: "Watchers", relation: "viewer" },
        ],
      },
    });
    expect(phrase?.teamsText).toBe("Alpha (Editor), Zed (Editor)");
  });

  test("private resources read Private to, and unscoped ones say nothing", () => {
    expect(
      ownershipPhrase({
        ownership: { kind: "private", teams: [{ teamName: "Secret", relation: "viewer" }] },
      })?.text,
    ).toBe("Private to Secret");
    expect(ownershipPhrase({ ownership: { kind: "open", teams: [] } })).toBeUndefined();
    expect(
      ownershipPhrase({
        ownership: { kind: "readonly-grants", teams: [{ teamName: "A", relation: "viewer" }] },
      }),
    ).toBeUndefined();
    expect(ownershipPhrase({ ownership: undefined })).toBeUndefined();
  });
});
