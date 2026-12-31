import { z } from "zod";
import { defineSettings, field } from "@checkstack/common";
import { voiceProviderManageRule } from "./access";

/**
 * Sounds of a call. `id` is the PERSISTED config id (`plugin_configs` row
 * `voice` / `voice.call-sounds`).
 */
export const CallSoundSettingsSchema = z.object({
  thinkingSound: field
    .boolean({
      label: "Sound while thinking",
      description:
        "Callers hear a quiet sound while Checkstack works out its reply to a spoken answer.",
    })
    .default(true),
  fillerPhrases: field
    .boolean({
      label: "Say a short phrase first",
      description:
        "When the assistant needs more than a moment, callers hear a short phrase such as \"One moment, let me check.\" before the answer.",
    })
    .default(true),
});

export const callSoundSettings = defineSettings({
  id: "voice.call-sounds",
  version: 1,
  schema: CallSoundSettingsSchema,
  default: { thinkingSound: true, fillerPhrases: true },
  access: voiceProviderManageRule,
  names: { get: "getCallSoundSettings", update: "setCallSoundSettings" },
  ai: {
    get: {
      title: "Get call sound settings",
      description:
        "Get whether phone calls play the quiet thinking sound, and say a short filler phrase (one moment, let me check), while an answer is being worked out.",
    },
    update: {
      title: "Update call sound settings",
      effect: "mutate",
      description:
        "Turn on or off the quiet thinking sound of phone calls (heard while an answer is transcribed and thought about) and the short filler phrase said first when the assistant takes a moment. The two are independent.",
    },
  },
});
