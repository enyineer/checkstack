import { describe, expect, it } from "bun:test";
import { SpeechLibraryEntrySchema } from "@checkstack/voice-backend-api";
import { espeakEntry, ESPEAK_ENTRY_ID } from "./entries";

describe("the espeak-ng entry", () => {
  it("keeps its persisted id and is valid for the entry contract", () => {
    expect(ESPEAK_ENTRY_ID).toBe("espeak-ng");
    expect(espeakEntry.meta.id).toBe("espeak-ng");
    expect(SpeechLibraryEntrySchema.safeParse(espeakEntry).success).toBe(true);
  });

  it("is GPL, therefore install-on-request with a license notice, never shipped", () => {
    expect(
      espeakEntry.meta.licenses.some((license) =>
        license.spdx.startsWith("GPL-3.0"),
      ),
    ).toBe(true);
    expect(espeakEntry.meta.installOnRequest).toBe(true);
    expect(espeakEntry.meta.licenseNotice).toMatch(/GPL-3\.0/);
  });

  it("downloads alsa-lib, pcaudiolib and espeak-ng, each pinned by SHA-256 for both platforms", () => {
    expect(espeakEntry.artifacts.map((artifact) => artifact.id)).toEqual([
      "alsa-lib",
      "pcaudiolib",
      "espeak-ng",
    ]);
    for (const artifact of espeakEntry.artifacts) {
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

  it("declares no recommended rank and runs espeak-ng with its data path", () => {
    expect(espeakEntry.meta.recommendedRank).toBeUndefined();
    expect(espeakEntry.layout).toEqual({
      binary: "usr/bin/espeak-ng",
      libraryDirs: ["usr/lib", "lib"],
      envPaths: { ESPEAK_DATA_PATH: "usr/share/espeak-ng-data" },
    });
  });
});
