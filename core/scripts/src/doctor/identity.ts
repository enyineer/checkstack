/**
 * Checks on who a third-party plugin says it is: its id, its author, its
 * license, and that there is one copy of what it shares with the host.
 */
import fs from "node:fs";
import path from "node:path";
import { isFirstPartyPackage } from "@checkstack/common/host";
import { validateNewPluginId } from "../utils/validation";
import type { ManifestFinding } from "./manifest";

/** What a copied or old scaffold leaves in a manifest that is not Checkstack's. */
const CHECKSTACK_REPOSITORY = /github\.com[/:]enyineer\/checkstack(?:\.git|\/|$)/;

function textOf(value: unknown): string {
  if (typeof value === "string") return value;
  if (typeof value !== "object" || value === null) return "";
  const { name, url } = value as { name?: unknown; url?: unknown };
  return [name, url].filter((part) => typeof part === "string").join(" ");
}

/** The id of a plugin that is not part of the platform. */
export function auditThirdPartyId({
  packageName,
  pluginId,
}: {
  packageName: string;
  pluginId: string;
}): ManifestFinding[] {
  if (isFirstPartyPackage({ name: packageName })) return [];
  const { valid, error } = validateNewPluginId({ pluginId });
  return valid
    ? []
    : [
        {
          check: "plugin-id",
          message: `Plugin id "${pluginId}": ${error}. Change \`pluginId\` in definePluginMetadata before the first release: stored data is kept under it, so it cannot change later.`,
        },
      ];
}

/**
 * The install dialog shows the author, the license and the repository, and the
 * operator decides by them whom to trust.
 */
export function auditOwnership({
  pkg,
}: {
  pkg: Record<string, unknown>;
}): ManifestFinding[] {
  const name = typeof pkg.name === "string" ? pkg.name : "";
  if (isFirstPartyPackage({ name })) return [];
  const messages: string[] = [];
  const author = textOf(pkg.author);
  if (author.trim() === "") {
    messages.push(
      'package.json has no `author`. The install dialog shows it to the operator; add your name or your company, e.g. `"author": "Ada Lovelace <ada@example.com>"`.',
    );
  } else if (/checkstack/i.test(author)) {
    messages.push(
      `package.json names "${author}" as the author. Set \`author\` to your name or your company.`,
    );
  }
  const license = typeof pkg.license === "string" ? pkg.license : "";
  if (license === "") {
    messages.push(
      'package.json has no `license`. Add an SPDX id such as `"license": "MIT"`, or `"UNLICENSED"` when nobody else may use the plugin.',
    );
  } else if (license === "Elastic-2.0") {
    messages.push(
      'package.json has `"license": "Elastic-2.0"`, the license of Checkstack itself. Your plugin is yours: choose its license, e.g. "MIT" or "UNLICENSED".',
    );
  }
  if (CHECKSTACK_REPOSITORY.test(textOf(pkg.repository))) {
    messages.push(
      "package.json `repository` points at the Checkstack repository. Set it to your own, or remove it.",
    );
  }
  return messages.map((message) => ({ check: "manifest", message }));
}

/** What a page or a contract breaks on when two copies are loaded. */
const SINGLETONS = [
  "react",
  "react-dom",
  "react-router",
  "@tanstack/react-query",
  "zod",
  "drizzle-orm",
  "@checkstack/common",
  "@checkstack/backend-api",
  "@checkstack/frontend-api",
] as const;

/** The directory of `name` as a module in `from` would load it. */
function packageDir({ name, from }: { name: string; from: string }): string | undefined {
  let current = path.resolve(from);
  for (;;) {
    const candidate = path.join(current, "node_modules", name);
    if (fs.existsSync(path.join(candidate, "package.json"))) {
      return fs.realpathSync(candidate);
    }
    const parent = path.dirname(current);
    if (parent === current) return undefined;
    current = parent;
  }
}

function versionOf({ dir }: { dir: string }): string {
  return (
    JSON.parse(fs.readFileSync(path.join(dir, "package.json"), "utf8")) as {
      version?: string;
    }
  ).version ?? "?";
}

/**
 * One copy of each singleton between the plugin and the `@checkstack/*`
 * packages it installs. Two of them do not fail to install or to type-check:
 * hooks throw "Invalid hook call", and a schema of one zod is not one of the
 * other.
 */
export function auditDuplicateSingletons({
  dir,
  pkg,
}: {
  dir: string;
  pkg: Record<string, unknown>;
}): Array<{ check: "shared-deps"; message: string }> {
  const declared = ["dependencies", "devDependencies", "peerDependencies"].flatMap(
    (section) => Object.keys((pkg[section] ?? {}) as Record<string, unknown>),
  );
  const platform = declared
    .filter((name) => isFirstPartyPackage({ name }))
    .flatMap((name) => {
      const found = packageDir({ name, from: dir });
      return found ? [{ name, dir: found }] : [];
    });
  return SINGLETONS.flatMap((singleton) => {
    const copies = new Map<string, string>();
    for (const { name, dir: from } of [{ name: "this package", dir }, ...platform]) {
      const found = packageDir({ name: singleton, from });
      if (!found) continue;
      const version = versionOf({ dir: found });
      if (!copies.has(version)) copies.set(version, name);
    }
    if (copies.size < 2) return [];
    const [wanted] = [...copies].at(-1)!;
    return [
      {
        check: "shared-deps" as const,
        message: `${copies.size} copies of ${singleton} are installed: ${[...copies].map(([version, by]) => `${version} (for ${by})`).join(", ")}. The plugin and the host must share one. Set your own range to the platform's ("^${wanted}") and run \`bun install\`; when it stays, add \`"overrides": { "${singleton}": "${wanted}" }\` to the root package.json.`,
      },
    ];
  });
}
