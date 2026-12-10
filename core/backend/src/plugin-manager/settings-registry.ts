import type { z } from "zod";
import {
  coreHooks,
  coreServices,
  createSettingsRouter,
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
const definitions = new Map<string, Map<string, SettingsDefinition>>();

/** Implement a definition for one plugin (replaces an earlier registration of the same id). */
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
  const fragment = createSettingsRouter({
    definition,
    getSettings: () => registry.get(coreServices.settings, { pluginId }),
    onChange: options?.onChange,
    afterChange: async ({ redacted }) => {
      const eventBus = await registry.get(coreServices.eventBus, { pluginId });
      await eventBus.emit(coreHooks.configUpdated, {
        pluginId,
        key: definition.id,
        value: redacted,
      });
    },
  });
  const forPlugin = fragments.get(pluginId) ?? new Map();
  forPlugin.set(definition.id, fragment);
  fragments.set(pluginId, forPlugin);
  const defs = definitions.get(pluginId) ?? new Map();
  defs.set(definition.id, definition as unknown as SettingsDefinition);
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
  definition: SettingsDefinition;
}> {
  return [...definitions].flatMap(([pluginId, defs]) =>
    [...defs.values()].map((definition) => ({ pluginId, definition })),
  );
}

/** Forget a plugin's settings (deregistration). */
export function clearPluginSettings({ pluginId }: { pluginId: string }): void {
  fragments.delete(pluginId);
  definitions.delete(pluginId);
}
