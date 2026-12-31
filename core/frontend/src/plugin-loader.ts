import { mfRemoteName } from "@checkstack/common/host";
import { FrontendPlugin } from "@checkstack/frontend-api";
import { hostPluginRegistry } from "@checkstack/frontend-api/host";
import { remoteEntryFor } from "@checkstack/frontend-api/host";
import {
  loadRemote,
  registerRemotes,
  registerShared,
} from "@module-federation/runtime";
import { localPlugins } from "./local-plugins";
import { pickPluginExport } from "./plugin-export";
import { createDevEditorShare } from "./dev-editor-share";
import { warnOnSharedVersionMismatch } from "./shared-version-check";

const ensureDevEditorShare = createDevEditorShare({
  isDev: import.meta.env.DEV,
  importEditor: () => import("@checkstack/ui/code-editor"),
  registerShared: (shared) => registerShared(shared),
});

/**
 * Register a runtime plugin as a Module Federation remote (manifest served by
 * the backend at /assets/plugins/<pkg>/@<version>/mf-manifest.json) and load
 * its exposed `./plugin` module. MF's share scope hands the remote the host's
 * React / Router / QueryClient / framework-api instances, and injects the
 * remote's CSS.
 *
 * The entry is the installed version's own URL and the registration is forced:
 * a plugin reinstalled at another version while the page is open replaces the
 * remote MF already holds and loads the new version's files, instead of
 * reusing the old container and the modules the browser cached by URL.
 */
async function loadRemotePluginModule({
  packageName,
  version,
}: {
  packageName: string;
  version?: string;
}): Promise<unknown> {
  await ensureDevEditorShare();
  const name = mfRemoteName({ packageName });
  registerRemotes([{ name, entry: remoteEntryFor({ packageName, version }) }], {
    force: true,
  });
  return loadRemote(`${name}/plugin`);
}

/**
 * Plugin id and version registered by each runtime remote, keyed by package name.
 * The backend signals by PACKAGE name (what the loader resolves), while the
 * registry is keyed by the plugin id the module exports, so unloading needs
 * this mapping. It is per-browser state recorded by this very browser when it
 * loaded the remote, never something another pod must know.
 */
const remotePlugins = new Map<
  string,
  { pluginId: string; version: string | undefined }
>();

/**
 * Registers the module's plugin and returns its id. A bundled plugin is marked
 * first-party; a runtime remote is marked as not first-party (the host sets
 * `metadata.firstParty`, never the plugin), which makes the registry namespace
 * its extension and api ids.
 *
 * @throws when the module exposes no (or an ambiguous) plugin, or the registry
 *   rejects it (duplicate plugin id, duplicate extension id, ...)
 */
function registerFromModule({
  mod,
  label,
  firstParty,
}: {
  mod: unknown;
  label: string;
  firstParty: boolean;
}): string {
  const picked = pickPluginExport({ mod, label });
  const plugin: FrontendPlugin = {
    ...picked,
    metadata: { ...picked.metadata, firstParty },
  };
  console.log(`Registering plugin: ${plugin.metadata.pluginId}`);
  hostPluginRegistry.register(plugin);
  return plugin.metadata.pluginId;
}

/**
 * Register already-resolved local plugin modules synchronously, without any
 * network. Tests pass a resolved module map; the app loads its own through
 * {@link loadLocalPlugins}.
 */
export function registerLocalPlugins(
  modules: Record<string, unknown>,
): void {
  for (const [path, mod] of Object.entries(modules)) {
    try {
      registerFromModule({
        mod,
        label: `local plugin ${path}`,
        firstParty: true,
      });
    } catch (error) {
      console.error(`Failed to load local plugin from ${path}`, error);
    }
  }
}

/**
 * Lazily import and register the bundled local plugins (see
 * `local-plugins.ts`) AFTER first paint. They register reactively against the
 * plugin registry (a `useSyncExternalStore` source in `App.tsx`), so nav
 * entries and routes appear as each plugin's chunk arrives - the shell paints
 * first.
 */
export async function loadLocalPlugins(): Promise<void> {
  const plugins = localPlugins();
  console.log(
    `Loading ${Object.keys(plugins).length} local frontend plugins...`,
  );

  await Promise.all(
    Object.entries(plugins).map(async ([path, { load, firstParty }]) => {
      try {
        registerFromModule({
          mod: await load(),
          label: `local plugin ${path}`,
          firstParty,
        });
      } catch (error) {
        console.error(`Failed to load local plugin from ${path}`, error);
      }
    }),
  );
}

/**
 * Load the runtime (installed) plugins as Module Federation remotes so they
 * share the host's singletons.
 *
 * The enabled list comes from the server-inlined bootstrap when available
 * (`main.tsx` passes `boot.enabledPlugins`), avoiding a `/api/plugins` round
 * trip; when omitted (a Vite dev server, no inlined blob) it is fetched. Runs
 * AFTER the first render — remotes register reactively against the plugin
 * registry (a `useSyncExternalStore` source in `App.tsx`), so their routes and
 * nav entries appear without blocking first paint.
 */
export async function loadRemotePlugins({
  enabledPlugins,
}: {
  enabledPlugins?: EnabledPlugin[];
} = {}): Promise<void> {
  // An address nobody registered may belong to one of these plugins, so the
  // settings area waits for them before it calls an address wrong.
  hostPluginRegistry.setLoading(true);
  try {
    await loadAndRegisterRemotes({ enabledPlugins });
  } finally {
    hostPluginRegistry.setLoading(false);
  }
}

