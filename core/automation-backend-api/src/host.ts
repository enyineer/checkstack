/**
 * The host surface of this package: the wiring between automation and the plugin that
 * owns health checks. Each point here has
 * one contributor, which the platform ships. It is not a plugin API: it can
 * change in any release, so a plugin must not import from this entry.
 */
export * from "./health-state";
