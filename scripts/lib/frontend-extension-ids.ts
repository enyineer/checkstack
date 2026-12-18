/**
 * Every extension id a frontend plugin registers, keyed by plugin and slot.
 * Extension ids are persisted in places (dismissed tips, dashboard widget
 * layouts, remembered home views, tour progress), so they must never change by
 * accident; `frontend-extension-ids.test.ts` compares this snapshot with the
 * committed fixture.
 */
import path from "node:path";
import { loadFrontendPlugins } from "./load-frontend-plugins.ts";
import type { FrontendPlugin } from "../../core/frontend-api/src/plugin.ts";

export type ExtensionIdSnapshot = Record<string, Record<string, string[]>>;

export const EXTENSION_IDS_FIXTURE = "scripts/fixtures/frontend-extension-ids.json";

async function loadAllPlugins(): Promise<FrontendPlugin[]> {
  const { plugins, errors } = await loadFrontendPlugins();
  if (errors.length > 0) {
    throw new Error(`Could not import plugins: ${errors.join("; ")}`);
  }
  // A plugin that owns a status-page widget also ships a second, LEAN public
  // plugin (`src/public-plugin.tsx`, built as the public Module Federation
  // remote) carrying the same renderer extensions.
  const publicPlugins: FrontendPlugin[] = [];
  const entries = [
    ...new Bun.Glob("core/*-frontend/src/public-plugin.tsx").scanSync({
      cwd: path.join(import.meta.dir, "../.."),
    }),
  ].toSorted();
  for (const entry of entries) {
    const mod = (await import(path.join(import.meta.dir, "../..", entry))) as Record<
      string,
      unknown
    >;
    const found = Object.values(mod).find(
      (v): v is FrontendPlugin =>
        typeof v === "object" &&
        v !== null &&
        "metadata" in v &&
        typeof (v as FrontendPlugin).metadata?.pluginId === "string",
    );
    if (found) publicPlugins.push(found);
  }
  return [...plugins, ...publicPlugins];
}

export async function snapshotExtensionIds(): Promise<ExtensionIdSnapshot> {
  const snapshot: ExtensionIdSnapshot = {};
  for (const plugin of await loadAllPlugins()) {
    const bySlot: Record<string, string[]> = {};
    for (const extension of plugin.extensions ?? []) {
      (bySlot[extension.slot.id] ??= []).push(extension.id);
    }
    const key =
      plugin.metadata.pluginId in snapshot
        ? `${plugin.metadata.pluginId}#public`
        : plugin.metadata.pluginId;
    snapshot[key] = Object.fromEntries(
      Object.entries(bySlot)
        .toSorted(([a], [b]) => a.localeCompare(b))
        .map(([slot, ids]) => [slot, ids.toSorted()]),
    );
  }
  return Object.fromEntries(
    Object.entries(snapshot).toSorted(([a], [b]) => a.localeCompare(b)),
  );
}

if (import.meta.main) {
  await Bun.write(
    EXTENSION_IDS_FIXTURE,
    `${JSON.stringify(await snapshotExtensionIds(), undefined, 2)}\n`,
  );
  console.log(`wrote ${EXTENSION_IDS_FIXTURE}`);
}
