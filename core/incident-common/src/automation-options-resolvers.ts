/**
 * Name of the automation-editor picker over open incidents. Action / trigger config
 * fields holding the id of an incident declare `"x-options-resolver": INCIDENT_OPTIONS_RESOLVER` (via
 * `configString`), and the owning frontend contributes the resolver through
 * `AutomationOptionsResolverSlot`, so the field renders as a picker with a
 * template fallback instead of a raw id input.
 */
export const INCIDENT_OPTIONS_RESOLVER = "incident.incidents";
