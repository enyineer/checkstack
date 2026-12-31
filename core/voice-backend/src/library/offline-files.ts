import { resolveText } from "@checkstack/common";
import type { PinnedArtifactProvider } from "@checkstack/outbound-proxy-backend-api";
import type {
  SpeechArtifact,
  SpeechLibraryEntry,
} from "@checkstack/voice-backend-api";

/** Model files whose id says what they are to a developer only. */
const MODEL_FILES: Record<string, string> = {
  model: "Speech model",
  tokenizer: "Vocabulary of the speech model",
  vocab: "Vocabulary of the speech model",
  voices: "Voices",
};

type OfflineFiles = Awaited<ReturnType<PinnedArtifactProvider["list"]>>;

const languages = new Intl.DisplayNames(["en"], { type: "language" });

/** What a speech file is, in words: a voice, a model size, a program or a library. */
export function speechFileTitle({
  entry,
  artifact,
}: {
  entry: SpeechLibraryEntry;
  artifact: SpeechArtifact;
}): string {
  const voice = entry.voices?.find((v) => v.artifactId === artifact.id);
  if (voice !== undefined) {
    const label = `Voice ${resolveText(voice.label)}`;
    return voice.language === undefined
      ? label
      : `${label}, ${languages.of(voice.language) ?? voice.language}`;
  }
  const variant = entry.variants?.find((v) => v.artifactId === artifact.id);
  if (variant !== undefined) return resolveText(variant.label);
  const pack = entry.packs?.find((item) =>
    item.artifactIds.includes(artifact.id),
  );
  if (pack !== undefined) return `${entry.meta.label}: ${pack.label}`;
  if (artifact.label !== undefined) {
    return `${entry.meta.label}: ${artifact.label}`;
  }
  const known = MODEL_FILES[artifact.id];
  if (known !== undefined) return known;
  if (artifact.kind === "file" || artifact.kind === "gz")
    return `Data file ${artifact.id}`;
  return artifact.id === entry.meta.id
    ? `${entry.meta.label} program`
    : `Library ${artifact.id}`;
}

/**
 * Every file the speech entries download, for the offline bundle: one group per
 * entry. A file that is the same on every platform is listed once, without one.
 */
export function speechOfflineFiles({
  entries,
}: {
  entries: readonly SpeechLibraryEntry[];
}): OfflineFiles {
  return entries.flatMap((entry) =>
    entry.artifacts.flatMap((artifact) => {
      const sources = Object.entries(artifact.sources);
      const portable =
        sources.length > 1 &&
        new Set(sources.map(([, { sha256, url }]) => `${sha256}:${url}`))
          .size === 1;
      return (portable ? sources.slice(0, 1) : sources).map(
        ([platform, { url, sha256, size }]) => ({
          id: portable
            ? `${entry.meta.id}-${artifact.id}`
            : `${entry.meta.id}-${artifact.id}-${platform}`,
          title: speechFileTitle({ entry, artifact }),
          group: entry.meta.label,
          ...(portable ? {} : { platform }),
          url,
          sha256,
          size,
          license: artifact.license.spdx,
        }),
      );
    }),
  );
}
