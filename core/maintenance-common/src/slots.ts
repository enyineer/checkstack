import { pluginMetadata } from "./plugin-metadata";
import { createSlot } from "@checkstack/frontend-api";
import type { MaintenanceWithSystems } from "./schemas";

/**
 * Slot for extending maintenance detail views.
 * Plugins can add additional content or actions to maintenance details.
 */
export const MaintenanceDetailsSlot = createSlot<{
  maintenance: MaintenanceWithSystems;
}>({ plugin: pluginMetadata, id: "details" });
