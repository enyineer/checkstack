/**
 * `@checkstack/status-page-common/host`: what only the platform's own packages use.
 * It can change in any release, so a plugin must not import from it.
 */
export { publicEventDetailFromPath } from "./public-event-detail-slot";
