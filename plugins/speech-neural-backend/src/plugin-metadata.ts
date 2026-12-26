import { definePluginMetadata } from "@checkstack/common";

/** Plugin metadata for the neural text to speech voices (Kokoro, Kitten TTS). */
export const pluginMetadata = definePluginMetadata({
  pluginId: "speech-neural",
  title: "Neural speech",
});
