/**
 * `checkstack-scripts doctor`: run the platform's pure auditors against a plugin
 * (a third-party workspace or an in-repo package) and report every finding at
 * once. The same auditors back the monorepo CI guards (`check:ai-exposure`,
 * `check:ia`, `check:manage-capabilities`, `check:api-docs`,
 * `check:input-bounds`, `check:capabilities`); this module only loads the
 * plugin's modules and feeds them in.
 */
import fs from "node:fs";
import path from "node:path";
import {
  extractErrorMessage,
  pluginPackageTypeSchema,
  type ContributedSettingsSection,
  type DocumentableMeta,
  type SettingsPageDescriptor,
} from "@checkstack/common";
import {
  auditContractAiExposure,
  auditContractDocs,
  auditContractInputBounds,
  auditSettingsCapabilities,
  auditSettingsChangeGates,
  isContributedSettingsSection,
  isRoutePlacement,
  isSettingsPageDescriptor,
  PLUGIN_PARTS,
} from "@checkstack/common/host";
import { auditConfigBounds } from "@checkstack/backend-api";
import { validatePluginContract } from "@checkstack/backend-api/host";
import type { AnyContractRouter } from "@orpc/contract";
import { resolvePluginRoutes, type FrontendPlugin } from "@checkstack/frontend-api";
import {
  auditIaPlacement,
  auditManageCapabilities,
  resolveAppRoute,
} from "@checkstack/frontend-api/host";
import { buildWorkspaceMap, readJson } from "../utils/workspace";
import {
  auditCapabilities,
  collectCapabilities,
  collectQualifiedRuleIds,
} from "./capabilities.logic";
import {
  auditCompatibility,
  auditHostSharedDeps,
  auditRemoteNames,
  auditSharedDeps,
  readHostRelease,
  readViteConfig,
} from "./compat";
import { captureRegistrations } from "./capture-registrations";
import {
  collectContractProcedures,
  deriveTeamScopableTypes,
  type LoadedModule,
} from "./contracts";
import { auditDependencyDirection, readPackageManifest } from "./dependencies";
import {
  auditDuplicateSingletons,
  auditOwnership,
  auditThirdPartyId,
} from "./identity";
import { auditLayering, readSourceFiles } from "./layering";
import {
  auditManifest,
  auditPluginId,
  pluginIdsInModule,
  pluginPartDir,
  pluginPartEntries,
  pluginTitlesInModule,
} from "./manifest";
import { auditMigrations } from "./migrations";
import { auditTeamScopedDeletes, auditUpdateDefaults } from "./procedures";
import type { DoctorFinding, DoctorPackage, DoctorReport } from "./report";

interface PackageJson {
  name?: string;
  exports?: unknown;
  checkstack?: {
    type?: string;
    pluginId?: string;
    bundle?: string[];
  };
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null;
}

function describe(error: unknown): string {
  return extractErrorMessage(error).split("\n")[0]!;
}

