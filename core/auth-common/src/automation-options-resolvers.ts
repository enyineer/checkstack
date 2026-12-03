/**
 * Name of the automation-editor picker over users. Action / trigger config
 * fields holding the id of a user declare `"x-options-resolver": AUTH_USER_OPTIONS_RESOLVER` (via
 * `configString`), and the owning frontend contributes the resolver through
 * `AutomationOptionsResolverSlot`, so the field renders as a picker with a
 * template fallback instead of a raw id input.
 */
export const AUTH_USER_OPTIONS_RESOLVER = "auth.users";
