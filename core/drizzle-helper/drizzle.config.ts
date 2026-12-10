import { backendDrizzleConfig } from "./src/config";

/**
 * Shared drizzle-kit config for every backend package (see `src/config.ts`).
 * Passed with `--config` by `checkstack-migrate-generate`; paths resolve
 * against the package folder drizzle-kit runs in.
 */
export default backendDrizzleConfig();
