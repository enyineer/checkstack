import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { gzipSync } from "node:zlib";
import { create } from "tar";

/**
 * A real third-party plugin for the lifecycle integration test, packed the way
 * `bun run pack` packs one. Each option makes one version of it different.
 */
export interface FeedsPluginOptions {
  version: string;
  /** npm name; another name with the same id is a clash. */
  packageName?: string;
  pluginId?: string;
  /** Ship a second migration that adds a column, and code that reads it. */
  withNoteColumn?: boolean;
  /** Fail this phase, to see what is left of the version that ran before. */
  breaks?: "import" | "init" | "contract" | "migration";
  /** Bring an own copy of the platform's contract package in the tarball. */
  bundlesOwnCommon?: boolean;
}

const migration = ({ statements }: { statements: string[] }): string =>
  statements.join("\n--> statement-breakpoint\n");

function source({
  pluginId,
  version,
  withNoteColumn,
  breaks,
}: Required<Pick<FeedsPluginOptions, "pluginId" | "version">> &
  Pick<FeedsPluginOptions, "withNoteColumn" | "breaks">): string {
  return `
${breaks === "import" ? 'throw new Error("cannot be imported");' : ""}
import { createBackendPlugin, coreServices, Versioned, secret, implementContract } from "@checkstack/backend-api";
import { definePluginMetadata, defineAccessRule, defineTransportPlugin, proc } from "@checkstack/common";
import {
  HealthCheckStrategyBase, VersionedAggregated, aggregatedCounter, mergeCounter,
  baseStrategyConfigSchema, healthCheckStrategyExtensionPoint,
} from "@checkstack/healthcheck-backend-api";
import { StrategyCategory } from "@checkstack/healthcheck-common";
import { pgTable, text } from "drizzle-orm/pg-core";
import { z } from "zod";

const metadata = definePluginMetadata({ pluginId: "${pluginId}", title: "Feeds" });
const items = pgTable("items", {
  id: text("id").primaryKey(),
  ${withNoteColumn ? 'note: text("note").notNull(),' : ""}
});
const read = defineAccessRule(metadata, { resource: "item", label: "Item", level: "read", description: "Read items." });

const contract = {
  listItems: proc({
    docs: { summary: "List items", description: "List items." },
    operationType: "query", userType: "public", access: [read],
    ai: { exclude: "Test fixture." },
  }).input(z.object({ filter: z.string()${breaks === "contract" ? "" : ".max(10)"}.optional() }))
    .output(z.object({ version: z.string(), items: z.array(z.record(z.string(), z.string())) })),
  addItem: proc({
    docs: { summary: "Add item", description: "Add item." },
    operationType: "mutation", userType: "public", access: [read],
    ai: { exclude: "Test fixture." },
  }).input(z.object({ id: z.string().max(20) })).output(z.object({ ok: z.boolean() })),
};

class FeedStrategy extends HealthCheckStrategyBase {
  id = "feed";
  label = "Feed";
  category = StrategyCategory.NETWORKING;
  transport = defineTransportPlugin({ pluginMetadata: metadata });
  config = new Versioned({
    version: 1,
    schema: baseStrategyConfigSchema.extend({
      url: z.string().max(200).describe("Feed URL"),
      token: secret({ id: "token" }).max(200).describe("Token"),
    }),
  });
  aggregatedResult = new VersionedAggregated({
    version: 1,
    fields: {
      errors: aggregatedCounter({
        "x-chart-type": "counter", "x-chart-label": "Errors", "x-anomaly-enabled": false,
        "x-chart-priority": 1, "x-chart-good-direction": "down",
      }),
    },
  });
  async connect() {
    return { client: { exec: async () => ({}) }, close: () => {} };
  }
  mergeResult({ existing }) {
    return { errors: mergeCounter({ existing: existing?.errors, increment: false }) };
  }
}

export default createBackendPlugin({
  metadata,
  register(env) {
    env.registerJob({ id: "poll", intervalSeconds: 3600, run: async () => {} });
    ${withNoteColumn ? "" : 'env.registerJob({ id: "legacy", intervalSeconds: 3600, run: async () => {} });'}
    env.registerInit({
      schema: { items },
      deps: { rpc: coreServices.rpc },
      init: async ({ rpc, database }) => {
        ${breaks === "init" ? 'throw new Error("init went wrong");' : ""}
        env.getExtensionPoint(healthCheckStrategyExtensionPoint).register(new FeedStrategy());
        const os = implementContract(contract);
        rpc.registerRouter({
          contract,
          router: os.router({
            listItems: os.listItems.handler(async () => ({
              version: "${version}",
              items: await database.select().from(items),
            })),
            addItem: os.addItem.handler(async ({ input }) => {
              await database.insert(items).values({ id: input.id${withNoteColumn ? ', note: "new"' : ""} });
              return { ok: true };
            }),
          }),
        });
      },
    });
  },
});
`;
}

