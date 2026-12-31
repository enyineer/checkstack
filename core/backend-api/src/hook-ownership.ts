import { parseQualifiedId, type PluginMetadata } from "@checkstack/common";
import { corePluginMetadata, pluginError } from "@checkstack/common/host";

/**
 * Platform hooks a plugin emits about its OWN objects (created, updated,
 * deleted), through `emitResourceLifecycle` and the procedure builder.
 */
const SHARED_PREFIX = `${corePluginMetadata.pluginId}.resource.`;

/**
 * A hook belongs to the plugin its id starts with. Subscribers trust that an
 * event really happened in that plugin, and the id names a queue, so a plugin
 * from outside the platform emits only its own hooks.
 */
export function assertHookEmittable({
  plugin,
  hookId,
}: {
  plugin: Pick<PluginMetadata, "pluginId" | "firstParty">;
  hookId: string;
}): void {
  if (plugin.firstParty !== false) return;
  if (hookId.startsWith(SHARED_PREFIX)) return;
  const owner = parseQualifiedId({ id: hookId })?.pluginId;
  if (owner === plugin.pluginId) return;
  throw pluginError({
    code: "CSP508",
    message: `Plugin '${plugin.pluginId}' cannot emit the hook '${hookId}'${owner ? `, which belongs to '${owner}'` : ""}. Define your own with defineHook({ id: "${plugin.pluginId}.<noun>.<event>" }).`,
  });
}
