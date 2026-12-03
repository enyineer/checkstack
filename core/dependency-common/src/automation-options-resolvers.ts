/**
 * Name of the automation-editor picker over dependencies. Action / trigger config
 * fields holding the id of a dependency declare `"x-options-resolver": DEPENDENCY_OPTIONS_RESOLVER` (via
 * `configString`), and the owning frontend contributes the resolver through
 * `AutomationOptionsResolverSlot`, so the field renders as a picker with a
 * template fallback instead of a raw id input.
 */
export const DEPENDENCY_OPTIONS_RESOLVER = "dependency.dependencies";
