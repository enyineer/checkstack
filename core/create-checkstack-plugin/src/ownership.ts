import { spawnSync } from "node:child_process";
import os from "node:os";
import type { PluginOwnership } from "@checkstack/scripts/scaffold";

/**
 * The license of a plugin whose author named none: npm's word for "all rights
 * reserved". Publishing under a license is the author's decision, never ours.
 */
export const DEFAULT_LICENSE = "UNLICENSED";

/** `git config user.name`, or `undefined` without git or without a name. */
export function gitUserName(): string | undefined {
  const result = spawnSync("git", ["config", "user.name"], { encoding: "utf8" });
  const name = result.status === 0 ? result.stdout.trim() : "";
  return name || undefined;
}

/** The author offered when none was given: the git identity, else the login name. */
export function defaultAuthor({
  gitName = gitUserName,
  loginName = () => os.userInfo().username,
}: {
  gitName?: () => string | undefined;
  loginName?: () => string;
} = {}): string {
  return gitName() ?? loginName();
}

/** Whether a string can be a `package.json` license (an SPDX expression, or UNLICENSED). */
export function validateLicense({ license }: { license: string }): {
  valid: boolean;
  error?: string;
} {
  return /^[A-Za-z0-9.+-]+(?: (?:AND|OR|WITH) [A-Za-z0-9.+-]+)*$/.test(license)
    ? { valid: true }
    : {
        valid: false,
        error:
          "License must be an SPDX id such as MIT or Apache-2.0, or UNLICENSED (https://spdx.org/licenses/)",
      };
}

/** Resolve who the plugin belongs to from the flags, filling in the defaults. */
export function resolveOwnership({
  author,
  license = DEFAULT_LICENSE,
  repository,
  fallbackAuthor = defaultAuthor,
}: {
  author?: string;
  license?: string;
  repository?: string;
  fallbackAuthor?: () => string;
}): PluginOwnership {
  const check = validateLicense({ license });
  if (!check.valid) throw new Error(`Invalid license '${license}': ${check.error}`);
  return {
    author: author?.trim() || fallbackAuthor(),
    license,
    ...(repository ? { repository } : {}),
  };
}
