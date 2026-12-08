import type { InstalledPlugin } from "@checkstack/pluginmanager-common";

/**
 * Classify an installed plugin by where it comes from, with the existing
 * user-visible label ("runtime" / "core"). This is a KIND, not a health
 * state, so the badge renders the word alone (Porcelain neutral, no glyph).
 * Pure logic so it can be unit tested.
 */
export function presentPluginStatus({
  isUninstallable,
}: {
  isUninstallable: boolean;
}): { label: "runtime" | "core" } {
  return isUninstallable ? { label: "runtime" } : { label: "core" };
}

/**
 * Resolve the user-visible source label for a plugin. Runtime plugins carry a
 * source type (npm / github / tarball); bundled plugins report "monorepo".
 * Label text is unchanged from the prior implementation.
 */
export function presentPluginSource({
  source,
}: {
  source: InstalledPlugin["source"];
}): string {
  return source ? source.type : "monorepo";
}
