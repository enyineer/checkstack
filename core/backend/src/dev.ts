/**
 * Development entry (`bun run dev`). Keeps the runtime plugin installs and the
 * script-package store outside the checkout, so installing or uninstalling a
 * plugin does not stall the Vite dev server watching the repository, then
 * starts the backend. Explicit settings in the environment still win.
 */
import { parseInstanceNamespace } from "@checkstack/backend-api/host";
import path from "node:path";

import { devStateEnvDefaults, devStatePaths } from "@checkstack/backend-api/host/dev-state";

const paths = devStatePaths({
  repoRoot: path.resolve(import.meta.dir, "..", "..", ".."),
  namespace: parseInstanceNamespace(process.env.CHECKSTACK_INSTANCE_NAMESPACE),
});
Object.assign(process.env, devStateEnvDefaults({ env: process.env, paths }));

await import("./index");
