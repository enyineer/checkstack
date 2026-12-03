/**
 * Name of the automation-editor picker over systems. Action / trigger config
 * fields holding the id of a system declare `"x-options-resolver": CATALOG_SYSTEM_OPTIONS_RESOLVER` (via
 * `configString`), and the owning frontend contributes the resolver through
 * `AutomationOptionsResolverSlot`, so the field renders as a picker with a
 * template fallback instead of a raw id input.
 */
export const CATALOG_SYSTEM_OPTIONS_RESOLVER = "catalog.systems";
