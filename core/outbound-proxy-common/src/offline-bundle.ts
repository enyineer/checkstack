import { z } from "zod";
import type { Text } from "@checkstack/common";

/**
 * A pinned artifact a feature downloads: the contract features use to describe
 * what they fetch, so an admin can pre-seed a mirror for an air-gapped
 * install.
 */
export const PinnedArtifactSchema = z.object({
  /** Stable id within the owning feature, for example `whisper-small-q5`. */
  id: z
    .string()
    .min(1)
    .max(200)
    .regex(/^[A-Za-z0-9._-]+$/),
  url: z
    .string()
    .max(2048)
    .regex(/^https?:\/\/\S+$/i),
  /** SHA-256 of the file, lower-case hex. */
  sha256: z.string().regex(/^[0-9a-f]{64}$/),
  size: z.number().int().positive(),
  /** SPDX identifier or a short license text. */
  license: z.string().min(1).max(200),
  /**
   * What the file is, in words people know ("Whisper small, English only"),
   * never a file name. Unique per `group` and `platform`.
   */
  title: z.string().min(1).max(200),
  /**
   * What the file belongs to when a provider lists files of several things
   * ("Kokoro"): the page shows one row per group. The provider's `label` when absent.
   */
  group: z.string().min(1).max(200).optional(),
  /** The platform the file is for (`linux-x64`); absent when it is portable. */
  platform: z.string().max(64).optional(),
  /** Set when the download is an archive the consumer unpacks. */
  archive: z
    .object({
      format: z.enum(["tar", "tar.gz", "zip"]),
      /** The member to extract; the whole archive when absent. */
      extractPath: z.string().max(500).optional(),
    })
    .optional(),
  /** A detached signature (for example a `.sig` or `.asc`) next to the file. */
  signatureUrl: z
    .string()
    .max(2048)
    .regex(/^https?:\/\/\S+$/i)
    .optional(),
});
export type PinnedArtifact = z.infer<typeof PinnedArtifactSchema>;

/**
 * What a feature's provider returns: a {@link PinnedArtifact} whose `title` and
 * `group` may be a translatable {@link Text}. The platform resolves them for the
 * listing and the export, so a mirror or UI only ever sees the resolved text.
 */
export type PinnedArtifactInput = Omit<PinnedArtifact, "title" | "group"> & {
  /** What the file is, in words people know, never a file name. */
  title: Text;
  /** What the file belongs to ("Kokoro"). The provider's `label` when absent. */
  group?: Text;
};

/** An artifact as listed for export: who owns it and where a mirror serves it. */
export const OfflineArtifactSchema = PinnedArtifactSchema.extend({
  /** The feature (plugin id) that declared it. */
  owner: z.string(),
  /** The name people know the owning feature by ("Speech library"). */
  ownerLabel: z.string(),
  /** The file name to save it under. */
  filename: z.string(),
  /** The URL the platform requests first (the mirror URL, or the original). */
  effectiveUrl: z.string(),
});
export type OfflineArtifact = z.infer<typeof OfflineArtifactSchema>;

export const OFFLINE_BUNDLE_FORMAT = "checkstack-offline-bundle" as const;

export const OfflineManifestSchema = z.object({
  format: z.literal(OFFLINE_BUNDLE_FORMAT),
  version: z.literal(1),
  generatedAt: z.string(),
  artifacts: z.array(OfflineArtifactSchema),
});
export type OfflineManifest = z.infer<typeof OfflineManifestSchema>;

export const OfflineBundleExportSchema = z.object({
  manifest: z.string(),
  script: z.string(),
  artifactCount: z.number().int(),
});
export type OfflineBundleExport = z.infer<typeof OfflineBundleExportSchema>;

/** A file name safe on every platform, derived from a URL (or the id). */
export function artifactFilename({
  id,
  url,
}: {
  id: string;
  url: string;
}): string {
  let base = "";
  try {
    const segments = new URL(url).pathname.split("/").filter((s) => s !== "");
    base = decodeURIComponent(segments.at(-1) ?? "");
  } catch {
    base = "";
  }
  const cleaned = base.replaceAll(/[^A-Za-z0-9._-]/g, "_").replace(/^\.+/, "");
  return cleaned === "" ? id : cleaned;
}

/** Build the manifest document. */
export function buildOfflineManifest({
  artifacts,
  now = new Date(),
}: {
  artifacts: readonly OfflineArtifact[];
  now?: Date;
}): OfflineManifest {
  return {
    format: OFFLINE_BUNDLE_FORMAT,
    version: 1,
    generatedAt: now.toISOString(),
    artifacts: [...artifacts],
  };
}

/** Quote a value for a POSIX shell (single quotes). */
export function shellQuote({ value }: { value: string }): string {
  return `'${value.replaceAll("'", String.raw`'\''`)}'`;
}

/**
 * A POSIX shell script that downloads every artifact of the manifest with
 * curl into `<dir>/<owner>/<id>/<filename>` and verifies its SHA-256 and size,
 * so an admin can run it on an internet-connected machine and copy the result
 * to a mirror. Values are shell-quoted; nothing from the manifest is
 * interpreted.
 */
export function buildOfflineScript({
  manifest,
}: {
  manifest: OfflineManifest;
}): string {
  const lines: string[] = [
    "#!/bin/sh",
    "# Checkstack offline bundle: downloads and verifies the pinned artifacts.",
    `# Generated ${manifest.generatedAt}. Usage: sh fetch-bundle.sh [output-directory]`,
    "set -eu",
    'OUT="${1:-checkstack-offline-bundle}"',
    "",
    "sha256_of() {",
    "  if command -v sha256sum >/dev/null 2>&1; then sha256sum \"$1\" | cut -d' ' -f1;",
    "  else shasum -a 256 \"$1\" | cut -d' ' -f1; fi",
    "}",
    "size_of() { wc -c < \"$1\" | tr -d ' '; }",
    "",
    "fetch() { # owner id filename url sha256 size mirror-url",
    '  dir="$OUT/$1/$2"; mkdir -p "$dir"; file="$dir/$3"',
    '  echo "Downloading $2 ($3)"',
    '  curl -fL --retry 3 --retry-delay 2 -o "$file" "$4"',
    '  [ "$(size_of "$file")" = "$6" ] || { echo "SIZE MISMATCH for $2" >&2; rm -f "$file"; exit 1; }',
    '  [ "$(sha256_of "$file")" = "$5" ] || { echo "CHECKSUM MISMATCH for $2" >&2; rm -f "$file"; exit 1; }',
    '  echo "  verified; place it on your mirror at: $7"',
    "}",
    "",
  ];
  for (const artifact of manifest.artifacts) {
    const args = [
      artifact.owner,
      artifact.id,
      artifact.filename,
      artifact.url,
      artifact.sha256,
      String(artifact.size),
      artifact.effectiveUrl,
    ].map((value) => shellQuote({ value }));
    lines.push(`fetch ${args.join(" ")}`);
  }
  lines.push("", 'echo "Done: all artifacts verified."', "");
  return lines.join("\n");
}
