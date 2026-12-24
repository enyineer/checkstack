import { mfRemoteName } from "@checkstack/common/host";
import { type FrontendPlugin } from "@checkstack/frontend-api";
import { hostPluginRegistry } from "@checkstack/frontend-api/host";
import { remoteEntryFor } from "@checkstack/frontend-api/host";
import type { RendererRemote } from "@checkstack/status-page-common";
import { loadRemote, registerRemotes } from "@module-federation/runtime";

// Deliberately a separate, lighter narrower than plugin-loader's
// `isFrontendPlugin`: importing plugin-loader here would pull its eager
// `import.meta.glob` of every local plugin into the public bundle and defeat the
// admin/public code split. The source is the operator's own trusted plugin.
function asFrontendPlugin(mod: unknown): FrontendPlugin | undefined {
  if (typeof mod !== "object" || mod === null) return undefined;
  const candidate =
    "default" in mod ? (mod as { default: unknown }).default : mod;
  if (
    typeof candidate === "object" &&
    candidate !== null &&
    "metadata" in candidate
  ) {
    return candidate as FrontendPlugin;
  }
  return undefined;
}

/**
 * One load per package. The promise is kept, not just the name: a second caller
 * has to wait for a load that is still running.
 */
const loads = new Map<string, Promise<void>>();
/** Packages whose last load failed: the runtime has to forget them first. */
const failed = new Set<string>();

async function loadRemotePlugin({ packageName }: RendererRemote): Promise<void> {
  const name = mfRemoteName({ packageName });
  registerRemotes([{ name, entry: remoteEntryFor({ packageName }) }], {
    force: failed.delete(packageName),
  });
  const plugin = asFrontendPlugin(await loadRemote(`${name}/plugin`));
  if (!plugin) throw new Error(`${packageName} exposes no plugin`);
  hostPluginRegistry.register(plugin);
}

/**
 * Load the renderer remotes a published page needs and register each into the
 * plugin registry, so `useStatusWidgetRenderers` picks up their contributed
 * renderers. Used ONLY by the minimal public bundle, which loads
 * no plugins otherwise. Each package loads at most once; a failure is swallowed
 * per-remote (its blocks say that they are not available) so one broken remote cannot break
 * the page.
 *
 * SECURITY: the set of remotes comes entirely from the published page's widget
 * types (operator-controlled), never from visitor input. The loaded code is the
 * operator's own installed plugin (trusted, exactly as in the admin app), its
 * renderers are pure prop-only components, and the ONLY data endpoint reachable
 * on this locked-down origin is the public status read - so a loaded remote
 * cannot reach any other data even if it tried.
 */
export async function loadRendererRemotes(
  remotes: RendererRemote[],
): Promise<void> {
  await Promise.all(
    remotes.map(async (remote) => {
      const { packageName } = remote;
      const load = loads.get(packageName) ?? loadRemotePlugin(remote);
      loads.set(packageName, load);
      try {
        await load;
      } catch (error) {
        failed.add(packageName);
        loads.delete(packageName); // the next read of the page tries again
        console.error(
          `Failed to load status-page renderer remote ${packageName}`,
          error,
        );
      }
    }),
  );
}
