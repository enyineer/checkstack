/**
 * Plugins somebody installed at runtime, as the upgrade meets them: written
 * against the API of the release they were installed on, with tables, rows and a
 * config that holds a secret in every place a schema can put one.
 *
 * - `notes` is an ordinary one. Its author later publishes a version for 1.0
 *   that also has a new plugin id.
 * - `voice` took an id that a later release gives to a built-in plugin.
 */
import { mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import os from "node:os";
import path from "node:path";
import { gzipSync } from "node:zlib";
import { create } from "tar";
import { z } from "zod";
import type { ApiClient } from "./client";
import { eventually } from "./verify";

/**
 * The plugin API a version is written for.
 * - `0.x`: positional calls, no `checkstack.engines`.
 * - `rc`: the API of the candidates, which 1.0 keeps.
 * - `1.0`: the same, with its imports by name like a packed plugin has them.
 */
type ApiGeneration = "0.x" | "rc" | "1.0";

export interface PluginVersion {
  packageName: string;
  pluginId: string;
  version: string;
  api: ApiGeneration;
  previousPluginIds?: string[];
}

export const NOTES = { packageName: "@acme/notes-backend", pluginId: "acme-notes", version: "0.4.0" };
export const NOTES_RENAMED: PluginVersion = {
  packageName: NOTES.packageName,
  pluginId: "acme-journal",
  previousPluginIds: [NOTES.pluginId],
  version: "1.0.0",
  api: "1.0",
};
export const CLASHING = { packageName: "@acme/voice-backend", pluginId: "voice", version: "0.2.0" };
export const CLASHING_MOVED: PluginVersion = {
  packageName: CLASHING.packageName,
  pluginId: "acme-voice",
  version: "1.0.0",
  api: "1.0",
};

/** What the plugin stores: every secret has its own value, so none can be mixed up. */
export const PLUGIN_CONFIG = {
  url: "https://feeds.example.com",
  top: "secret-top",
  nested: { user: "ada", deep: { token: "secret-deep" } },
  optional: { key: "secret-optional" },
  withDefault: { key: "secret-default" },
  items: [
    { id: "one", token: "secret-item-1" },
    { id: "two", token: "secret-item-2" },
  ],
  unnamed: [{ label: "first", token: "secret-unnamed" }],
  list: ["secret-list-1", "secret-list-2"],
  byName: { primary: "secret-record-1", fallback: "secret-record-2" },
  objectsByName: { eu: { token: "secret-record-object" } },
  auth: { type: "basic", user: "ada", password: "secret-union" },
};

/** Every secret value in `PLUGIN_CONFIG`. */
export const PLUGIN_SECRETS = [...JSON.stringify(PLUGIN_CONFIG).matchAll(/secret-[a-z0-9-]+/g)].map(([value]) => value);

const configSchema = ({ secret }: { secret: string }): string => `z.object({
  url: z.string().max(500).describe("URL"),
  top: ${secret}.describe("Top"),
  nested: z.object({ user: z.string().max(100), deep: z.object({ token: ${secret} }) }),
  optional: z.object({ key: ${secret} }).optional(),
  withDefault: z.object({ key: ${secret} }).default({ key: "none" }),
  items: z.array(z.object({ id: z.string().max(100), token: ${secret} })).max(20),
  unnamed: z.array(z.object({ label: z.string().max(100), token: ${secret} })).max(20),
  list: z.array(${secret}).max(20),
  byName: z.record(z.string().max(100), ${secret}),
  objectsByName: z.record(z.string().max(100), z.object({ token: ${secret} })),
  auth: z.discriminatedUnion("type", [
    z.object({ type: z.literal("none") }),
    z.object({ type: z.literal("basic"), user: z.string().max(100), password: ${secret} }),
  ]),
})`;

function source({ pluginId, previousPluginIds = [], version, api }: PluginVersion): string {
  const old = api === "0.x";
  // An installed 0.x plugin carried copies of the platform packages from npm.
  // The same code is in the image, so the test needs no registry.
  const imports =
    api === "1.0"
      ? `import { coreServices, createBackendPlugin } from "@checkstack/backend-api";
import { definePluginMetadata, secret, Versioned } from "@checkstack/common";
import { z } from "zod";`
      : `const host = await import("/app/core/backend-api/src/index.ts");
const common = await import("/app/core/common/src/index.ts");
const { z } = await import("/app/core/backend-api/node_modules/zod/index.js");
const { coreServices, createBackendPlugin } = host;
const Versioned = host.Versioned ?? common.Versioned;
const secret = common.secret ?? host.secret;
const configString = host.configString ?? common.configString;
const definePluginMetadata = common.definePluginMetadata;`;
  const secretField = old ? 'configString({ "x-secret": true })' : "secret().max(200)";
  const metadata = {
    pluginId,
    ...(old ? {} : { title: "Acme" }),
    ...(previousPluginIds.length > 0 ? { previousPluginIds } : {}),
  };
  return `${imports}

const settings = new Versioned({ version: 1, schema: ${configSchema({ secret: secretField })} });

export default createBackendPlugin({
  metadata: definePluginMetadata(${JSON.stringify(metadata)}),
  register(env) {
    env.registerInit({
      schema: {},
      deps: { rpc: coreServices.rpc, config: coreServices.config },
      init: async ({ rpc, config, database }) => {
        const read = () => ${old ? 'config.get("settings", settings.schema, 1)' : 'config.get({ id: "settings", config: settings })'};
        const write = (data) => ${old ? 'config.set("settings", settings.schema, 1, data)' : 'config.set({ id: "settings", config: settings, data })'};
        const handler = async (request) => {
          if (request.method === "PUT") await write(await request.json());
          if (request.method === "POST") {
            const id = (await request.json()).id.replaceAll(/[^a-z0-9-]/g, "");
            await database.execute("INSERT INTO acme_notes (id) VALUES ('" + id + "')");
          }
          const { rows } = await database.execute("SELECT id FROM acme_notes ORDER BY id");
          return Response.json({ version: ${JSON.stringify(version)}, notes: rows.map((row) => row.id), config: (await read()) ?? null });
        };
        rpc.registerHttpHandler(${old ? 'handler, "/state"' : '{ handler, path: "/state" }'});
      },
    });
  },
});
`;
}

/** The contract package that ships with the backend one. */
const commonNameOf = ({ packageName }: { packageName: string }): string => packageName.replace(/-backend$/, "-common");

/**
 * A bundle of a backend and a common package. In its Docker image 0.149.0 loads
 * only plugins of more than one package, so an installation there has this form.
 */
async function pack(plugin: PluginVersion): Promise<Uint8Array<ArrayBuffer>> {
  const root = mkdtempSync(path.join(os.tmpdir(), "upgrade-plugin-"));
  const write = ({ file, content }: { file: string; content: string | Uint8Array }): void => {
    const target = path.join(root, file);
    mkdirSync(path.dirname(target), { recursive: true });
    writeFileSync(target, content);
  };
  const tarball = async ({ cwd, entries }: { cwd: string; entries: string[] }): Promise<Uint8Array<ArrayBuffer>> => {
    const file = path.join(root, "out.tar");
    await create({ file, cwd: path.join(root, cwd), portable: true }, entries);
    return Uint8Array.from(gzipSync(readFileSync(file)));
  };
  const commonName = commonNameOf(plugin);
  const manifest = ({ name, type, extra = {}, checkstack = {} }: {
    name: string;
    type: "backend" | "common";
    extra?: Record<string, unknown>;
    checkstack?: Record<string, unknown>;
  }): string =>
    JSON.stringify({
      name,
      version: plugin.version,
      description: "Notes of Acme",
      author: "Acme",
      license: "MIT",
      type: "module",
      main: "./index.js",
      ...extra,
      checkstack: {
        type,
        pluginId: plugin.pluginId,
        ...(plugin.api === "0.x" ? {} : { engines: "^1.0.0", apiVersion: 1 }),
        ...checkstack,
      },
    });
  try {
    write({
      file: "backend/package/package.json",
      content: manifest({
        name: plugin.packageName,
        type: "backend",
        extra:
          plugin.api === "1.0"
            ? { dependencies: { "@checkstack/backend-api": "*", "@checkstack/common": "*", zod: "^4.2.1" } }
            : {},
        checkstack: { bundle: [commonName] },
      }),
    });
    write({ file: "backend/package/index.js", content: source(plugin) });
    write({
      file: "backend/package/drizzle/0000_init.sql",
      content: `CREATE TABLE "acme_notes" ("id" text PRIMARY KEY NOT NULL);`,
    });
    write({
      file: "backend/package/drizzle/meta/_journal.json",
      content: JSON.stringify({
        version: "7",
        dialect: "postgresql",
        // Newer than every migration of the built-in plugin that takes the id:
        // left in its journal, it would keep all of those from running.
        entries: [{ idx: 0, version: "7", when: 1_900_000_000_000, tag: "0000_init", breakpoints: true }],
      }),
    });
    write({ file: "common/package/package.json", content: manifest({ name: commonName, type: "common" }) });
    write({ file: "common/package/index.js", content: "export const contract = {};\n" });
    write({ file: "outer/packages/backend.tgz", content: await tarball({ cwd: "backend", entries: ["package"] }) });
    write({ file: "outer/packages/common.tgz", content: await tarball({ cwd: "common", entries: ["package"] }) });
    write({
      file: "outer/bundle.json",
      content: JSON.stringify({
        bundleVersion: 1,
        primary: plugin.packageName,
        packages: [
          { name: plugin.packageName, version: plugin.version, tarball: "packages/backend.tgz" },
          { name: commonName, version: plugin.version, tarball: "packages/common.tgz" },
        ],
      }),
    });
    return await tarball({ cwd: "outer", entries: ["bundle.json", "packages"] });
  } finally {
    rmSync(root, { recursive: true, force: true });
  }
}

/** Uploads and installs a version through the app, like an administrator does. */
export async function installPlugin({
  admin,
  plugin,
  versioned = true,
}: {
  admin: ApiClient;
  plugin: PluginVersion;
  /** Address the procedure at `/v1/`; 0.x has no versioned paths. */
  versioned?: boolean;
}): Promise<void> {
  const form = new FormData();
  form.append("file", new Blob([await pack(plugin)]), "plugin.tgz");
  const uploaded = await fetch(`${admin.baseUrl}/api/pluginmanager/upload-tarball`, {
    method: "POST",
    headers: { origin: admin.baseUrl, ...admin.headers },
    body: form,
  });
  const text = await uploaded.text();
  if (!uploaded.ok) throw new Error(`uploading ${plugin.packageName}: ${uploaded.status} ${text}`);
  const { artifactId } = z.object({ artifactId: z.string() }).loose().parse(JSON.parse(text));
  await admin.call({
    path: `pluginmanager/${versioned ? "v1/" : ""}install`,
    input: { source: { type: "tarball", artifactId }, confirm: plugin.packageName },
  });
  // Older releases answer before the plugin runs.
  await eventually({
    what: `${plugin.packageName} ${plugin.version} running`,
    check: async () => {
      const { version } = await pluginState({ client: admin, pluginId: plugin.pluginId });
      return version === plugin.version;
    },
  });
}

const stateSchema = z.object({
  version: z.string(),
  notes: z.array(z.string()),
  config: z.record(z.string(), z.unknown()).nullable(),
});
export type PluginState = z.infer<typeof stateSchema>;

/** Reads the plugin's own data through its own route, after an optional write. */
export async function pluginState({
  client,
  pluginId,
  add,
  config,
}: {
  client: ApiClient;
  pluginId: string;
  add?: string;
  config?: unknown;
}): Promise<PluginState> {
  const body = add === undefined ? config : { id: add };
  const response = await fetch(`${client.baseUrl}/api/${pluginId}/state`, {
    method: add === undefined ? (config === undefined ? "GET" : "PUT") : "POST",
    headers: { "content-type": "application/json", origin: client.baseUrl, ...client.headers },
    ...(body === undefined ? {} : { body: JSON.stringify(body) }),
  });
  const text = await response.text();
  if (!response.ok) throw new Error(`${pluginId}: ${response.status} ${text.slice(0, 500)}`);
  return stateSchema.parse(JSON.parse(text));
}
