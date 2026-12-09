// This plugin's settings are governed by the platform's cache / queue
// capabilities (see `@checkstack/cache-common` and `@checkstack/queue-common`).
// The vestigial access rules that lived here were never registered or enforced
// and were removed, so this package only names its backend plugin.

/** The id of the backend plugin this common package belongs to. */
export const queueMemoryPluginId = "queue-memory";
