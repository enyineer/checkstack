import { resetSandboxPolicyProvider } from "@checkstack/backend-api/host";
import { existsSync, readdirSync, readFileSync } from "node:fs";
import path from "node:path";
import { type BackendPlugin, type ExtensionPoint } from "@checkstack/backend-api";
import { checkContribution } from "@checkstack/backend-api/host";
import {
  createRecordingProxy as deepProxy,
  type RegistrationRecorder,
} from "@checkstack/backend-api/host/recording-proxy";
import { extractErrorMessage, type PluginMetadata } from "@checkstack/common";
import {
  PLUGIN_PART_SOURCES,
  backendEntryFile,
  isFirstPartyPackage,
} from "@checkstack/common/host";

/**
 * Loads every backend plugin in the repo against a RECORDING environment and
 * reports the ids and config versions of everything it contributes to a
 * registry (`register*`, `add*`, `contribute`), whatever the API that carried
 * them. Used by `registry-id-stability.test.ts`: registered ids are PERSISTED
 * (stored rows name them), so the set must survive any API refactor.
 *
 * The environment never runs real code: every service, database and extension
 * point is a permissive proxy that records the calls made on it. A plugin's
 * `init` that dereferences something a proxy cannot give it (iterating a
 * service result, say) stops there; the harness reports those so a baseline
 * that missed registrations is visible.
 */

/** The property that carries a definition's id, in order of preference. */
const ID_KEYS = ["id", "qualifiedId"] as const;

export interface CapturedRegistrations {
  /** pluginId -> sorted unique ids contributed. */
  ids: Record<string, string[]>;
  /** pluginId -> "id" -> config version, for definitions that carry one. */
  versions: Record<string, Record<string, number>>;
  /** pluginId -> "id" -> explicit `idNamespace` override, when a definition sets one. */
  namespaces: Record<string, Record<string, string>>;
  /** Every definition object a plugin handed to a registration call. */
  definitions: Array<{ pluginId: string; id: string; definition: unknown }>;
  /**
   * Every registration call with its method name, whatever the definition
   * carries as an id (GitOps kinds carry `kind`, entities carry `kind`).
   */
  calls: Array<{ pluginId: string; method: string; arg: unknown }>;
  /**
   * Calls on an extension point handle that break what the point declares
   * (`createExtensionPoint({ contributions })`): the message of each.
   */
  contributionProblems: Array<{ pluginId: string; message: string }>;
  /** pluginId -> the types it registered with `env.registerResource`. */
  resourceTypes: Record<string, string[]>;
  /** Qualified ids of the rules registered on their own or with a resource (a router registers its contract's rules itself). */
  accessRules: string[];
  /** Plugins whose init threw inside the harness (message only). */
  initFailures: Record<string, string>;
}

type Recorder = RegistrationRecorder;

export function listBackendPackages({ root }: { root: string }): string[] {
  const dirs: string[] = [];
  for (const group of ["core", "plugins"]) {
    const groupDir = path.join(root, group);
    if (!existsSync(groupDir)) continue;
    for (const entry of readdirSync(groupDir)) {
      const pkgPath = path.join(groupDir, entry, "package.json");
      if (!existsSync(pkgPath)) continue;
      const pkg = JSON.parse(readFileSync(pkgPath, "utf8")) as {
        checkstack?: { type?: string };
      };
      // `core/backend` is the host itself (importing it starts the server).
      if (
        (pkg.checkstack?.type === "backend" ||
          pkg.checkstack?.type === "plugin") &&
        entry !== "backend"
      ) {
        dirs.push(path.join(groupDir, entry));
      }
    }
  }
  return dirs.toSorted();
}

/** The source file of a package's backend part: `src/backend/index.ts` for a single-package plugin, `src/index.ts` otherwise. */
function backendSourceFile({ dir }: { dir: string }): string {
  const pkgPath = path.join(dir, "package.json");
  const pkg = existsSync(pkgPath)
    ? (JSON.parse(readFileSync(pkgPath, "utf8")) as Record<string, unknown>)
    : {};
  const type = (pkg.checkstack as { type?: string } | undefined)?.type;
  return type === "plugin"
    ? path.join(dir, backendEntryFile({ pkg }) ?? PLUGIN_PART_SOURCES.backend)
    : path.join(dir, "src", "index.ts");
}

/**
 * Object-arg extension points wrap the definition next to its callbacks
 * (`register({ source, ... })`, `register({ linkType, onProblemEvent })`): the
 * id lives one level down under these keys.
 */
const WRAPPER_KEYS = ["source", "linkType"] as const;

function definitionIdOf({ arg }: { arg: unknown }): string | undefined {
  if (typeof arg !== "object" || arg === null) return undefined;
  const record = arg as Record<string, unknown>;
  for (const key of ID_KEYS) {
    const value = record[key];
    if (typeof value === "string") return value;
  }
  for (const key of WRAPPER_KEYS) {
    const wrapped = record[key];
    if (typeof wrapped === "object" && wrapped !== null) {
      const nested = definitionIdOf({ arg: wrapped });
      if (nested !== undefined) return nested;
    }
  }
  return undefined;
}

