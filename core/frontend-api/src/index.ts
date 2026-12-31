export * from "./api-ref";
export {
  ApiProvider,
  type ApiRegistry,
  ApiRegistryBuilder,
  useApi,
  useOptionalApi,
} from "./api-context";
export {
  type AccessApi,
  type AccessFailure,
  type AccessVerdict,
  type FetchApi,
  type GatePrincipalResult,
  type LoggerApi,
  type RpcApi,
  accessApiRef,
  fetchApiRef,
  loggerApiRef,
  rpcApiRef,
} from "./core-apis";
export * from "./plugin";
export {
  type AppRoute,
  type ResolvedNavEntry,
  pluginRegistry,
} from "./plugin-registry";
export {
  resolvePluginRoutes,
} from "./resolve-plugin-routes";
export {
  ExtensionComponent,
  ExtensionSlot,
} from "./components/ExtensionSlot";
export {
  getLazyContribution,
} from "./components/LazyContribution";
export * from "./use-slot-extensions";
export * from "./utils";
export {
  AppBannerSlot,
  AppStatusSlot,
  type AppStatusSlotContext,
  type CarriesBareAccessRule,
  type CreateSlotArgs,
  type CreateSlotInput,
  type DashboardSectionMetadata,
  DashboardSlot,
  type ForeignSignalsMetadata,
  ForeignSignalsSlot,
  type HomeSectionContext,
  type HomeSectionMetadata,
  HomeSectionSlot,
  HomeTopSlot,
  HomeVerdictWarningSlot,
  type IaBadgeContext,
  type IaBadgeMetadata,
  IaBadgeSlot,
  type IaLandingStatContext,
  type IaLandingStatMetadata,
  IaLandingStatSlot,
  type NavItemDecoratorContext,
  type NavItemDecoratorMetadata,
  NavItemDecoratorSlot,
  PageActionsSlot,
  type PaletteResultsContext,
  PaletteResultsSlot,
  type PaletteSlotResult,
  type ReservedContextKey,
  ShellHeadlessSlot,
  type ShellPanelMobilePresentation,
  PANEL_SCROLL_ATTRIBUTE,
  type ShellRightPanelContext,
  type ShellRightPanelMetadata,
  ShellRightPanelSlot,
  type SidebarModeContext,
  type SidebarModeMetadata,
  SidebarModeSlot,
  type SidebarTopBandContext,
  type SidebarTopBandMetadata,
  SidebarTopBandSlot,
  type SlotDefinition,
  type SlotHeading,
  type SlotOrdering,
  type TopBarActionsMetadata,
  TopBarActionsSlot,
  type TopBarScopeMetadata,
  TopBarScopeSlot,
  TopBarSearchSlot,
  type UserMenuItemsContext,
  type UserMenuItemsMetadata,
  UserMenuItemsSlot,
  createSlot,
} from "./slots";
export * from "./form-slots";
export {
  type RuntimeConfig,
  getCachedRuntimeConfig,
  useRuntimeConfig,
} from "./runtime-config";
export * from "./backoff";
export * from "./query-types";
export {
  type AccessFact,
  type GateVerdict,
  type GatedQueryResult,
  type InfiniteReadControls,
  OrpcQueryProvider,
  type PluginClient,
  type PluginClientFactory,
  type QueryProcedure,
  type QueryProcedureInput,
  type QueryProcedureName,
  type QueryProcedureOutput,
  useGatedCustomQuery,
  useGatedInfiniteQuery,
  useGatedQueries,
  usePluginClient,
  usePluginClientFactory,
  usePluginQueryInvalidation,
} from "./orpc-query";
export {
  type GatedRead,
  type ReadControls,
  type ReadCoverage,
  type ReadState,
  coverageOf,
  emptyStateTitle,
  isObjectMissing,
  isRefusal,
  mapRead,
  mergeReads,
  readyData,
  staticRead,
} from "./gated-read";
export {
  type MentionProvider,
  type MentionSuggestion,
  setMentionResolve,
  setMentionSearch,
} from "./mentions";
export * from "./mention-search.logic";
export * from "./use-mentions";
export * from "./use-all-pages-query";
export {
  type MatchableRoute,
  matchRouteId,
} from "./route-match";
export {
  type IaTrailItem,
  type IaTree,
  type IaTreeRoute,
  iaTrail,
} from "./ia-tree";
export {
  type RedirectRule,
  resolveRedirect,
} from "./legacy-redirects";
export {
  ALL_ENVIRONMENTS,
  DEFAULT_TIME_RANGE,
  type DefaultEnvironmentSource,
  type GlobalScope,
  GlobalScopeContext,
  type GlobalScopeController,
  type GlobalScopeDefaults,
  SCOPE_PARAMS,
  type ScopeUrlState,
  readScopeParams,
  useGlobalScope,
  useGlobalScopeDefaults,
  useGlobalScopeOptional,
  useReportDefaultEnvironment,
  writeScopeParams,
} from "./global-scope";
export {
  type HomeAttentionState,
  type HomeLastVisitState,
  type HomeLayoutState,
  useHomeAttention,
  useHomeLastVisit,
  useHomeLayout,
  useHomeTopSettled,
  useReportHomeAttention,
  useReportHomeAttentionState,
  useReportHomeLastVisit,
  useReportHomeLayout,
  useReportHomeTopSettled,
} from "./home-state";
export {
  type EnvironmentEntry,
  useEnvironmentDirectory,
  useReportEnvironmentDirectory,
} from "./environment-directory";
export {
  type NavigationOrigin,
  type OriginHistoryState,
  type PageContextValue,
  type PageCrumb,
  type PageSubject,
  type ParentPage,
  useBreadcrumbInsert,
  useBreadcrumbLabel,
  useCrossAreaLink,
  useDeclarePageSubjects,
  useDeclarePageWithoutContent,
  usePageContext,
} from "./page-context";
export {
  type KioskMode,
  useKioskMode,
  useWallZoomStyle,
} from "./kiosk";
export {
  type NavRevealRequest,
  type ShellNavigation,
  ShellNavigationContext,
  isNavAnchor,
  useShellNavigation,
} from "./shell-navigation";
export {
  type FrontendSettingsRegistrations,
  type RegisteredSettings,
  SettingsContributedSections,
  SettingsPageContext,
  type SettingsPageLoader,
  type SettingsPageRegistration,
  type SettingsPageView,
  type SettingsSectionLayout,
  type SettingsSectionRegistration,
  type SettingsSectionView,
  SettingsShellSlot,
  useRegisteredSettings,
  useSettingsPage,
  useSettingsSectionShown,
} from "./settings";
export * from "./findability";
export {
  type NavigationSource,
  consumeNavigationSource,
  markNavigationSource,
} from "./navigation-source";
export {
  type CaughtErrorListener,
  subscribeCaughtErrors,
} from "./caught-errors";
export * from "./registered-context";
export {
  type MutationFeedbackApi,
  MutationFeedbackContext,
  type MutationToast,
} from "./mutation-feedback";
export {
  type TextResolver,
  useText,
} from "./use-text";
export {
  type DefinitionNameRequest,
  type DisplayNameNamespace,
  type ResolvedDefinitionName,
  createBatchLoader,
  unknownDefinitionLabel,
} from "./display-names";
export * from "./use-display-names";
