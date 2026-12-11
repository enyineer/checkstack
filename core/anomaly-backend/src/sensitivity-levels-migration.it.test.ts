/**
 * Integration test (real Postgres) for `drizzle/0010_sensitivity_levels.sql`
 * on POPULATED data: every stored sensitivity multiplier (template field
 * overrides, per-system field overrides and the unused top-level assignment
 * value) becomes its level, the records move to version 2, everything else
 * is kept, and every migrated row reads through the current `Versioned`
 * handlers.
 *
 * Gated behind `CHECKSTACK_IT=1`; see `core/test-utils-backend/src/with-test-db.ts`.
 */
import { afterAll, beforeAll, describe, expect, it } from "bun:test";
import { readFileSync } from "node:fs";
import { dirname, resolve } from "node:path";
import { fileURLToPath } from "node:url";
import { SQL } from "bun";
import { isIntegrationEnabled } from "@checkstack/test-utils-backend";
import { sensitivityFromMultiplier } from "@checkstack/anomaly-common";
import { anomalyAssignmentConfig, anomalySettingsConfig } from "./config";
import { z } from "zod";
import type { VersionedRecord } from "@checkstack/common";

/** A stored row's envelope, checked before it is handed to a Versioned handler. */
const EnvelopeSchema = z.object({ version: z.number(), originalVersion: z.number().optional() });
const asEnvelope = (config: unknown): VersionedRecord => {
  const envelope = EnvelopeSchema.parse(config);
  const data = z.object({ data: z.record(z.string(), z.unknown()) }).parse(config).data;
  return { ...envelope, data };
};

const migrationsFolder = resolve(dirname(fileURLToPath(import.meta.url)), "..", "drizzle");
const PG_URL =
  process.env.CHECKSTACK_IT_PG_URL ?? "postgres://checkstack:checkstack@localhost:5432/checkstack";
const SCHEMA = `it_anomaly_sensitivity_${crypto.randomUUID().replaceAll("-", "")}`;

/** The pre-0010 shape of the two tables the migration rewrites. */
const PRE_0010_DDL = [
  `CREATE TABLE "anomaly_configurations" (configuration_id uuid PRIMARY KEY, config jsonb NOT NULL)`,
  `CREATE TABLE "anomaly_assignments" (system_id text NOT NULL, configuration_id uuid NOT NULL,
     config jsonb NOT NULL, CONSTRAINT anomaly_assignments_pk UNIQUE (system_id, configuration_id))`,
];

const v1 = (data: unknown) => JSON.stringify({ version: 1, data });

/** Every slider step (0.5 .. 3 by 0.1) plus the edges, to pin SQL == TS. */
const SLIDER_VALUES = [
  0, 0.3, ...Array.from({ length: 26 }, (_, i) => Math.round((0.5 + i * 0.1) * 10) / 10), 4,
];

const TEMPLATE = {
  one: "00000000-0000-4000-8000-000000000001",
  noOverrides: "00000000-0000-4000-8000-000000000002",
  alreadyV2: "00000000-0000-4000-8000-000000000003",
  slider: "00000000-0000-4000-8000-000000000004",
  garbageOverride: "00000000-0000-4000-8000-000000000005",
};

