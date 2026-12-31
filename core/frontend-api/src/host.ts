/**
 * `@checkstack/frontend-api/host`: what only the app shell and the test tools
 * need. It carries no stability promise to plugin authors and no plugin may
 * import it (`scripts/host-imports.test.ts`): with it, a plugin could remove
 * another plugin's pages. A plugin reads and writes through `usePluginClient`
 * and contributes through `createFrontendPlugin`.
 */
export { AppQueryClient, retryRead, retryReadOnMount } from "./app-query-client";

export { PlaceholderApiBoundary, isPlaceholderApi, placeholderApi } from "./api-context";
export { type HostApi, createApiResolver } from "./api-resolver";
export { readBootstrap } from "./bootstrap";
export { reportCaughtError } from "./caught-errors";
export { useKnownEnvironments } from "./environment-directory";
export {
  DEFAULT_REFRESH_SECONDS,
  applyStickyScope,
  effectiveEnvironmentId,
  resolveDefaultEnvironment,
} from "./global-scope";
export { auditIaPlacement } from "./ia-audit";
export { buildIaTree, iaRootOf, listedAncestorOf } from "./ia-tree";
export { KIOSK_PARAM, KioskContext, isKioskActive } from "./kiosk";
export { buildRedirectRules, withRedirectHash } from "./legacy-redirects";
export { auditManageCapabilities } from "./manage-capability-audit";
export { remoteEntryFor } from "./mf-remote";
export { markNavigationSourceFromClick } from "./navigation-source";
export {
  PageContextContext,
  type PageContextController,
  readNavigationOrigin,
} from "./page-context";
export { getExtensionOwner, hostPluginRegistry, resolveAppRoute } from "./plugin-registry";
export { registerDisplayNameNamespace, unregisterDisplayNameNamespace } from "./display-names";
export { SHELL_QUERY_META, ShellQueries, queryScopeOf } from "./query-scope";
export { normalizePattern } from "./route-match";
export {
  RuntimeConfigProvider,
  fetchRuntimeConfigOnce,
  useRuntimeConfigContext,
  useRuntimeConfigLoading,
} from "./runtime-config";
export { revealTarget } from "./shell-navigation";
export { resolveMobilePresentation } from "./slots";
export { TextResolverProvider } from "./use-text";
export { registerMentionRoutes, searchMentions } from "./mentions";
