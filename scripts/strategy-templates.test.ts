import { beforeAll, describe, expect, test } from "bun:test";
import { join } from "node:path";
import { z } from "zod";
import { captureRegistrations } from "../core/scripts/src/doctor/capture-registrations.ts";

/**
 * Guard: every health-check strategy template (the editor's "What to check"
 * type chips, `HealthCheckStrategy.templates`, served by `getStrategies`)
 * starts a check that can actually be saved and run:
 *
 * - every template collector id is FULLY QUALIFIED and names a collector that
 *   is registered for that strategy (the collector lists the strategy's
 *   transport plugin in `supportedPlugins`), so the editor never offers a
 *   check item `validateConfiguration` rejects;
 * - template ids are unique within their strategy;
 * - featured positions are unique across every strategy, so the chip order is
 *   well defined.
 *
 * The registrations are captured from every backend package, so a new
 * strategy plugin is covered without touching this test.
 */

const ROOT = join(import.meta.dir, "..");

const TemplateSchema = z.object({
  id: z.string().min(1),
  label: z.unknown(),
  featuredOrder: z.number().int().positive().optional(),
  collectors: z.array(z.object({ collectorId: z.string() })),
});

interface StrategyUnderTest {
  qualifiedId: string;
  transportPluginId: string;
  templates: z.infer<typeof TemplateSchema>[];
}

interface CollectorUnderTest {
  qualifiedId: string;
  supportedPluginIds: string[];
}

const strategies: StrategyUnderTest[] = [];
const collectors: CollectorUnderTest[] = [];
const malformed: string[] = [];

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null;
}

function pluginIdOf(ref: unknown): string | undefined {
  return isRecord(ref) && typeof ref.pluginId === "string" ? ref.pluginId : undefined;
}

beforeAll(async () => {
  const captured = await captureRegistrations({ root: ROOT });
  for (const { pluginId, id, definition } of captured.definitions) {
    if (!isRecord(definition)) continue;
    const qualifiedId = `${pluginId}.${id}`;
    // A strategy: builds a transport client and declares its transport.
    if (typeof definition.createClient === "function" && "transport" in definition) {
      const parsed = z.array(TemplateSchema).optional().safeParse(definition.templates);
      if (!parsed.success) {
        malformed.push(`${qualifiedId}: templates do not match the template shape`);
        continue;
      }
      strategies.push({
        qualifiedId,
        transportPluginId: pluginIdOf(definition.transport) ?? pluginId,
        templates: parsed.data ?? [],
      });
      continue;
    }
    // A collector: executes against a client of the plugins it supports.
    if (typeof definition.execute === "function" && Array.isArray(definition.supportedPlugins)) {
      collectors.push({
        qualifiedId,
        supportedPluginIds: definition.supportedPlugins.flatMap((ref) => pluginIdOf(ref) ?? []),
      });
    }
  }
}, 120_000);

describe("health-check strategy templates", () => {
  test("the harness sees the strategies and their templates", () => {
    expect(malformed).toEqual([]);
    expect(strategies.length).toBeGreaterThan(10);
    expect(strategies.filter((strategy) => strategy.templates.length > 0).length).toBeGreaterThan(10);
  });

  test("every template collector is registered for its strategy", () => {
    const byId = new Map(collectors.map((collector) => [collector.qualifiedId, collector]));
    const problems = strategies.flatMap((strategy) =>
      strategy.templates.flatMap((template) =>
        template.collectors.flatMap(({ collectorId }) => {
          const collector = byId.get(collectorId);
          if (!collector) {
            return [`${strategy.qualifiedId} template "${template.id}": collector "${collectorId}" is not registered (use the fully qualified id)`];
          }
          if (!collector.supportedPluginIds.includes(strategy.transportPluginId)) {
            return [`${strategy.qualifiedId} template "${template.id}": collector "${collectorId}" does not support this strategy`];
          }
          return [];
        }),
      ),
    );
    expect(problems).toEqual([]);
  });

  test("template ids are unique within a strategy", () => {
    const problems = strategies.flatMap((strategy) => {
      const ids = strategy.templates.map((template) => template.id);
      return ids
        .filter((id, index) => ids.indexOf(id) !== index)
        .map((id) => `${strategy.qualifiedId}: template id "${id}" is used twice`);
    });
    expect(problems).toEqual([]);
  });

  test("featured positions are unique across every strategy", () => {
    const seen = new Map<number, string>();
    const problems: string[] = [];
    for (const strategy of strategies) {
      for (const template of strategy.templates) {
        if (template.featuredOrder === undefined) continue;
        const where = `${strategy.qualifiedId}/${template.id}`;
        const other = seen.get(template.featuredOrder);
        if (other) problems.push(`featured ${template.featuredOrder} is used by ${other} and ${where}`);
        seen.set(template.featuredOrder, where);
      }
    }
    expect(problems).toEqual([]);
  });

  test("the built-in featured chips keep their order", () => {
    const featured = strategies
      .flatMap((strategy) =>
        strategy.templates.flatMap((template) =>
          template.featuredOrder === undefined
            ? []
            : [{ position: template.featuredOrder, key: `${strategy.qualifiedId}/${template.id}` }],
        ),
      )
      .toSorted((a, b) => a.position - b.position)
      .map((entry) => entry.key);
    expect(featured).toEqual([
      "healthcheck-http.http/website",
      "healthcheck-http.http/flow",
      "healthcheck-tcp.tcp/port",
      "healthcheck-browser.browser/browser-flow",
      "healthcheck-postgres.postgres/database",
      "healthcheck-tls.tls/certificate",
      "healthcheck-script.script/typescript",
      "healthcheck-script.script/shell",
    ]);
  });
});
