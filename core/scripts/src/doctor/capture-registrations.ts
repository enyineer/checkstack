import { existsSync, readdirSync, readFileSync } from "node:fs";
import path from "node:path";
import type { BackendPlugin } from "@checkstack/backend-api";
import { extractErrorMessage } from "@checkstack/common";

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

const REGISTRATION_METHOD = /^(register\w*|add\w*|contribute|defineEntity)$/;
/** The property that carries a definition's id, in order of preference. */
const ID_KEYS = ["id", "qualifiedId", "dataSourceId", "widgetId"] as const;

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
  /** Plugins whose init threw inside the harness (message only). */
  initFailures: Record<string, string>;
}

type Recorder = (args: { method: string; arg: unknown }) => void;

function deepProxy({
  record,
  name = "",
  settled = false,
}: { record?: Recorder; name?: string; settled?: boolean } = {}): unknown {
  return new Proxy(function () {}, {
    get(_target, prop) {
      if (typeof prop === "symbol") return;
      if (prop === "then") {
        // Awaiting (or `.then`-ing) a proxy yields a settled proxy, which is
        // not thenable itself, so `await` never loops.
        if (settled) return;
        return (resolve?: (value: unknown) => void) => {
          if (typeof resolve === "function") {
            resolve(deepProxy({ record, settled: true }));
          }
          return deepProxy({ record });
        };
      }
      return deepProxy({ record, name: prop });
    },
    apply(_target, _this, args: unknown[]) {
      if (record && REGISTRATION_METHOD.test(name)) {
        record({ method: name, arg: args[0] });
      }
      return deepProxy({ record });
    },
  });
}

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
      if (pkg.checkstack?.type === "backend" && entry !== "backend") {
        dirs.push(path.join(groupDir, entry));
      }
    }
  }
  return dirs.toSorted();
}

function definitionIdOf({ arg }: { arg: unknown }): string | undefined {
  if (typeof arg !== "object" || arg === null) return undefined;
  const record = arg as Record<string, unknown>;
  for (const key of ID_KEYS) {
    const value = record[key];
    if (typeof value === "string") return value;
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

/**
 * Record what the backend plugins register. `root` scans a monorepo checkout
 * (`core/*` and `plugins/*`); `dirs` names backend package directories
 * directly (a plugin author's own workspace).
 */
export async function captureRegistrations(
  args: { root: string } | { dirs: readonly string[] },
): Promise<CapturedRegistrations> {
  const result: CapturedRegistrations = {
    ids: {},
    versions: {},
    namespaces: {},
    definitions: [],
    calls: [],
    initFailures: {},
  };
  // A few plugins read required environment variables at init.
  process.env.BASE_URL ??= "http://localhost:3000";
  process.env.BETTER_AUTH_SECRET ??= "registry-capture-secret-not-used-0123456789";

  const dirs =
    "dirs" in args ? args.dirs : listBackendPackages({ root: args.root });
  for (const dir of dirs) {
    if (process.env.CAPTURE_TRACE) console.error(`loading ${dir}`);
    const module = (await import(path.join(dir, "src", "index.ts"))) as {
      default?: BackendPlugin;
    };
    const plugin = module.default;
    if (!plugin || typeof plugin.register !== "function") continue;
    const pluginId = plugin.metadata.pluginId;

    const ids = new Set<string>();
    const versions: Record<string, number> = {};
    const namespaces: Record<string, string> = {};
    // eslint-disable-next-line unicorn/consistent-function-scoping -- closes over the per-plugin accumulators
    const record: Recorder = ({ method, arg }) => {
      result.calls.push({ pluginId, method, arg });
      const id = definitionIdOf({ arg });
      // An entity declares the triggers it drives: they register as triggers
      // whatever the API that carried them.
      if (method === "defineEntity") {
        const declared = (arg as { triggers?: unknown })?.triggers;
        // Triggers are declared as a list of `defineEntityTrigger` specs
        // (or, historically, a record keyed by trigger id).
        const entries: Array<[string, unknown]> = Array.isArray(declared)
          ? declared.map((spec: { id: string }) => [spec.id, spec])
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
    }> = [];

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
            return () => deepProxy({ record });
          }
          if (prop === "registerExtensionPoint") return () => {};
          if (prop === "then" || typeof prop === "symbol") return;
          return deepProxy();
        },
      },
    ) as Parameters<BackendPlugin["register"]>[0];

    plugin.register(env);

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
      try {
        await Promise.race([
          entry.init(resolved),
          new Promise((_resolve, reject) =>
            setTimeout(() => reject(new Error("init timed out")), 3000),
          ),
        ]);
      } catch (error) {
        result.initFailures[pluginId] = extractErrorMessage(error);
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
