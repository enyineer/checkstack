import type { SpeechLibraryEntry } from "@checkstack/voice-backend-api";
import { TWILIO_PROVIDER_ID } from "./plugin-metadata";

/** Id of the library entry: persisted by the desired-state rows, never rename. */
export const TWILIO_ENTRY_ID = "twilio-native";

/**
 * The "Twilio speech" entry of the speech library: Twilio speaks the prompts and
 * recognizes the answers itself, so there is nothing to install. It lives in
 * this plugin because only this provider can use it (`onlyWithProvider`).
 */
export const twilioSpeechEntry: SpeechLibraryEntry = {
  meta: {
    id: TWILIO_ENTRY_ID,
    label: "Twilio speech",
    kind: "both",
    setup: "provider-native",
    quality: "Natural voice",
    summary:
      "Twilio speaks and understands answers itself. It works only when Twilio places your calls.",
    requirements: { cpuCores: 0, ramMb: 0, diskMb: 0, gpu: "none", arches: [] },
    latency: "Handled by Twilio during the call",
    languages: { kind: "many", tags: [] },
    cost: "Included in Twilio call pricing, speech recognition is billed per use",
    privacy:
      "The texts of your calls and the voices of the people called are processed by Twilio.",
    pros: ["Nothing to install", "Answers fast"],
    cons: ["Only for calls that Twilio places", "Audio leaves your servers"],
    licenses: [
      {
        spdx: "MIT",
        scope:
          "Only the Checkstack connection code; the service itself is under Twilio's terms",
      },
    ],
    installOnRequest: false,
    onlyWithProvider: TWILIO_PROVIDER_ID,
  },
  artifacts: [],
};
