import type { PluginSource } from "@checkstack/pluginmanager-common";

/**
 * Build the `PluginSource` a form submits: the installer id as `type` plus the
 * filled fields. Empty strings are dropped (an optional field the user left
 * blank must not be sent as `""`, which fails URL/length validation).
 */
export function buildInstallSource({
  id,
  values,
}: {
  id: string;
  values: Record<string, unknown>;
}): PluginSource {
  const fields = Object.fromEntries(
    Object.entries(values).filter(
      ([, value]) => value !== "" && value !== undefined && value !== null,
    ),
  );
  return { ...fields, type: id };
}
