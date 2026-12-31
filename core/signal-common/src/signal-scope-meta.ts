/**
 * Query `meta` key that opts ONE query into whole-plugin invalidation even
 * though its input names a resource (e.g. a list filtered by a parent id that
 * must still refresh when any child resource of the plugin signals). List
 * queries whose input names no resource are refreshed by every signal of their
 * plugin automatically; most code never needs this.
 */
export const SIGNAL_SCOPE_META_KEY = "signalScope" as const;

/** The only value {@link SIGNAL_SCOPE_META_KEY} takes. */
export const PLUGIN_SIGNAL_SCOPE = "plugin" as const;

/** Ready-made `meta` object for the whole-plugin invalidation opt-in. */
export const signalScopeMeta = {
  [SIGNAL_SCOPE_META_KEY]: PLUGIN_SIGNAL_SCOPE,
} as const;
