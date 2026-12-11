import { describe, expect, test } from "bun:test";
import { join } from "node:path";
import { z } from "zod";
import { MigrationChain, Versioned } from "../core/common/src/index.ts";
import { captureRegistrations } from "../core/scripts/src/doctor/capture-registrations.ts";

/**
 * Every versioned shape a plugin registers (strategy/collector configs and
 * results, action/trigger configs, integration connections, auth strategy
 * configs, ...) carries a typed migration chain from version 1. The compiler
 * checks that the chain ENDS in the schema's shape; this test checks the
 * chain against DATA:
 *
 *  - every registered `Versioned` (and every auth strategy's
 *    `configVersion`/`configSchema`/`migrations` triple) has a complete
 *    v1 -> current chain, and
 *  - every version-1 example declared on a chain
 *    (`migrationChain<V1>({ examples })`) migrates to a value the current
 *    schema accepts, through the same read path stored rows take.
 *
 * A step that mangles real old data therefore fails CI, not a user's first
 * read after an upgrade.
 */

interface Found {
  path: string;
  versioned: Versioned<unknown>;
}

/** `instanceof`, not duck typing: the walk also meets recording proxies, which claim every key. */
function isVersioned(value: unknown): value is Versioned<unknown> {
  return value instanceof Versioned;
}

/** An auth strategy: a bespoke `{ configVersion, configSchema, migrations }` triple. */
const AuthStrategyShape = z.object({
  configVersion: z.number().int().positive(),
  configSchema: z.instanceof(z.ZodType),
  migrations: z
    .custom<MigrationChain<unknown>>((value) => value instanceof MigrationChain)
    .optional(),
});

const MAX_DEPTH = 3;

function collectVersioned({
  value,
  path,
  depth,
  seen,
  out,
}: {
  value: unknown;
  path: string;
  depth: number;
  seen: Set<object>;
  out: Found[];
}): void {
  if (typeof value !== "object" || value === null) return;
  if (seen.has(value)) return;
  seen.add(value);
  if (isVersioned(value)) {
    out.push({ path, versioned: value });
    return;
  }
  const auth = AuthStrategyShape.safeParse(value);
  if (auth.success) {
    out.push({
      path: `${path}(auth strategy)`,
      versioned: new Versioned<unknown>({
        version: auth.data.configVersion,
        schema: auth.data.configSchema,
        migrations: auth.data.migrations,
      }),
    });
  }
  if (depth >= MAX_DEPTH || Array.isArray(value)) return;
  let keys: string[];
  try {
    keys = Object.keys(value);
  } catch {
    return;
  }
  for (const key of keys) {
    let child: unknown;
    try {
      child = Reflect.get(value, key);
    } catch {
      continue;
    }
    collectVersioned({
      value: child,
      path: `${path}.${key}`,
      depth: depth + 1,
      seen,
      out,
    });
  }
}

describe("registered versioned shapes", () => {
  test("have complete chains, and their declared v1 examples migrate to valid data", async () => {
    const root = join(import.meta.dir, "..");
    const captured = await captureRegistrations({ root });
    const found: Found[] = [];
    const seen = new Set<object>();
    for (const { pluginId, id, definition } of captured.definitions) {
      collectVersioned({
        value: definition,
        path: `${pluginId}.${id}`,
        depth: 0,
        seen,
        out: found,
      });
    }

    const chainProblems: string[] = [];
    const exampleProblems: string[] = [];
    let examplesChecked = 0;
    for (const { path, versioned } of found) {
      const chainProblem = versioned.validateMigrationChainFromV1();
      if (chainProblem) chainProblems.push(`${path}: ${chainProblem}`);
      for (const [index, example] of versioned.migrationExamples.entries()) {
        examplesChecked += 1;
        try {
          await versioned.parseAssumingV1(example);
        } catch (error) {
          exampleProblems.push(
            `${path} example #${index}: ${error instanceof Error ? error.message : String(error)}`,
          );
        }
      }
    }

    expect(chainProblems).toEqual([]);
    expect(exampleProblems).toEqual([]);
    // Guard against the harness silently capturing nothing.
    expect(found.length).toBeGreaterThan(50);
    expect(examplesChecked).toBeGreaterThanOrEqual(MIN_EXAMPLES);
  }, 120_000);
});

/**
 * The migrated definitions that declare examples today (http, dns, ping, tcp,
 * script + execute collector, the auth strategies, jira, script actions).
 * Raise it when you add examples; it only guards against them vanishing.
 */
const MIN_EXAMPLES = 12;
