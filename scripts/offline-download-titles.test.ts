import { describe, expect, it } from "bun:test";
import { speechOfflineFiles } from "../core/voice-backend/src/library/offline-files";
import * as espeak from "../plugins/speech-espeak-backend/src/entries";
import * as flite from "../plugins/speech-flite-backend/src/entries";
import * as neural from "../plugins/speech-neural-backend/src/entries";
import * as whisper from "../plugins/speech-whisper-backend/src/entries";
import * as tinyasr from "../plugins/speech-tinyasr-backend/src/entries";
import {
  SpeechLibraryEntrySchema,
  type SpeechLibraryEntry,
} from "../core/voice-backend-api/src/speech-library";

/**
 * The offline bundle (Settings > Outbound network) lists every file Checkstack
 * downloads. An administrator must see what each file is: the list once showed
 * 22 rows that all read "Kokoro (linux-x64)".
 */
const entries: SpeechLibraryEntry[] = [
  ...new Map(
    [espeak, flite, neural, whisper, tinyasr]
      .flatMap((module) => Object.values(module).flat())
      .flatMap((value) => {
        const parsed = SpeechLibraryEntrySchema.safeParse(value);
        return parsed.success ? [parsed.data] : [];
      })
      .map((entry) => [entry.meta.id, entry] as const),
  ).values(),
];

const FILE_NAME = /_|\.(onnx|bin|json|npz|apk|gz|tar|zip)\b/;

describe("titles of the files Checkstack downloads", () => {
  const files = speechOfflineFiles({ entries });

  it("finds the speech files", () => {
    expect(entries.length).toBeGreaterThanOrEqual(5);
    expect(files.length).toBeGreaterThan(25);
  });

  it("says in words what each file is", () => {
    expect(files.filter((file) => FILE_NAME.test(String(file.title)))).toEqual(
      [],
    );
    // The fallback for a file nobody named.
    expect(
      files.filter((file) => String(file.title).startsWith("Data file")),
    ).toEqual([]);
  });

  it("never shows two files that read the same", () => {
    const shown = files.map((file) =>
      [file.group, file.title, file.platform].join(" | "),
    );
    expect(shown.filter((text, i) => shown.indexOf(text) !== i)).toEqual([]);
  });
});
