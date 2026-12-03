/**
 * Name of the automation-editor picker over health-check configurations. Action / trigger config
 * fields holding the id of a health check declare `"x-options-resolver": HEALTHCHECK_CONFIGURATION_OPTIONS_RESOLVER` (via
 * `configString`), and the owning frontend contributes the resolver through
 * `AutomationOptionsResolverSlot`, so the field renders as a picker with a
 * template fallback instead of a raw id input.
 */
export const HEALTHCHECK_CONFIGURATION_OPTIONS_RESOLVER = "healthcheck.configurations";
