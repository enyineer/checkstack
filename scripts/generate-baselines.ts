#!/usr/bin/env bun
/**
 * Adds what is NEW to the records of persisted ids: access rules and resource
 * types, frontend extension ids, route ids and paths, connector config shapes.
 *
 * Databases, role grants, bookmarks and stored configs name these, so a recorded
 * entry never changes or goes away by accident; the tests that compare the tree
 * with the records fail then, and this script leaves such an entry alone. An
 * entry nobody has stored yet (a new plugin, a new route) is only written down.
 *
 *   bun run generate:baselines
 */
import path from "node:path";
import { isNodePlacement } from "../core/common/src/ia";
import { resolvePluginRoutes } from "../core/frontend-api/src/index";
import { resolveAppRoute } from "../core/frontend-api/src/plugin-registry";
import {
  loadAccessModules,
  snapshotAccessRegistry,
  type AccessRegistrySnapshot,
} from "./access-registry-snapshot";
import { addNewIds, addNewKeys } from "./generate-baselines.logic";
import { collectConnectorSchemas, connectorShapes } from "./connector-schemas.logic";
import { EXTENSION_IDS_FIXTURE, snapshotExtensionIds } from "./lib/frontend-extension-ids";
import { loadFrontendPlugins } from "./lib/load-frontend-plugins";

const ROOT = path.resolve(import.meta.dirname, "..");
process.chdir(ROOT);

async function update<T>({
  file,
  merge,
}: {
  file: string;
  merge: (recorded: T) => { next: T; added: string[] };
}): Promise<void> {
  const recorded = (await Bun.file(file).json()) as T;
  const { next, added } = merge(recorded);
  if (added.length === 0) return;
  await Bun.write(file, `${JSON.stringify(next, undefined, 2)}\n`);
  console.log(`${file}: added ${added.join(", ")}`);
}

interface RouteRecord {
  id: string;
}

const access = snapshotAccessRegistry({ modules: await loadAccessModules() });
await update<AccessRegistrySnapshot>({
  file: "scripts/access-registry.snapshot.json",
  merge: (recorded) => {
    const rules = addNewIds({ recorded: recorded.ruleIds, current: access.ruleIds });
    const types = addNewIds({ recorded: recorded.resourceTypes, current: access.resourceTypes });
    return {
      next: { ruleIds: rules.next, resourceTypes: types.next },
      added: [...rules.added, ...types.added],
    };
  },
});

const extensions = await snapshotExtensionIds();
await update<Record<string, unknown>>({
  file: EXTENSION_IDS_FIXTURE,
  merge: (recorded) => addNewKeys({ recorded, current: extensions }),
});

const shapes = connectorShapes({ schemas: await collectConnectorSchemas() });
await update<Record<string, unknown>>({
  file: "scripts/__fixtures__/connector-schema-shapes.json",
  merge: (recorded) => addNewKeys({ recorded, current: shapes }),
});

const { plugins } = await loadFrontendPlugins();
const routes = plugins.flatMap((plugin) =>
  resolvePluginRoutes({ plugin, plugins }).map((route) => {
    const app = resolveAppRoute(route);
    const listed = isNodePlacement(app.ia) && app.ia.listed !== false;
    return {
      id: app.id,
      path: app.fullPath,
      legacy: [...(app.legacy ?? [])],
      chrome: app.chrome,
      listed,
      ...(isNodePlacement(app.ia) ? { placement: { parent: app.ia.parent } } : {}),
    };
  }),
);
await update<{ source: string; routes: RouteRecord[] }>({
  file: "scripts/fixtures/route-baseline.json",
  merge: (recorded) => {
    const known = new Set(recorded.routes.map((route) => route.id));
    const added = routes.filter((route) => !known.has(route.id));
    return {
      next: {
        ...recorded,
        routes: [...recorded.routes, ...added].toSorted((a, b) => a.id.localeCompare(b.id)),
      },
      added: added.map((route) => route.id),
    };
  },
});
console.log("The records of persisted ids hold every id of this tree.");
// Loading every plugin leaves timers and sockets open.
process.exit(0);
