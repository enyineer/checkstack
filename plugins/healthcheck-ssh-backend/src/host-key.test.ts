import { describe, expect, it } from "bun:test";
import { createHash } from "node:crypto";
import {
  formatHostKeyFingerprint,
  hostKeyMatches,
  parseHostKeyFingerprint,
} from "./host-key";

const key = Buffer.from("fake-ssh-host-key-blob");
const sha256 = createHash("sha256")
  .update(key)
  .digest("base64")
  .replace(/=+$/, "");
const md5Hex = createHash("md5").update(key).digest("hex");
const md5Colons = md5Hex.match(/../g)!.join(":");

describe("parseHostKeyFingerprint", () => {
  it("returns undefined when unset or blank (no pinning)", () => {
    expect(parseHostKeyFingerprint({ fingerprint: undefined })).toBeUndefined();
    expect(parseHostKeyFingerprint({ fingerprint: "   " })).toBeUndefined();
  });

  it("parses the ssh-keygen SHA256 form (with or without padding)", () => {
    expect(
      parseHostKeyFingerprint({ fingerprint: `SHA256:${sha256}` }),
    ).toEqual({ algorithm: "sha256", value: sha256 });
    expect(
      parseHostKeyFingerprint({ fingerprint: ` SHA256:${sha256}= ` }),
    ).toEqual({ algorithm: "sha256", value: sha256 });
  });

  it("parses MD5 hex with or without prefix/colons, case-insensitive", () => {
    for (const fingerprint of [
      `MD5:${md5Colons}`,
      md5Colons.toUpperCase(),
      md5Hex,
    ]) {
      expect(parseHostKeyFingerprint({ fingerprint })).toEqual({
        algorithm: "md5",
        value: md5Hex,
      });
    }
  });

  it("throws a clear error for a malformed fingerprint", () => {
    expect(() =>
      parseHostKeyFingerprint({ fingerprint: "SHA256:tooShort" }),
    ).toThrow(/Invalid SSH host key fingerprint/);
    expect(() => parseHostKeyFingerprint({ fingerprint: "nonsense" })).toThrow(
      /Invalid SSH host key fingerprint/,
    );
  });
});

describe("hostKeyMatches", () => {
  it("matches the right key and rejects a different one (SHA256)", () => {
    const fingerprint = parseHostKeyFingerprint({
      fingerprint: `SHA256:${sha256}`,
    })!;
    expect(hostKeyMatches({ key, fingerprint })).toBe(true);
    expect(hostKeyMatches({ key: Buffer.from("other"), fingerprint })).toBe(
      false,
    );
  });

  it("matches the right key and rejects a different one (MD5)", () => {
    const fingerprint = parseHostKeyFingerprint({ fingerprint: md5Colons })!;
    expect(hostKeyMatches({ key, fingerprint })).toBe(true);
    expect(hostKeyMatches({ key: Buffer.from("other"), fingerprint })).toBe(
      false,
    );
  });
});

describe("formatHostKeyFingerprint", () => {
  it("renders the key in the pin's notation", () => {
    expect(formatHostKeyFingerprint({ key, algorithm: "sha256" })).toBe(
      `SHA256:${sha256}`,
    );
    expect(formatHostKeyFingerprint({ key, algorithm: "md5" })).toBe(
      `MD5:${md5Colons}`,
    );
  });
});