function versionOf({ arg }: { arg: unknown }): number | undefined {
  if (typeof arg !== "object" || arg === null) return undefined;
  const config = (arg as Record<string, unknown>).config;
  if (typeof config !== "object" || config === null) return undefined;
  const version = (config as Record<string, unknown>).version;
  return typeof version === "number" ? version : undefined;
}

/** A recording handle that also checks each call against what the point declares. */
function checkedHandle({
  ref,
  recorder,
  plugin,
  packageName,
  seen,
  onProblem,
}: {
  ref: ExtensionPoint<unknown>;
  recorder: unknown;
  plugin: PluginMetadata;
  packageName: string;
  /** The ids the plugin contributed so far. */
  seen: Set<string>;
  onProblem: (message: string) => void;
}): unknown {
  return new Proxy(recorder as object, {
    get: (target, method) => {
      const call = Reflect.get(target, method) as unknown;
      if (typeof method === "symbol" || typeof call !== "function") return call;
      return (...args: unknown[]) => {
        try {
          checkContribution({
            point: ref,
            method,
            definition: args[0],
            plugin,
            firstParty: isFirstPartyPackage({ name: packageName }),
            seen,
          });
        } catch (error) {
          onProblem(extractErrorMessage(error));
        }
        return (call as (...a: unknown[]) => unknown)(...args);
      };
    },
  });
}

/** Reject when `promise` does not settle within 3 seconds. */
function withTimeout<T>({
  promise,
  label,
}: {
  promise: Promise<T>;
  label: string;
}): Promise<T> {
  return Promise.race([
    promise,
    new Promise<never>((_resolve, reject) =>
      setTimeout(() => reject(new Error(`${label} timed out`)), 3000),
    ),
  ]);
}

const toLocalId = ({ pluginId, id }: { pluginId: string; id: string }): string =>
  id.startsWith(`${pluginId}.`) ? id.slice(pluginId.length + 1) : id;

/**
 * Record what the backend plugins register. `root` scans a monorepo checkout
 * (`core/*` and `plugins/*`); `dirs` names backend package directories
 * directly (a plugin author's own workspace).
 *
 * `afterPluginsReady: true` also runs each init's `afterPluginsReady` hook
 * against the same recording environment, so registrations made there (most
 * plugins wire their automation actions in it) are recorded too. It is opt-in
 * because the persisted-id baselines were recorded without it.
 */
export async function captureRegistrations(
  args: ({ root: string } | { dirs: readonly string[] }) & {
    afterPluginsReady?: boolean;
  },
): Promise<CapturedRegistrations> {
  try {
    return await captureRegistrationsUnguarded(args);
  } finally {
    // Plugin inits run for real against proxies, so an init that installs
    // PROCESS-WIDE state leaves it behind in the host process. The script
    // packages init registers the global sandbox policy provider, backed by a
    // recording proxy; in a shared test process that provider would make every
    // later script run (automation `testScript`, ...) read a proxy as its
    // policy and fail. Put back the no-provider baseline.
    resetSandboxPolicyProvider();
  }
}

