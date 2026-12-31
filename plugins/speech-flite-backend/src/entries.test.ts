import { describe, expect, it } from "bun:test";
import { SpeechLibraryEntrySchema } from "@checkstack/voice-backend-api";
import { fliteEntry, FLITE_ENTRY_ID } from "./entries";

const PERMISSIVE = new Set([
  "BSD-4-Clause",
  "BSD-3-Clause",
  "MIT",
  "Apache-2.0",
]);

describe("the Flite entry", () => {
  it("keeps its persisted id", () => {
    expect(FLITE_ENTRY_ID).toBe("flite");
    expect(fliteEntry.meta.id).toBe("flite");
  });

  it("is valid for the platform's entry contract", () => {
    expect(SpeechLibraryEntrySchema.safeParse(fliteEntry).success).toBe(true);
  });

  it("is install-on-request with a notice because alsa-lib is LGPL; everything else is permissive", () => {
    expect(fliteEntry.meta.installOnRequest).toBe(true);
    expect(fliteEntry.meta.licenseNotice).toMatch(/alsa-lib/);
    for (const artifact of fliteEntry.artifacts) {
      const permissive = PERMISSIVE.has(artifact.license.spdx);
      expect({
        id: artifact.id,
        ok: permissive || artifact.id === "alsa-lib",
      }).toEqual({ id: artifact.id, ok: true });
    }
    expect(fliteEntry.artifacts.map((artifact) => artifact.id)).toEqual([
      "alsa-lib",
      "flite",
    ]);
    expect(
      fliteEntry.artifacts.find((artifact) => artifact.id === "alsa-lib")
        ?.license.spdx,
    ).toBe("LGPL-2.1-or-later");
  });

  it("pins every artifact per platform by SHA-256 over https", () => {
    for (const artifact of fliteEntry.artifacts) {
      expect(Object.keys(artifact.sources).sort()).toEqual([
        "linux-arm64",
        "linux-x64",
      ]);
      for (const source of Object.values(artifact.sources)) {
        expect(source.sha256).toMatch(/^[0-9a-f]{64}$/);
        expect(source.url).toMatch(
          /^https:\/\/dl-cdn\.alpinelinux\.org\/alpine\/v3\.24\//,
        );
      }
    }
  });

  it("declares no recommended rank (it is the fallback, not the recommended voice)", () => {
    expect(fliteEntry.meta.recommendedRank).toBeUndefined();
  });

  it("runs usr/bin/flite from its installed layout", () => {
    expect(fliteEntry.layout?.binary).toBe("usr/bin/flite");
  });
});
