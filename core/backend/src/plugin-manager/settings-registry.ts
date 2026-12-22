import { pluginError } from "@checkstack/common";
import { createSettingsRouter } from "@checkstack/backend-api/host";
import type { z } from "zod";
import {
  coreHooks,
  coreServices,
  type RegisterSettingsOptions,
} from "@checkstack/backend-api";
import type { SettingsDefinition } from "@checkstack/common";
import type { ServiceRegistry } from "../services/service-registry";

/**
 * Router fragments emitted by `env.registerSettings`, per plugin. The host
 * merges them into the plugin's router when it registers it (the plugin's own
 * router omits the procedures `defineSettings` emitted), so the settings
 * procedures are served, access-checked and documented like any other.
 */
const fragments = new Map<string, Map<string, Record<string, unknown>>>();
/**
 * The schema-independent part of a registered definition: what a listing of
 * the instance's settings needs. Keeping only these fields lets any
 * `defineSettings` result be stored without casting its generics away.
 */
export type RegisteredSettings = Pick<
  SettingsDefinition,
  "kind" | "id" | "version" | "updateMode"
>;

const definitions = new Map<string, Map<string, RegisteredSettings>>();
/** Plugins whose router the host already assembled (settings can no longer join it). */
const routed = new Set<string>();

/** Called when the host merges a plugin's router; later `registerSettings` calls fail loudly. */
export function markPluginRouted({ pluginId }: { pluginId: string }): void {
  routed.add(pluginId);
}

/** Implement a definition for one plugin. Registering the same id twice throws. */
export function registerPluginSettings<
  T extends z.ZodObject,
  TGet extends string,
  TUpdate extends string,
>({
  pluginId,
  registry,
  definition,
  options,
}: {
  pluginId: string;
  registry: ServiceRegistry;
  definition: SettingsDefinition<T, TGet, TUpdate>;
  options?: RegisterSettingsOptions<T>;
}): void {
  if (routed.has(pluginId)) {
    throw pluginError({ code: "CSP501", message: `Plugin '${pluginId}' called env.registerSettings('${definition.id}') after registering its router. ` +
        "Register settings BEFORE rpc.registerRouter so the host can serve their procedures." });
  }
  if (definitions.get(pluginId)?.has(definition.id)) {
    throw pluginError({ code: "CSP502", message: `Duplicate settings "${definition.id}": plugin '${pluginId}' registered it twice.` });
  }
  const fragment = createSettingsRouter({
    definition,
    getSettings: () => registry.get(coreServices.settings, { pluginId }),
    onChange: options?.onChange,
    beforeChange: options?.beforeChange,
    afterChange: async ({ redacted }) => {
      const eventBus = await registry.get(coreServices.eventBus, { pluginId });
      await eventBus.emit({
        hook: coreHooks.configUpdated,
        payload: {
          pluginId,
          key: definition.id,
          value: redacted,
        },
      });
    },
  });
  const forPlugin = fragments.get(pluginId) ?? new Map();
  forPlugin.set(definition.id, fragment);
  fragments.set(pluginId, forPlugin);
  const defs = definitions.get(pluginId) ?? new Map<string, RegisteredSettings>();
  const registered: RegisteredSettings = {
    kind: definition.kind,
    id: definition.id,
    version: definition.version,
    updateMode: definition.updateMode,
  };
  defs.set(definition.id, registered);
  definitions.set(pluginId, defs);
}

/** The settings procedures to merge into `pluginId`'s router. */
export function settingsRouterFor({
  pluginId,
}: {
  pluginId: string;
}): Record<string, unknown> {
  const merged: Record<string, unknown> = {};
  for (const fragment of fragments.get(pluginId)?.values() ?? []) {
    Object.assign(merged, fragment);
  }
  return merged;
}

/** Every settings definition registered on this instance, by plugin. */
export function listRegisteredSettings(): Array<{
  pluginId: string;
  definition: RegisteredSettings;
}> {
  return [...definitions].flatMap(([pluginId, defs]) =>
    [...defs.values()].map((definition) => ({ pluginId, definition })),
  );
}

/** Forget a plugin's settings (deregistration). */
export function clearPluginSettings({ pluginId }: { pluginId: string }): void {
  fragments.delete(pluginId);
  definitions.delete(pluginId);
  routed.delete(pluginId);
}
