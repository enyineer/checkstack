import { settingsRouteMap } from "@checkstack/common";

import { embedSettingsPage } from "./settings";

/**
 * Routes synthesized from the Embeds settings descriptor: `/settings/embeds`
 * and `/settings/embeds/:section`. Never hand-write a settings route spec.
 */
export const embedRoutes = settingsRouteMap(embedSettingsPage);
