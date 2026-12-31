/**
 * The speed every built-in voice starts with, chosen by the maintainer. An
 * administrator's saved speed replaces it. A new voice of an engine that can
 * change its speed has to declare one here.
 */
import { describe, expect, it } from "bun:test";
import type { SpeechLibraryEntry } from "../core/voice-backend-api/src/speech-library.ts";
import { speedSettingOf } from "../core/voice-backend/src/library/library-service.ts";
import { espeakEntry } from "../plugins/speech-espeak-backend/src/entries.ts";
import { fliteEntry } from "../plugins/speech-flite-backend/src/entries.ts";
import { kittenEntry, kokoroEntry, kokoroGermanEntry } from "../plugins/speech-neural-backend/src/entries.ts";

const VOICES: Array<{ entry: SpeechLibraryEntry; speeds: Record<string, number> }> = [
  {
    entry: kokoroEntry,
    speeds: {
      af_heart: 0.9, af_bella: 0.9, af_nicole: 1.1, am_michael: 1, am_fenrir: 1,
      bf_emma: 0.9, bf_isabella: 0.9, bm_george: 0.9, bm_fable: 0.8,
      ef_dora: 0.8, em_alex: 0.8, if_sara: 0.8, im_nicola: 0.8, pf_dora: 0.8, pm_alex: 0.8,
      ff_siwis: 0.9, hf_alpha: 0.9, hm_omega: 0.9,
    },
  },
  { entry: kokoroGermanEntry, speeds: { df_anna: 0.8 } },
  {
    entry: kittenEntry,
    speeds: {
      eleanor: 0.8, martha: 0.8, serena: 0.8, iris: 0.8, grace: 0.8, edith: 0.8, diana: 0.8,
      vincent: 0.8, otis: 0.9, max: 0.9, danny: 0.9,
    },
  },
];

const speed = ({ entry, voiceId, locale }: { entry: SpeechLibraryEntry; voiceId?: string; locale?: string }) =>
  speedSettingOf({ entry, speeds: undefined, voiceId, locale });

describe("default speaking speeds", () => {
  for (const { entry, speeds } of VOICES) {
    it(`${entry.meta.id}: every voice declares its speed, inside the engine's range`, () => {
      expect(
        Object.fromEntries((entry.voices ?? []).map((voice) => [voice.id, voice.defaultSpeed])),
      ).toEqual(speeds);
      for (const value of Object.values(speeds)) {
        expect(value).toBeGreaterThanOrEqual(0.7);
        expect(value).toBeLessThanOrEqual(1.3);
      }
    });
  }

  it("eSpeak: 90 % for German, normal for every other language", () => {
    for (const locale of ["de", "de-DE", "de-AT"]) {
      expect(speed({ entry: espeakEntry, locale })).toBe(0.9);
    }
    for (const locale of ["en", "en-US", "fr-FR", undefined]) {
      expect(speed({ entry: espeakEntry, locale })).toBe(1);
    }
  });

  it("a saved speed wins for every language", () => {
    for (const locale of ["de-DE", "en-US"]) {
      expect(
        speedSettingOf({ entry: espeakEntry, speeds: { _engine: 1.2 }, voiceId: undefined, locale }),
      ).toBe(1.2);
    }
  });

  it("Flite: 90 %", () => {
    expect(speed({ entry: fliteEntry, locale: "en-US" })).toBe(0.9);
  });
});
