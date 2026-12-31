import { describe, expect, it } from "bun:test";
import { decodeArtifactCursor, encodeArtifactCursor } from "./artifact-cursor";

describe("artifact page cursor", () => {
  it("round-trips the last row's created_at and id", () => {
    const cursor = { createdAt: "2026-01-02 03:04:05.123456", id: "art-1" };
    expect(decodeArtifactCursor(encodeArtifactCursor(cursor))).toEqual(cursor);
  });

  it("rejects malformed or tampered tokens", () => {
    expect(decodeArtifactCursor("not a cursor")).toBeUndefined();
    expect(
      decodeArtifactCursor(Buffer.from("2026-01-02'; DROP|x", "utf8").toString("base64url")),
    ).toBeUndefined();
    expect(
      decodeArtifactCursor(
        Buffer.from("2026-01-02 03:04:05|id with space", "utf8").toString("base64url"),
      ),
    ).toBeUndefined();
  });
});