/** The plugin packages a run covers, and the workspace packages they may bundle. */
export function resolveTargets({ dir }: { dir: string }): {
  packages: DoctorPackage[];
  workspacePackages: ReadonlySet<string> | undefined;
} {
  const pkgPath = path.join(dir, "package.json");
  if (!fs.existsSync(pkgPath)) {
    throw new Error(`No package.json in ${dir}. Run doctor from a plugin package or workspace root.`);
  }
  const pkg = readJson<PackageJson & { workspaces?: unknown }>(pkgPath);
  const workspace = buildWorkspaceMap({ cwd: dir });
  const known = workspace.size > 0 ? new Set(workspace.keys()) : undefined;

  const toPackages = ({
    packageDir,
    json,
  }: {
    packageDir: string;
    json: PackageJson;
  }): DoctorPackage[] => {
    const type = pluginPackageTypeSchema.safeParse(json.checkstack?.type);
    if (!type.success || !json.name) return [];
    // A single-package plugin is one package whose three parts are audited as
    // three targets of the same directory.
    if (type.data === "plugin") {
      return PLUGIN_PARTS.map((part) => ({
        name: json.name!,
        dir: packageDir,
        type: part,
        single: true,
      }));
    }
    return [{ name: json.name, dir: packageDir, type: type.data }];
  };

  const packages: DoctorPackage[] = [];
  if (pkg.checkstack) {
    const primary = toPackages({ packageDir: dir, json: pkg });
    if (primary.length > 0) packages.push(...primary);
    else if (pkg.name) {
      // Report the invalid `checkstack` block through the manifest check.
      packages.push({ name: pkg.name, dir, type: "common" });
    }
    for (const sibling of pkg.checkstack.bundle ?? []) {
      const siblingDir = workspace.get(sibling);
      if (!siblingDir || siblingDir === dir) continue;
      packages.push(
        ...toPackages({
          packageDir: siblingDir,
          json: readJson<PackageJson>(path.join(siblingDir, "package.json")),
        }),
      );
    }
  } else if (pkg.workspaces) {
    for (const [name, packageDir] of workspace) {
      packages.push(
        ...toPackages({
          packageDir,
          json: readJson<PackageJson>(path.join(packageDir, "package.json")),
        }).filter((target) => target.name === name),
      );
    }
  } else {
    throw new Error(
      `${pkgPath} has no \`checkstack\` block, so it is not a Checkstack plugin package. Run doctor from a plugin package or the workspace root that holds them.`,
    );
  }
  const partOrder = (type: DoctorPackage["type"]): number =>
    (PLUGIN_PARTS as readonly string[]).indexOf(type);
  return {
    packages: packages.toSorted(
      (a, b) =>
        a.name.localeCompare(b.name) ||
        (a.single && b.single ? partOrder(a.type) - partOrder(b.type) : 0),
    ),
    workspacePackages: known,
  };
}

async function loadModule({
  file,
  into,
  pkg,
  optional = false,
}: {
  file: string;
  into: DoctorFinding[];
  pkg: string;
  optional?: boolean;
}): Promise<LoadedModule | undefined> {
  if (!fs.existsSync(file)) return undefined;
  try {
    return (await import(file)) as LoadedModule;
  } catch (error) {
    if (!optional) {
      into.push({
        check: "import",
        package: pkg,
        message: `Could not import ${path.basename(path.dirname(file))}/${path.basename(file)}: ${describe(error)}`,
      });
    }
    return undefined;
  }
}

/** Route ids the plugin's `createRoutes` calls declare (`<pluginId>.<key>`). */
function declaredRouteIds({ modules }: { modules: readonly LoadedModule[] }): string[] {
  const ids: string[] = [];
  for (const module of modules) {
    for (const exported of Object.values(module)) {
      const routes = isRecord(exported) ? exported.routes : undefined;
      if (!isRecord(routes)) continue;
      for (const route of Object.values(routes)) {
        if (isRecord(route) && typeof route.id === "string") ids.push(route.id);
      }
    }
  }
  return ids;
}

/**
 * Parent routes the audited plugins name but do not register themselves: a page
 * of the host or of another plugin, or one this plugin's own routes declare but
 * a sibling registers. Doctor audits one plugin at a time, so these cannot be
 * verified here; the platform checks them when the plugin loads.
 *
 * Without the plugin's common package in the audited set its own route ids are
 * unknown too, so every parent route is external then.
 */
function externalParentRoutes({
  plugins,
  declared,
  commonAudited,
}: {
  plugins: readonly FrontendPlugin[];
  declared: readonly string[];
  commonAudited: boolean;
}): string[] {
  const own = new Set(
    commonAudited ? plugins.map((plugin) => plugin.metadata.pluginId) : [],
  );
  const external = new Set(declared);
  for (const plugin of plugins) {
    for (const route of resolvePluginRoutes({ plugin, plugins })) {
      const ia = resolveAppRoute(route).ia;
      if (isRoutePlacement(ia) && !own.has(ia.parentRoute.split(".")[0]!)) {
        external.add(ia.parentRoute);
      }
    }
  }
  return [...external];
}

function frontendPluginsIn({ module }: { module: LoadedModule }): FrontendPlugin[] {
  return Object.values(module).filter(
    (value): value is FrontendPlugin =>
      isRecord(value) &&
      isRecord(value.metadata) &&
      typeof value.metadata.pluginId === "string",
  );
}

