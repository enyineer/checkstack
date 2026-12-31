/**
 * `@checkstack/signal-common/host`: what only the platform's own packages use.
 * It can change in any release, so a plugin must not import from it.
 */
export { PLUGIN_DEREGISTERED, PLUGIN_INSTALLED } from "./plugin-signals";
export { PLUGIN_SIGNAL_SCOPE, SIGNAL_SCOPE_META_KEY, signalScopeMeta } from "./signal-scope-meta";