/** Pack one version of the plugin; returns the tarball's bytes. */
export async function packFeedsPlugin({
  version,
  packageName = "@acme/feeds-backend",
  pluginId = "acme-feeds",
  withNoteColumn = false,
  breaks,
  bundlesOwnCommon = false,
}: FeedsPluginOptions): Promise<Uint8Array<ArrayBuffer>> {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), "feeds-plugin-"));
  const write = (file: string, content: string) => {
    const target = path.join(root, "package", file);
    fs.mkdirSync(path.dirname(target), { recursive: true });
    fs.writeFileSync(target, content);
  };
  try {
    write(
      "package.json",
      JSON.stringify({
        name: packageName,
        version,
        description: "Feeds",
        author: "Acme",
        license: "MIT",
        type: "module",
        main: "./index.js",
        dependencies: {
          "@checkstack/backend-api": "*",
          "@checkstack/common": "*",
          "@checkstack/healthcheck-backend-api": "*",
          "@checkstack/healthcheck-common": "*",
          "drizzle-orm": "^0.45.0",
          zod: "^4.2.1",
        },
        checkstack: { type: "backend", pluginId, engines: ">=0.1.0", apiVersion: 1 },
      }),
    );
    write("index.js", source({ pluginId, version, withNoteColumn, breaks }));
    if (bundlesOwnCommon) {
      write(
        "node_modules/@checkstack/common/package.json",
        JSON.stringify({ name: "@checkstack/common", version: "1.0.0", main: "i.js" }),
      );
      write("node_modules/@checkstack/common/i.js", "export {};");
    }

    const migrations = [
      { tag: "0000_init", when: 1_700_000_000_000, sql: 'CREATE TABLE "items" ("id" text PRIMARY KEY NOT NULL);' },
      ...(withNoteColumn || breaks === "migration"
        ? [
            {
              tag: "0001_note",
              when: 1_700_000_100_000,
              sql: migration({
                statements: [
                  `ALTER TABLE "items" ADD COLUMN "note" text DEFAULT 'migrated' NOT NULL;`,
                  ...(breaks === "migration" ? ['ALTER TABLE "nowhere" ADD COLUMN "x" text;'] : []),
                ],
              }),
            },
          ]
        : []),
    ];
    for (const { tag, sql } of migrations) write(`drizzle/${tag}.sql`, sql);
    write(
      "drizzle/meta/_journal.json",
      JSON.stringify({
        version: "7",
        dialect: "postgresql",
        entries: migrations.map(({ tag, when }, idx) => ({
          idx,
          version: "7",
          when,
          tag,
          breakpoints: true,
        })),
      }),
    );
    const file = path.join(root, "plugin.tar");
    await create({ file, cwd: root, portable: true }, ["package"]);
    return Uint8Array.from(gzipSync(fs.readFileSync(file)));
  } finally {
    fs.rmSync(root, { recursive: true, force: true });
  }
}