/** Run every check against the plugin at `dir`. */
export async function runDoctor({ dir }: { dir: string }): Promise<DoctorReport> {
  const absolute = path.resolve(dir);
  const { packages, workspacePackages } = resolveTargets({ dir: absolute });
  const findings: DoctorFinding[] = [];
  const add = ({
    check,
    pkg,
    messages,
  }: {
    check: DoctorFinding["check"];
    pkg: string;
    messages: readonly string[];
  }): void => {
    for (const message of messages) findings.push({ check, package: pkg, message });
  };

  const contractModules: LoadedModule[] = [];
  const accessModules: LoadedModule[] = [];
  const capabilityModules: LoadedModule[] = [];
  const settingsPages: SettingsPageDescriptor[] = [];
  const settingsContributions: ContributedSettingsSection[] = [];
  const frontendPlugins: Array<{ pkg: string; plugin: FrontendPlugin }> = [];
  const backendDirs: DoctorPackage[] = [];
  const commonEntries: LoadedModule[] = [];

  // A single-package plugin is several targets of one directory: its manifest
  // and layering are audited once.
  const manifestsAudited = new Set<string>();
  // The packages of one plugin share its id: it is reported once.
  const idsAudited = new Set<string>();

  // Frontend remote names must be unique across the audited packages and the
  // workspace (the derivation from the package name is not injective).
  for (const finding of auditRemoteNames({
    frontendPackages: [
      ...new Set(
        packages
          .filter((target) => target.type === "frontend")
          .map((target) => target.name),
      ),
    ],
    knownPackages: workspacePackages ? [...workspacePackages] : [],
  })) {
    add({ check: finding.check, pkg: finding.package, messages: [finding.message] });
  }

  for (const target of packages) {
    const pkgJson = readJson<PackageJson & Record<string, unknown>>(
      path.join(target.dir, "package.json"),
    );
    const exists = (relative: string): boolean =>
      fs.existsSync(path.join(target.dir, relative));

    // 1. Manifest and plugin id.
    if (!manifestsAudited.has(target.dir)) {
      manifestsAudited.add(target.dir);
      const manifestFindings = auditManifest({
        pkg: pkgJson,
        fileExists: exists,
        knownPackages: workspacePackages,
      });
      for (const finding of manifestFindings) {
        add({ check: finding.check, pkg: target.name, messages: [finding.message] });
      }
      // 1b. Host compatibility (`checkstack.engines`) and, for a frontend
      // part, the Module Federation shared singletons.
      for (const finding of [
        ...auditCompatibility({
          pkg: pkgJson,
          hostRelease: readHostRelease({ dir: target.dir }),
        }),
        ...auditOwnership({ pkg: pkgJson }),
        ...auditDuplicateSingletons({ dir: target.dir, pkg: pkgJson }),
        ...auditHostSharedDeps({ pkg: pkgJson }),
        ...auditSharedDeps({
          pkg: pkgJson,
          viteConfig: readViteConfig({ dir: target.dir }),
        }),
      ]) {
        add({ check: finding.check, pkg: target.name, messages: [finding.message] });
      }
      if (target.single) {
        const dirs = {
          common: pluginPartDir({ pkg: pkgJson, part: "common" }),
          backend: pluginPartDir({ pkg: pkgJson, part: "backend" }),
          frontend: pluginPartDir({ pkg: pkgJson, part: "frontend" }),
        };
        for (const finding of auditLayering({
          files: readSourceFiles({ dir: target.dir }),
          dirs,
        })) {
          add({ check: finding.check, pkg: target.name, messages: [finding.message] });
        }
      }
    }
    const entryRelative = target.single
      ? pluginPartEntries({ pkg: pkgJson })[target.type]
      : target.type === "frontend"
        ? "src/index.tsx"
        : "src/index.ts";
    const srcRelative = target.single
      ? pluginPartDir({ pkg: pkgJson, part: target.type })
      : "src";
    const entryFile = path.join(target.dir, entryRelative);
    const entry = await loadModule({ file: entryFile, into: findings, pkg: target.name });
    // A contract package carries no plugin metadata: its plugin id is the one
    // its sibling common package declares.
    if (entry && target.type !== "backend-api") {
      for (const finding of auditPluginId({
        declaredId: pkgJson.checkstack?.pluginId,
        codeIds: pluginIdsInModule({ module: entry }),
      })) {
        add({ check: finding.check, pkg: target.name, messages: [finding.message] });
      }
      for (const pluginId of pluginIdsInModule({ module: entry })) {
        if (idsAudited.has(pluginId)) continue;
        idsAudited.add(pluginId);
        for (const finding of auditThirdPartyId({ packageName: target.name, pluginId })) {
          add({ check: finding.check, pkg: target.name, messages: [finding.message] });
        }
      }
      if (target.type === "common") {
        commonEntries.push(entry);
        const titles = pluginTitlesInModule({ module: entry });
        if (titles.length > 0 && titles.every((title) => !title?.trim())) {
          add({
            check: "metadata",
            pkg: target.name,
            messages: [
              "pluginMetadata has no `title`. Add a sentence-case display name (e.g. \"Health checks\"): capability groups, the role matrix and AI output read it.",
            ],
          });
        }
      }
    }

    // 2. Per-type modules.
    if (target.type === "common") {
      const src = path.join(target.dir, srcRelative);
      const contract = await loadModule({
        file: path.join(src, "rpc-contract.ts"),
        into: findings,
        pkg: target.name,
      });
      if (contract) {
        contractModules.push(contract);
        add({
          check: "procedures",
          pkg: target.name,
          messages: [
            ...auditUpdateDefaults({ module: contract }),
            ...auditTeamScopedDeletes({ module: contract }),
          ],
        });
        const procedures = collectContractProcedures({ module: contract });
        add({
          check: "ai-exposure",
          pkg: target.name,
          messages: auditContractAiExposure({ procedures }).map(
            (gap) => `${gap.procedure}: ${gap.message}`,
          ),
        });
        add({
          check: "api-docs",
          pkg: target.name,
          messages: auditContractDocs({
            procedures: procedures as unknown as ReadonlyMap<string, DocumentableMeta>,
          }).map((gap) => `${gap.procedure}: ${gap.message}`),
        });
        const seen = new WeakSet<object>();
        const lines = new Set<string>();
        for (const exported of Object.values(contract)) {
          for (const { procedure, issue } of auditContractInputBounds({
            contract: exported,
            seen,
          })) {
            lines.add(`${procedure}: ${issue}`);
          }
        }
        add({ check: "input-bounds", pkg: target.name, messages: [...lines] });
      }
      const access = await loadModule({
        file: path.join(src, "access.ts"),
        into: findings,
        pkg: target.name,
      });
      if (access) accessModules.push(access);
      const capabilities = await loadModule({
        file: path.join(src, "capabilities.ts"),
        into: findings,
        pkg: target.name,
      });
      if (capabilities) capabilityModules.push(capabilities);
      const settings = await loadModule({
        file: path.join(src, "settings.ts"),
        into: findings,
        pkg: target.name,
      });
      if (settings) {
        for (const exported of Object.values(settings)) {
          if (isSettingsPageDescriptor(exported)) settingsPages.push(exported);
          else if (isContributedSettingsSection(exported)) {
            settingsContributions.push(exported);
          }
        }
      }
    } else if (target.type === "frontend" && entry) {
      for (const plugin of frontendPluginsIn({ module: entry })) {
        frontendPlugins.push({ pkg: target.name, plugin });
      }
    } else if (target.type === "backend") {
      backendDirs.push(target);
      add({
        check: "migrations",
        pkg: target.name,
        messages: await auditMigrations({ dir: target.dir, sourceDir: srcRelative }),
      });
    }
  }

  // 2b. Dependency direction between the audited packages (and the plugins
  // they depend on), classified by suffix and scope.
  const audited = [...new Set(packages.map((target) => target.dir))]
    .map((dir) => readPackageManifest({ dir }))
    .filter((manifest) => manifest !== undefined);
  findings.push(...auditDependencyDirection({ packages: audited }));

  // 3. Cross-package audits.
  const teamScopableTypes = deriveTeamScopableTypes({ modules: contractModules });
  const plugins = frontendPlugins.map((entry) => entry.plugin);
  const owner = (pluginId: string): string =>
    frontendPlugins.find((entry) => entry.plugin.metadata.pluginId === pluginId)?.pkg ??
    packages[0]?.name ??
    pluginId;
  for (const gap of auditIaPlacement({
    plugins,
    externalRouteIds: externalParentRoutes({
      plugins,
      declared: declaredRouteIds({ modules: commonEntries }),
      commonAudited: commonEntries.length > 0,
    }),
  })) {
    add({
      check: "ia-placement",
      pkg: owner(gap.pluginId),
      messages: [`[${gap.kind}] ${gap.message}`],
    });
  }
  for (const gap of auditManageCapabilities({ plugins, teamScopableTypes })) {
    add({
      check: "manage-capabilities",
      pkg: owner(gap.pluginId),
      messages: [gap.message],
    });
  }
  const settingsOwner = (pluginId: string): string => owner(pluginId);
  for (const gap of auditSettingsCapabilities({
    pages: settingsPages,
    teamScopableTypes,
  })) {
    add({ check: "manage-capabilities", pkg: settingsOwner(gap.pluginId), messages: [gap.message] });
  }
  for (const gap of auditSettingsChangeGates({
    pages: settingsPages,
    contributions: settingsContributions,
  })) {
    add({ check: "settings", pkg: settingsOwner(gap.pluginId), messages: [gap.message] });
  }

  if (capabilityModules.length > 0) {
    const audit = auditCapabilities({
      capabilities: collectCapabilities({ modules: capabilityModules }),
      ruleIds: collectQualifiedRuleIds({
        modules: [...accessModules, ...capabilityModules],
      }),
    });
    const commonName = packages.find((pkg) => pkg.type === "common")?.name ?? packages[0]!.name;
    add({
      check: "capabilities",
      pkg: commonName,
      messages: [
        ...audit.registryIssues.map((issue) => `[${issue.code}] ${issue.message} ${issue.fix}`),
        ...audit.unknownRules.map((id) => `A capability claims the rule "${id}", which no access rule defines.`),
      ],
    });
  }

  // 4. Backend registrations: config schemas described and bounded.
  if (backendDirs.length > 0) {
    try {
      const captured = await captureRegistrations({
        dirs: backendDirs.map((target) => target.dir),
        // Contributions are made in `init`, some in `afterPluginsReady`.
        afterPluginsReady: true,
      });
      add({
        check: "contributions",
        pkg: backendDirs[0]!.name,
        messages: captured.contributionProblems.map(({ message }) => message),
      });
      for (const { pluginId, id, definition } of captured.definitions) {
        const config = (definition as { config?: { schema?: unknown } }).config;
        if (!config?.schema || "dtoSchema" in (definition as object)) continue;
        const pkg =
          backendDirs.find((target) => target.type === "backend")?.name ?? pluginId;
        add({
          check: "config-bounds",
          pkg,
          messages: auditConfigBounds({ schema: config.schema as never }).map(
            (issue) => `${pluginId}.${id}: ${issue}`,
          ),
        });
      }
      // The checks the host runs on every contract before it serves the plugin.
      for (const { pluginId, method, arg } of captured.calls) {
        if (method !== "registerRouter") continue;
        const { contract } = (arg ?? {}) as { contract?: AnyContractRouter };
        if (!contract) continue;
        add({
          check: "contract",
          pkg: backendDirs[0]!.name,
          messages: validatePluginContract({
            pluginId,
            contract,
            registeredRuleIds: new Set(),
            registeredResourceTypes: new Set(captured.resourceTypes[pluginId]),
            auditInputBounds: false,
          })
            // Which rules OTHER plugins register is only known at boot.
            .filter(({ code }) => code !== "CSP401")
            .map(({ message, code }) => `${message} [${code}]`),
        });
      }
    } catch (error) {
      add({
        check: "import",
        pkg: backendDirs[0]!.name,
        messages: [`Could not load the backend plugin to audit its registrations: ${describe(error)}`],
      });
    }
  }

  return { dir: absolute, packages, findings };
}
