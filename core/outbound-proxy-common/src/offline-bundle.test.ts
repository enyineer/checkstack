import { describe, expect, it } from "bun:test";
import {
  OfflineManifestSchema,
  PinnedArtifactSchema,
  artifactFilename,
  buildOfflineManifest,
  buildOfflineScript,
  shellQuote,
  type OfflineArtifact,
} from "./offline-bundle";

const sha = "a".repeat(64);
const artifact = (over: Partial<OfflineArtifact> = {}): OfflineArtifact => ({
  id: "whisper-small",
  url: "https://huggingface.co/ggml/resolve/main/ggml-small.bin",
  sha256: sha,
  size: 1234,
  license: "MIT",
  title: "Whisper small",
  owner: "voice",
  ownerLabel: "Speech library",
  filename: "ggml-small.bin",
  effectiveUrl:
    "https://nexus.corp.example/hf/ggml/resolve/main/ggml-small.bin",
  ...over,
});

describe("PinnedArtifactSchema", () => {
  it("requires a title, a lower-case sha256, a size and a license", () => {
    const base = {
      id: "a",
      url: "https://x.example/a",
      title: "Speech model",
      sha256: sha,
      size: 1,
      license: "MIT",
    };
    expect(
      PinnedArtifactSchema.safeParse({ ...base, title: undefined }).success,
    ).toBe(false);
    expect(PinnedArtifactSchema.safeParse(base).success).toBe(true);
    expect(
      PinnedArtifactSchema.safeParse({ ...base, sha256: "A".repeat(64) })
        .success,
    ).toBe(false);
    expect(PinnedArtifactSchema.safeParse({ ...base, size: 0 }).success).toBe(
      false,
    );
    expect(
      PinnedArtifactSchema.safeParse({ ...base, url: "file:///etc/passwd" })
        .success,
    ).toBe(false);
  });
});

describe("offline manifest and script", () => {
  it("builds a manifest that round-trips its schema", () => {
    const manifest = buildOfflineManifest({
      artifacts: [artifact()],
      now: new Date("2026-01-01T00:00:00Z"),
    });
    expect(
      OfflineManifestSchema.parse(JSON.parse(JSON.stringify(manifest))),
    ).toEqual(manifest);
    expect(manifest.generatedAt).toBe("2026-01-01T00:00:00.000Z");
  });

  it("derives a safe file name", () => {
    expect(
      artifactFilename({ id: "x", url: "https://h/a/b%20c.bin?x=1" }),
    ).toBe("b_c.bin");
    expect(artifactFilename({ id: "x", url: "https://h/" })).toBe("x");
    expect(
      artifactFilename({ id: "x", url: "https://h/../..hidden" }),
    ).not.toMatch(/^\./);
  });

  it("quotes every value so nothing from the manifest is interpreted", () => {
    expect(shellQuote({ value: "it's $(rm -rf /)" })).toBe(
      `'it'\\''s $(rm -rf /)'`,
    );
    const script = buildOfflineScript({
      manifest: buildOfflineManifest({
        artifacts: [artifact({ url: "https://h.example/a'; rm -rf /; '" })],
      }),
    });
    expect(script).toContain(`'https://h.example/a'\\''; rm -rf /; '\\'''`);
    expect(script.startsWith("#!/bin/sh")).toBe(true);
    expect(script).toContain("CHECKSUM MISMATCH");
    expect(script).toContain(`'${sha}'`);
  });
});
