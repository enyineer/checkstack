import { pluginMetadata } from "./plugin-metadata";
import { createSlot } from "@checkstack/frontend-api";
import type { MaintenanceWithSystems } from "./schemas";

/**
 * The end of the maintenance page, under the affected systems: who can manage
 * the maintenance and other facts about it.
 */
export const MaintenanceDetailsSlot = createSlot<{
  maintenance: MaintenanceWithSystems;
}>({ plugin: pluginMetadata, id: "details" });
