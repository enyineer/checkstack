import { definePluginMetadata, qualifyId } from "@checkstack/common";

/** Plugin metadata for the Twilio voice provider. Webhooks live under `/api/voice-twilio`. */
export const pluginMetadata = definePluginMetadata({
  pluginId: "voice-twilio",
  title: "Twilio voice",
});

/** The id the provider registers with (local); the platform stores it as `voice-twilio.twilio`. */
export const TWILIO_LOCAL_PROVIDER_ID = "twilio";

/** The QUALIFIED provider id the voice platform knows this provider by (what the provider host expects). */
export const TWILIO_PROVIDER_ID = qualifyId({
  pluginId: pluginMetadata.pluginId,
  localId: TWILIO_LOCAL_PROVIDER_ID,
});

/** Where Twilio's webhooks land, relative to the public base URL. */
export const WEBHOOK_PATH = `/api/${pluginMetadata.pluginId}/hooks`;