async function captureRegistrationsUnguarded(
  args: ({ root: string } | { dirs: readonly string[] }) & {
    afterPluginsReady?: boolean;
  },
): Promise<CapturedRegistrations> {
  const result: CapturedRegistrations = {
    ids: {},
    versions: {},
    namespaces: {},
    definitions: [],
    calls: [],
    contributionProblems: [],
    resourceTypes: {},
    accessRules: [],
    initFailures: {},
  };
  // A few plugins read required environment variables at init.
  process.env.BASE_URL ??= "http://localhost:3000";
  process.env.BETTER_AUTH_SECRET ??= "registry-capture-secret-not-used-0123456789";

  const dirs =
    "dirs" in args ? args.dirs : listBackendPackages({ root: args.root });
  for (const dir of dirs) {
    if (process.env.CAPTURE_TRACE) console.error(`loading ${dir}`);
    const module = (await import(backendSourceFile({ dir }))) as {
      default?: BackendPlugin;
    };
    const plugin = module.default;
    if (!plugin || typeof plugin.register !== "function") continue;
    const pluginId = plugin.metadata.pluginId;
    const packageName = (
      JSON.parse(readFileSync(path.join(dir, "package.json"), "utf8")) as { name: string }
    ).name;

    const ids = new Set<string>();
    const versions: Record<string, number> = {};
    const namespaces: Record<string, string> = {};
    // eslint-disable-next-line unicorn/consistent-function-scoping -- closes over the per-plugin accumulators
    const record: Recorder = ({ method, arg }) => {
      result.calls.push({ pluginId, method, arg });
      const given = definitionIdOf({ arg });
      // The local id and the plugin's own full id are the same id to the host.
      const id = given === undefined ? undefined : toLocalId({ pluginId, id: given });
      // An entity declares the triggers it drives: they register as triggers
      // whatever the API that carried them.
      if (method === "defineEntity") {
        const declared = (arg as { triggers?: unknown })?.triggers;
        // Triggers are declared as a list of `defineEntityTrigger` specs
        // (or, historically, a record keyed by trigger id).
        const entries: Array<[string, unknown]> = Array.isArray(declared)
          ? declared.map((spec: { id: string }) => [toLocalId({ pluginId, id: spec.id }), spec])
          : declared && typeof declared === "object"
            ? Object.entries(declared)
            : [];
        for (const [triggerId, definition] of entries) {
          ids.add(triggerId);
          result.definitions.push({ pluginId, id: triggerId, definition });
        }
        return;
      }
      if (id === undefined) return;
      ids.add(id);
      result.definitions.push({ pluginId, id, definition: arg });
      const namespace = (arg as Record<string, unknown>).idNamespace;
      if (typeof namespace === "string") namespaces[id] = namespace;
      const version = versionOf({ arg });
      if (version !== undefined) versions[id] = version;
    };

    const inits: Array<{
      deps: Record<string, unknown>;
      clients?: Record<string, unknown>;
      schema?: unknown;
      init: (deps: Record<string, unknown>) => Promise<unknown>;
      afterPluginsReady?: (deps: Record<string, unknown>) => Promise<unknown>;
    }> = [];

    const contributed = new Set<string>();

    let registering = true;
    const env = new Proxy(
      {},
      {
        get(_t, prop) {
          if (prop === "registerInit") {
            return (args: (typeof inits)[number]) => {
              inits.push(args);
            };
          }
          if (prop === "getExtensionPoint") {
            return (ref: ExtensionPoint<unknown> | undefined) => {
              // Mirror the plugin loader: register() only declares, so a
              // contribution made there would fail at boot. Fail here too.
              if (registering) {
                throw new Error(
                  `Plugin ${pluginId} called env.getExtensionPoint('${ref?.id ?? "?"}') from register(); contribute from init.`,
                );
              }
              const recorder = deepProxy({ record });
              if (!ref) return recorder;
              return checkedHandle({
                ref,
                recorder,
                plugin: plugin.metadata,
                packageName,
                seen: contributed,
                onProblem: (message) =>
                  result.contributionProblems.push({ pluginId, message }),
              });
            };
          }
          if (prop === "registerAccessRules") {
            return (rules: readonly { qualifiedId: string }[]) => {
              for (const rule of rules) result.accessRules.push(rule.qualifiedId);
            };
          }
          if (prop === "registerExtensionPoint") return () => {};
          if (prop === "registerResource") {
            return ({
              resource,
            }: {
              resource?: { type?: string; allRules?: readonly { qualifiedId: string }[] };
            }) => {
              for (const rule of resource?.allRules ?? []) result.accessRules.push(rule.qualifiedId);
              if (typeof resource?.type === "string") {
                (result.resourceTypes[pluginId] ??= []).push(resource.type);
              }
              return deepProxy({ record });
            };
          }
          if (prop === "then" || typeof prop === "symbol") return;
          return deepProxy();
        },
      },
    ) as Parameters<BackendPlugin["register"]>[0];

    await plugin.register(env);
    registering = false;

    for (const entry of inits) {
      const resolved: Record<string, unknown> = {};
      for (const key of Object.keys(entry.deps)) {
        resolved[key] = deepProxy({ record });
      }
      if (entry.schema) resolved.database = deepProxy({ record });
      if (entry.clients) {
        const clients: Record<string, unknown> = {};
        for (const key of Object.keys(entry.clients)) {
          clients[key] = deepProxy({ record });
        }
        resolved.clients = clients;
      }
      let initResult: unknown;
      try {
        initResult = await withTimeout({ promise: entry.init(resolved), label: "init" });
      } catch (error) {
        result.initFailures[pluginId] = extractErrorMessage(error);
      }
      if (args.afterPluginsReady && entry.afterPluginsReady) {
        try {
          await withTimeout({
            promise: entry.afterPluginsReady(
              // afterPluginsReady also receives platform helpers (`onHook`,
              // `emitHook`, ...): any key the init did not declare is a proxy.
              new Proxy(
                {
                  ...resolved,
                  initResult: initResult ?? deepProxy({ record }),
                } as Record<string | symbol, unknown>,
                {
                  get: (target, prop) =>
                    prop in target ? target[prop] : deepProxy({ record }),
                },
              ),
            ),
            label: "afterPluginsReady",
          });
        } catch (error) {
          result.initFailures[`${pluginId}:afterPluginsReady`] =
            extractErrorMessage(error);
        }
      }
    }

    result.ids[pluginId] = [...ids].toSorted();
    if (Object.keys(versions).length > 0) result.versions[pluginId] = versions;
    if (Object.keys(namespaces).length > 0) {
      result.namespaces[pluginId] = namespaces;
    }
  }
  return result;
}
