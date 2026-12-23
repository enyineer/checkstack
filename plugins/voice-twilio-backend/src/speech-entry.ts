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
    summary:
      "Twilio speaks the prompts and recognizes the answers itself. Usable only with the Twilio voice provider.",
    requirements: { cpuCores: 0, ramMb: 0, diskMb: 0, gpu: "none", arches: [] },
    latency: "Handled by Twilio during the call",
    languages: { kind: "many", tags: [] },
    cost: "Included in Twilio call pricing, speech recognition is billed per use",
    privacy:
      "Prompt text and caller audio leave your instance and are processed by Twilio.",
    pros: ["No engine on your side", "Low latency"],
    cons: ["Only with the Twilio provider", "Audio is processed by Twilio"],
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
