import { pluginMetadata } from "./plugin-metadata";
import { createSlot } from "@checkstack/frontend-api";
import type { IncidentWithSystems } from "./schemas";

/**
 * Slot for extending incident detail views.
 * Plugins can add additional content or actions to incident details.
 */
export const IncidentDetailsSlot = createSlot<{
  incident: IncidentWithSystems;
}>({ plugin: pluginMetadata, id: "details" });
