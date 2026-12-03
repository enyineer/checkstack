/**
 * Name of the automation-editor picker over maintenances. Action / trigger config
 * fields holding the id of a maintenance declare `"x-options-resolver": MAINTENANCE_OPTIONS_RESOLVER` (via
 * `configString`), and the owning frontend contributes the resolver through
 * `AutomationOptionsResolverSlot`, so the field renders as a picker with a
 * template fallback instead of a raw id input.
 */
export const MAINTENANCE_OPTIONS_RESOLVER = "maintenance.maintenances";
