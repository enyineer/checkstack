import fs from "node:fs";
import path from "node:path";
import { hostEnginesRange } from "@checkstack/common/host";
import type { VersionResolver } from "./rewrite-workspace-versions";

/**
 * The package whose version IS the platform release version in a registry:
 * `@checkstack/sdk` is stamped from `@checkstack/release` (private, never
 * published) on every release, so a standalone scaffold reads the host version
 * through it.
 */
export const HOST_VERSION_PACKAGE = "@checkstack/sdk";

/** The first `major.minor.patch` in a version or caret range (`^0.149.0` -> `0.149.0`). */
function versionIn({ range }: { range: string }): string | undefined {
  // `(?<!\d)`: only start at the start of a digit run (same first match, no
  // quadratic retries inside a long digit run).
  return /(?<!\d)\d+\.\d+\.\d+/.exec(range)?.[0];
}

/**
 * The `checkstack.engines` a scaffolded plugin declares: `^<host major>.0.0`
 * of the host version it is created against, never a literal in a template.
 *
 * - In a monorepo the host is the checkout: `core/release/package.json`.
 * - Standalone, the host is the latest release the registry resolves for the
 *   SDK (see {@link HOST_VERSION_PACKAGE}), through the same injected
 *   resolver that rewrites the `workspace:*` ranges.
 */
export async function resolveHostEngines({
  rootDir,
  resolveVersion,
}: {
  /** The monorepo root; omit for a standalone scaffold. */
  rootDir?: string;
  resolveVersion?: VersionResolver;
}): Promise<string> {
  if (rootDir !== undefined) {
    const file = path.join(rootDir, "core", "release", "package.json");
    const version = (JSON.parse(fs.readFileSync(file, "utf8")) as {
      version?: string;
    }).version;
    if (!version) throw new Error(`${file} has no "version".`);
    return hostEnginesRange({ hostVersion: version });
  }
  const resolved = await resolveVersion?.({
    packageName: HOST_VERSION_PACKAGE,
    workspaceRange: "workspace:*",
  });
  const version = resolved === undefined ? undefined : versionIn({ range: resolved });
  if (!version) {
    throw new Error(
      `Could not determine the Checkstack host version from ${HOST_VERSION_PACKAGE}, ` +
        `so the plugin's checkstack.engines cannot be set. Check the registry is reachable.`,
    );
  }
  return hostEnginesRange({ hostVersion: version });
}
