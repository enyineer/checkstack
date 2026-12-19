import { describe, expect, it } from "bun:test";
import { createHash } from "node:crypto";
import {
  FIXTURE_ARCHIVE_BASE64,
  FIXTURE_ARCHIVE_SHA256,
  FIXTURE_ARCHIVE_SIZE,
  fixtureEntries,
} from "./fixture-entries";

describe("test-only fixture entries", () => {
  it("are never registered in production or without the fixture port", () => {
    expect(
      fixtureEntries({
        env: { NODE_ENV: "production", CHECKSTACK_SPEECH_FIXTURE_PORT: "4000" },
      }),
    ).toEqual([]);
    expect(fixtureEntries({ env: {} })).toEqual([]);
    expect(
      fixtureEntries({
        env: { NODE_ENV: "test", CHECKSTACK_SPEECH_FIXTURE_PORT: "4000" },
      }),
    ).toHaveLength(3);
  });
  it("pin the constant archive", () => {
    const bytes = Buffer.from(FIXTURE_ARCHIVE_BASE64, "base64");
    expect(bytes.byteLength).toBe(FIXTURE_ARCHIVE_SIZE);
    expect(createHash("sha256").update(bytes).digest("hex")).toBe(
      FIXTURE_ARCHIVE_SHA256,
    );
  });
});
