import { settingsRouteMap } from "@checkstack/common";
import { voiceSettingsPage } from "./settings";

/**
 * Route definitions for the voice plugin (Settings > Organization), derived
 * from its settings page descriptor: `home` is `/settings/voice`, `newFlow`
 * and `editFlow` the call builder.
 */
export const voiceRoutes = settingsRouteMap(voiceSettingsPage);
