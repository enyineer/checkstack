import { pluginMetadata } from "./plugin-metadata";
import { createSlot } from "@checkstack/frontend-api";
import type { IncidentWithSystems } from "./schemas";

/**
 * Buttons in the header of the incident page: something to do about this
 * incident right now ("Alert the people on call").
 */
export const IncidentActionsSlot = createSlot<{
  incident: IncidentWithSystems;
}>({ plugin: pluginMetadata, id: "actions" });

/**
 * The end of the incident page, under the affected systems: who can manage the
 * incident and other facts about it. For a button use
 * {@link IncidentActionsSlot}.
 */
export const IncidentDetailsSlot = createSlot<{
  incident: IncidentWithSystems;
}>({ plugin: pluginMetadata, id: "details" });
