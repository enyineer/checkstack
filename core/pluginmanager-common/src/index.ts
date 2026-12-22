export { pluginMetadata } from "./plugin-metadata";
export { pluginManagerRoutes } from "./routes";
export * from "./access";
export { pluginmanagerCapabilities } from "./capabilities";
export {
  pluginManagerContract,
  PluginManagerApi,
} from "./rpc-contract";
// Re-export source types from `@checkstack/common` so consumers only need
// one import for the contract + its inputs/outputs.
export {
  pluginSourceSchema,
  type PluginSource,
  type NpmPluginSource,
  type TarballPluginSource,
  type GithubPluginSource,
} from "@checkstack/common";

export {
  compatibilityIssueSchema,
  installPreviewSchema,
  installChangeSchema,
  pluginInstanceStateSchema,
  uninstallPreviewSchema,
  installedPluginSchema,
  installEventSchema,
  pluginDataConflictSchema,
  type PluginDataConflict,
  installSourceSchema,
  type InstallSource,
  installEventActionEnum,
  installEventPhaseEnum,
  installEventStatusEnum,
  type CompatibilityIssue,
  type InstallPreview,
  type InstallChange,
  type PluginInstanceState,
  type UninstallPreview,
  type InstalledPlugin,
  type InstallEvent,
  type InstallEventAction,
  type InstallEventPhase,
  type InstallEventStatus,
} from "./schemas";
export * from "./status-kind";
export { pluginManagerSettingsPage } from "./settings";
export {
  groupPackagesByFeature,
  packageKindLabel,
  pluginIdFromPackageName,
  pluginOriginLabel,
  type PluginFeature,
} from "./plugin-features";