interface EnabledPlugin {
  name: string;
  path: string;
  version?: string;
}

/** The plugins the server runs, or `undefined` when it did not answer. */
async function fetchEnabledPlugins(): Promise<EnabledPlugin[] | undefined> {
  try {
    const response = await fetch("/api/plugins");
    if (response.ok) return (await response.json()) as EnabledPlugin[];
    console.error("Failed to fetch enabled plugins:", response.statusText);
  } catch (error) {
    console.error("Failed to fetch enabled plugins:", error);
  }
  return undefined;
}

/**
 * Bring the loaded plugins in line with the server's list, after a time in
 * which this browser could not hear about installed and removed plugins.
 */
export async function syncRemotePlugins(): Promise<void> {
  // The first load is still running, and reads the same list.
  if (hostPluginRegistry.isLoading()) return;
  const list = await fetchEnabledPlugins();
  if (!list) return;
  const enabled = new Set(list.map((plugin) => plugin.name));
  for (const packageName of remotePlugins.keys()) {
    if (!enabled.has(packageName)) unloadPlugin({ packageName });
  }
  for (const { name, version } of list) {
    try {
      await loadSinglePlugin({ packageName: name, version });
    } catch {
      // Logged by the loader. The other plugins still load.
    }
  }
}

async function loadAndRegisterRemotes({
  enabledPlugins,
}: {
  enabledPlugins?: EnabledPlugin[];
}): Promise<void> {
  const list = enabledPlugins ?? (await fetchEnabledPlugins());
  if (!list) return;

  // Fetch every remote's module in PARALLEL (boot latency must not grow with
  // the number of installed plugins), then register them in the list's order so
  // the result never depends on which download finished first.
  const unique = [
    ...new Map(list.map((plugin) => [plugin.name, plugin])).values(),
  ];
  const modules = await Promise.all(
    unique.map(async (plugin) => {
      console.log(`Loading remote plugin: ${plugin.name}`);
      try {
        return {
          plugin,
          mod: await loadRemotePluginModule({
            packageName: plugin.name,
            version: plugin.version,
          }),
        };
      } catch (error) {
        console.error(`Failed to load remote plugin ${plugin.name}:`, error);
        return;
      }
    }),
  );
  for (const loaded of modules) {
    if (!loaded) continue;
    const { plugin, mod } = loaded;
    try {
      const pluginId = registerFromModule({
        mod,
        label: `remote plugin ${plugin.name}`,
        firstParty: false,
      });
      remotePlugins.set(plugin.name, { pluginId, version: plugin.version });
      // Fire and forget: diagnostics must not delay the next plugin.
      void warnOnSharedVersionMismatch({ packageName: plugin.name, pluginId });
    } catch (error) {
      // Loud, and per plugin: a plugin the registry rejects (a duplicate plugin
      // id, a clashing extension id, ...) never loads, the others do.
      console.error(`Rejected remote plugin ${plugin.name}:`, error);
    }
  }
}

/**
 * Load a single runtime plugin (installed or upgraded while the page is open).
 *
 * The version that is loaded keeps working until the new one's files are here,
 * and comes back when the new one cannot be registered, as on the server.
 *
 * @param packageName - The plugin's npm package name, matching the
 *   /assets/plugins/<packageName>/ path the backend serves.
 * @param version - The installed version; the remote is loaded from that
 *   version's own URLs.
 */
export async function loadSinglePlugin({
  packageName,
  version,
}: {
  packageName: string;
  version?: string;
}): Promise<void> {
  const loaded = remotePlugins.get(packageName);
  if (loaded && loaded.version === version) return;
  console.log(`Loading single plugin: ${packageName}`);
  try {
    const mod = await loadRemotePluginModule({ packageName, version });
    const replaced =
      loaded &&
      hostPluginRegistry
        .getPlugins()
        .find((plugin) => plugin.metadata.pluginId === loaded.pluginId);
    if (loaded) hostPluginRegistry.unregister(loaded.pluginId);
    let pluginId: string;
    try {
      pluginId = registerFromModule({ mod, label: packageName, firstParty: false });
    } catch (error) {
      if (replaced) hostPluginRegistry.register(replaced);
      throw error;
    }
    remotePlugins.set(packageName, { pluginId, version });
    void warnOnSharedVersionMismatch({ packageName, pluginId });
  } catch (error) {
    console.error(`Failed to load plugin ${packageName}:`, error);
    throw error;
  }
}

/**
 * Unload a plugin at runtime (for dynamic deregistration). Removes it from the
 * registry so its routes/slots stop rendering. The MF remote stays registered
 * until a reinstall replaces it (see `loadRemotePluginModule`).
 *
 * @param packageName - The plugin's npm package name, as sent by the backend.
 *   Resolved to the frontend plugin id this browser registered when it loaded
 *   the remote. A package this browser never loaded is a no-op.
 */
export function unloadPlugin({ packageName }: { packageName: string }): void {
  const pluginId = remotePlugins.get(packageName)?.pluginId;
  if (!pluginId) {
    console.log(`Nothing to unload for package: ${packageName}`);
    return;
  }
  console.log(`Unloading plugin: ${pluginId} (${packageName})`);
  hostPluginRegistry.unregister(pluginId);
  remotePlugins.delete(packageName);
}