describe.skipIf(!isIntegrationEnabled())("migration 0010: sensitivity levels (real Postgres)", () => {
  let admin: SQL;
  let pool: SQL;

  const run = async (text: string, params: unknown[] = []): Promise<{ config: unknown }[]> =>
    (await pool.unsafe(text, params)) as { config: unknown }[];

  const template = async (id: string) => {
    const result = await run(
      `SELECT config FROM "anomaly_configurations" WHERE configuration_id = $1`,
      [id],
    );
    return result[0]?.config as { version: number; originalVersion?: number; data: Record<string, unknown> };
  };
  const assignment = async (systemId: string) => {
    const result = await run(
      `SELECT config FROM "anomaly_assignments" WHERE system_id = $1`,
      [systemId],
    );
    return result[0]?.config as { version: number; data: Record<string, unknown> };
  };

  beforeAll(async () => {
    admin = new SQL(PG_URL, { max: 1 });
    await admin.unsafe(`CREATE SCHEMA "${SCHEMA}"`);
    // One connection, so the search path holds for every statement.
    pool = new SQL(PG_URL, { max: 1 });
    await pool.unsafe(`SET search_path TO "${SCHEMA}"`);
    for (const statement of PRE_0010_DDL) await run(statement);

    const sliderOverrides = Object.fromEntries(
      SLIDER_VALUES.map((value, index) => [`field${index}`, { sensitivity: value }]),
    );
    await run(
      `INSERT INTO "anomaly_configurations" VALUES ($1::uuid, $2::text::jsonb), ($3::uuid, $4::text::jsonb), ($5::uuid, $6::text::jsonb), ($7::uuid, $8::text::jsonb), ($9::uuid, $10::text::jsonb)`,
      [
        TEMPLATE.one,
        v1({
          enabled: true,
          baselineWindow: "14d",
          notify: false,
          fieldOverrides: {
            responseTimeMs: {
              sensitivity: 2,
              confirmationWindow: 4,
              direction: "lower-is-better",
              minAbsoluteDelta: 50,
              minRelativeDelta: 0.2,
            },
            "cpu.usage": { sensitivity: 0.8, driftEnabled: false },
            statusCode: { enabled: false },
          },
        }),
        TEMPLATE.noOverrides,
        v1({ enabled: false, baselineWindow: "7d", notify: true }),
        TEMPLATE.alreadyV2,
        JSON.stringify({
          version: 2,
          data: {
            enabled: true,
            baselineWindow: "7d",
            notify: true,
            fieldOverrides: { latencyMs: { sensitivity: "low" } },
          },
        }),
        TEMPLATE.slider,
        v1({ enabled: true, baselineWindow: "7d", notify: true, fieldOverrides: sliderOverrides }),
        TEMPLATE.garbageOverride,
        v1({ enabled: true, baselineWindow: "7d", notify: true, fieldOverrides: { weird: "not-an-object" } }),
      ],
    );
    await run(
      `INSERT INTO "anomaly_assignments" VALUES
        ('sys-fields', $1::uuid, $2::text::jsonb), ('sys-top', $1::uuid, $3::text::jsonb), ('sys-plain', $1::uuid, $4::text::jsonb), ('sys-v2', $1::uuid, $5::text::jsonb)`,
      [
        TEMPLATE.one,
        v1({ notify: false, fieldOverrides: { responseTimeMs: { sensitivity: 3 }, statusCode: { enabled: true } } }),
        v1({ enabled: true, sensitivity: 1.5, driftThreshold: 3 }),
        v1({ baselineWindow: "30d" }),
        JSON.stringify({ version: 2, data: { fieldOverrides: { latencyMs: { sensitivity: "high" } } } }),
      ],
    );

    const file = readFileSync(resolve(migrationsFolder, "0010_sensitivity_levels.sql"), "utf8");
    for (const statement of file.split("--> statement-breakpoint")) {
      if (statement.trim() !== "") await run(statement);
    }
  });

  afterAll(async () => {
    await pool.close();
    await admin.unsafe(`DROP SCHEMA "${SCHEMA}" CASCADE`);
    await admin.close();
  });

  it("turns template field multipliers into levels and keeps every other setting", async () => {
    const stored = await template(TEMPLATE.one);
    expect(stored.version).toBe(2);
    expect(stored.originalVersion).toBe(1);
    expect(stored.data).toEqual({
      enabled: true,
      baselineWindow: "14d",
      notify: false,
      fieldOverrides: {
        responseTimeMs: {
          sensitivity: "low",
          confirmationWindow: 4,
          direction: "lower-is-better",
          minAbsoluteDelta: 50,
          minRelativeDelta: 0.2,
        },
        "cpu.usage": { sensitivity: "high", driftEnabled: false },
        statusCode: { enabled: false },
      },
    });
  });

  it("maps every slider value exactly like sensitivityFromMultiplier", async () => {
    const stored = await template(TEMPLATE.slider);
    const overrides = stored.data.fieldOverrides as Record<string, { sensitivity: string }>;
    SLIDER_VALUES.forEach((value, index) => {
      expect({ value, level: overrides[`field${index}`].sensitivity }).toEqual({
        value,
        level: sensitivityFromMultiplier(value),
      });
    });
  });

  it("moves records without overrides to version 2 unchanged and leaves version 2 alone", async () => {
    const plain = await template(TEMPLATE.noOverrides);
    expect(plain.version).toBe(2);
    expect(plain.data).toEqual({ enabled: false, baselineWindow: "7d", notify: true });
    const already = await template(TEMPLATE.alreadyV2);
    expect(already.originalVersion).toBeUndefined();
    expect(already.data.fieldOverrides).toEqual({ latencyMs: { sensitivity: "low" } });
    const garbage = await template(TEMPLATE.garbageOverride);
    expect(garbage.data.fieldOverrides).toEqual({ weird: "not-an-object" });
  });

  it("converts per-system field and top-level multipliers", async () => {
    expect((await assignment("sys-fields")).data).toEqual({
      notify: false,
      fieldOverrides: { responseTimeMs: { sensitivity: "minimal" }, statusCode: { enabled: true } },
    });
    expect((await assignment("sys-top")).data).toEqual({
      enabled: true,
      sensitivity: "reduced",
      driftThreshold: 3,
    });
    const plain = await assignment("sys-plain");
    expect(plain.version).toBe(2);
    expect(plain.data).toEqual({ baselineWindow: "30d" });
    expect((await assignment("sys-v2")).data).toEqual({
      fieldOverrides: { latencyMs: { sensitivity: "high" } },
    });
  });

  it("every migrated row reads through the current Versioned handlers", async () => {
    const templates = await run(
      `SELECT config FROM "anomaly_configurations" WHERE configuration_id <> $1`,
      [TEMPLATE.garbageOverride],
    );
    for (const { config } of templates) {
      const parsed = await anomalySettingsConfig.safeParse(asEnvelope(config));
      expect(parsed.success).toBe(true);
    }
    const assignments = await run(`SELECT config FROM "anomaly_assignments"`);
    for (const { config } of assignments) {
      const parsed = await anomalyAssignmentConfig.safeParse(asEnvelope(config));
      expect(parsed.success).toBe(true);
    }
  });
});
