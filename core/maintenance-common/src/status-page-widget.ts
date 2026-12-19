import { eventFeedWidgetConfigSchema } from "@checkstack/status-page-common";

/**
 * Config of the maintenance status-page widget the maintenance plugin
 * contributes: the shared event-feed scope (edited with the status page's
 * scope tree) and display options. ONE definition: the backend widget parses
 * stored configs with it, `listWidgetTypes` serves it to the builder and to
 * agents, and the layout dry run validates against it.
 */
export const MaintenanceConfigSchema = eventFeedWidgetConfigSchema();
