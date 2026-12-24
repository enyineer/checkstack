import fs from "node:fs";
import path from "node:path";
import { create, extract } from "tar";

/**
 * Turns the scaffolded backend into the versions the install test needs. Every
 * patch asserts that the text it replaces is there, so a template change fails
 * here with a clear message instead of testing nothing.
 */
function patchFile({
  file,
  replacements,
}: {
  file: string;
  replacements: ReadonlyArray<readonly [search: string, replacement: string]>;
}): void {
  let text = fs.readFileSync(file, "utf8");
  for (const [search, replacement] of replacements) {
    if (!text.includes(search)) {
      throw new Error(`${file} no longer contains ${JSON.stringify(search)}; update this patch.`);
    }
    text = text.replace(search, () => replacement);
  }
  fs.writeFileSync(file, text);
}

/** Set one version in every package of the workspace (a bundle has one). */
export function setVersion({
  workspaceDir,
  version,
}: {
  workspaceDir: string;
  version: string;
}): void {
  const packagesDir = path.join(workspaceDir, "packages");
  for (const name of fs.readdirSync(packagesDir)) {
    const file = path.join(packagesDir, name, "package.json");
    const pkg = JSON.parse(fs.readFileSync(file, "utf8")) as Record<string, unknown>;
    fs.writeFileSync(file, JSON.stringify({ ...pkg, version }, undefined, 2));
  }
}

const STRATEGY = `
import {
  defineTransportPlugin,
  type TransportClient,
  secret,
  Versioned,
} from "@checkstack/common";
import {
  HealthCheckStrategyBase,
  VersionedAggregated,
  aggregatedCounter,
  baseStrategyConfigSchema,
  mergeCounter,
  type InferAggregatedResult,
} from "@checkstack/healthcheck-backend-api";
import { StrategyCategory } from "@checkstack/healthcheck-common";
import { z } from "zod";
import { pluginMetadata } from "COMMON";

type Client = TransportClient<{ path: string }, { ok: boolean }>;
const configSchema = baseStrategyConfigSchema.extend({
  url: z.string().max(200).describe("Feed URL"),
  token: secret({ id: "token" }).max(200).describe("Access token"),
});
type Config = z.infer<typeof configSchema>;
const fields = {
  errors: aggregatedCounter({
    "x-chart-type": "counter",
    "x-chart-label": "Errors",
    "x-chart-priority": 1,
    "x-chart-good-direction": "down",
    "x-anomaly-enabled": false,
  }),
};

/** A check type with a secret field, the part an own copy of the SDK would leak. */
export class FeedStrategy extends HealthCheckStrategyBase<Config, Client, unknown, typeof fields> {
  id = "feed";
  label = "Feed";
  category = StrategyCategory.NETWORKING;
  connectionIsTheCheck = true;
  example = "an entry of the feed";
  transport = defineTransportPlugin<Client>({ pluginMetadata });
  config = new Versioned<Config>({ version: 1, schema: configSchema });
  aggregatedResult = new VersionedAggregated({ version: 1, fields });
  protected async connect() {
    return { client: { exec: async () => ({ ok: true }) }, close: async () => {} };
  }
  mergeResult({ existing }: { existing: InferAggregatedResult<typeof fields> | undefined }) {
    return { errors: mergeCounter({ existing: existing?.errors, increment: false }) };
  }
}
`;

/** Give the backend a health check type with a secret field. */
export async function addSecretStrategy({
  backendDir,
  commonName,
  resolveVersion,
}: {
  backendDir: string;
  commonName: string;
  /** The range the workspace uses for a platform package. */
  resolveVersion: (name: string) => Promise<string | undefined>;
}): Promise<void> {
  fs.writeFileSync(
    path.join(backendDir, "src", "feed-strategy.ts"),
    STRATEGY.replace("COMMON", commonName),
  );
  patchFile({
    file: path.join(backendDir, "src", "index.ts"),
    replacements: [
      [
        'import * as schema from "./schema";',
        'import { healthCheckStrategyExtensionPoint } from "@checkstack/healthcheck-backend-api";\nimport { FeedStrategy } from "./feed-strategy";\nimport * as schema from "./schema";',
      ],
      [
        "        // Create and register router",
        "        env.getExtensionPoint(healthCheckStrategyExtensionPoint).register(new FeedStrategy());\n        // Create and register router",
      ],
    ],
  });
  const file = path.join(backendDir, "package.json");
  const pkg = JSON.parse(fs.readFileSync(file, "utf8")) as {
    dependencies: Record<string, string>;
  };
  for (const name of [
    "@checkstack/common",
    "@checkstack/healthcheck-backend-api",
    "@checkstack/healthcheck-common",
  ]) {
    const range = await resolveVersion(name);
    if (range === undefined) throw new Error(`The registry has no ${name}.`);
    pkg.dependencies[name] = range;
  }
  pkg.dependencies.zod = "^4.2.1";
  fs.writeFileSync(file, JSON.stringify(pkg, undefined, 2));
}

/** A column the next migration adds, and every new row fills. */
export function addPriorityColumn({ backendDir }: { backendDir: string }): void {
  patchFile({
    file: path.join(backendDir, "src", "schema.ts"),
    replacements: [
      [
        'description: text("description"),',
        'description: text("description"),\n  priority: text("priority").notNull().default("migrated"),',
      ],
    ],
  });
}

/** Make `init` throw, as a version with a bug does. */
export function breakInit({ backendDir }: { backendDir: string }): void {
  patchFile({
    file: path.join(backendDir, "src", "index.ts"),
    replacements: [
      [
        "        // Create and register router",
        '        if (database !== undefined) throw new Error("this version is broken");\n        // Create and register router',
      ],
    ],
  });
}

/**
 * The same package under another name, claiming `pluginId`: what somebody gets
 * who does not know the id is taken (the scaffolder and doctor refuse it).
 */
export async function repackAs({
  tarball,
  name,
  pluginId,
  workDir,
}: {
  tarball: string;
  name: string;
  pluginId: string;
  workDir: string;
}): Promise<string> {
  const dir = fs.mkdtempSync(path.join(workDir, "clash-"));
  await extract({ file: tarball, cwd: dir });
  const file = path.join(dir, "package", "package.json");
  const pkg = JSON.parse(fs.readFileSync(file, "utf8")) as {
    checkstack: Record<string, unknown>;
  };
  const { bundle: _bundle, ...checkstack } = pkg.checkstack;
  fs.writeFileSync(
    file,
    JSON.stringify({ ...pkg, name, checkstack: { ...checkstack, pluginId } }),
  );
  const out = path.join(dir, "clash.tgz");
  await create({ file: out, cwd: dir, gzip: true, portable: true }, ["package"]);
  return out;
}
