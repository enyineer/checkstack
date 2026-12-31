import { defineMessages } from "@checkstack/common";
import { pluginMetadata } from "./plugin-metadata";

/**
 * Translatable sentences of the "Satellite offline" problem story. Keys are
 * `satellite.<name>`; `{name}` placeholders are filled from the stored params.
 */
export const satelliteProblemMessages = defineMessages({
  plugin: pluginMetadata,
  messages: {
    offlineHeadline: "Satellite “{name}” has not reported for {silence}",
    offlineHeadlineNever: "Satellite “{name}” has never reported",
    backOnlineHeadline: "Satellite “{name}” is back online",
    symptom: "Stopped sending heartbeats",
    symptomBack: "Heartbeats are arriving again",
    context: "The checks assigned to it are not running",
    contextBack: "The checks assigned to it run again",
    factLastHeartbeat: "Last heartbeat",
    factSilentFor: "Silent for",
    factRegion: "Region",
    never: "Never",
    itemName: "{name}",
    linkSatellite: "Satellite {name}",
    linkOpen: "Open satellite",
  },
});
