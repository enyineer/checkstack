export {
  rewriteWorkspaceVersions,
  DEPENDENCY_SECTIONS,
  type DependencySection,
  type VersionResolver,
  type RewritablePackageJson,
  type RewriteResult,
} from "./rewrite-workspace-versions";
export type { PluginLayout, PluginOwnership } from "../utils/template";
export { titleOf } from "../utils/template";
export { validateNewPluginId, validatePluginName } from "../utils/validation";
export { dependencyRange } from "./dependency-ranges";
export { createWorkspaceMapResolver } from "./resolve-versions";
export {
  scaffoldPlugin,
  scaffoldPluginSet,
  scaffoldSinglePackage,
  PLUGIN_LAYOUTS,
  SINGLE_PACKAGE_TEMPLATE_DIR,
  type ScaffoldSinglePackageOptions,
  writeMonorepoChangeset,
  renderInitialChangeset,
  PACKAGE_TYPES,
  FULL_PLUGIN_TYPES,
  type PackageType,
  type ScaffoldPluginSetOptions,
  type ScaffoldPluginSetResult,
  scaffoldStandaloneRoot,
  refreshMonorepoReferences,
  resolveTargetDir,
  TEMPLATES_DIR,
  STANDALONE_ROOT_TEMPLATE_DIR,
  type ScaffoldMode,
  type ScaffoldIo,
  type ScaffoldPluginOptions,
  type ScaffoldPluginResult,
  type ScaffoldStandaloneRootResult,
} from "./scaffold-plugin";
export {
  FAMILY_IDS,
  FAMILY_PACKAGE_TYPES,
  PLUGIN_FAMILIES,
  describeFamilies,
  familyBaseName,
  familyIdSchema,
  familyLocalName,
  familySeeIt,
  getFamily,
  type FamilyId,
  type FamilyPackageDependencies,
  type FamilyPackageType,
  type PluginFamily,
} from "./families";
export {
  buildFamilyPackageJson,
  scaffoldFamily,
  FAMILY_TEMPLATES_DIR,
  type FamilyPackageJson,
  type ScaffoldFamilyOptions,
  type ScaffoldFamilyResult,
} from "./scaffold-family";
/** The plugin API generation every scaffolded package declares as `checkstack.apiVersion`. */
export { PLUGIN_API_VERSION } from "@checkstack/common/host";
