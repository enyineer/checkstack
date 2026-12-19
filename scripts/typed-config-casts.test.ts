import { describe, expect, it } from "bun:test";
import fs from "node:fs";
import path from "node:path";

/**
 * Guard for the type-safety rule (`.claude/rules/type-safety.md`): integration
 * connection configs and notification strategy configs/payloads are typed from
 * and parsed through their schemas, never cast. These casts silenced exactly
 * the shape mismatches the compiler should report:
 *
 * - `connection.config as JiraConnectionConfig` (use
 *   `connectionStore.getConnectionForProvider` / a typed
 *   `GetConnectionOptionsParams<T>`),
 * - a caller-chosen `strategyService.getStrategyConfig<T>` (use
 *   `getStrategyConfig({ strategy })`),
 * - `item.payload as unknown as NotificationPayload` on stored rows (parse with
 *   the payload schema),
 * - a cast of a provider / strategy to an erased generic (use
 *   `defineIntegrationProvider` / `defineNotificationStrategy`).
 *
 * Scans production sources (tests may build fakes with casts).
 */
const ROOT = path.join(import.meta.dir, "..");

const FORBIDDEN: Array<{ pattern: RegExp; fix: string }> = [
  {
    pattern: /\b(?:connection|conn)\w*\.(?:config|configPreview)\s+as\s+(?!const\b)/,
    fix: "read the connection with connectionStore.getConnectionForProvider (or a typed GetConnectionOptionsParams<T>) or parse it with the connection schema",
  },
  {
    pattern: /\bstrategyService\.(?:get|set)\w*Config</,
    fix: "pass the strategy: getStrategyConfig({ strategy }) infers the type from its schema",
  },
  {
    pattern: /\bas\s+(?:unknown\s+as\s+)?NotificationPayload\b/,
    fix: "parse stored payloads with HeldNotificationPayloadSchema",
  },
  {
    pattern:
      /\bas\s+(?:unknown\s+as\s+)?(?:IntegrationProvider|RegisteredIntegrationProvider|NotificationStrategy|RegisteredNotificationStrategy)</,
    fix: "erase at the registry boundary with defineIntegrationProvider / defineNotificationStrategy",
  },
];

function productionSources(): string[] {
  const files: string[] = [];
  const walk = (dir: string): void => {
    for (const entry of fs.readdirSync(dir, { withFileTypes: true })) {
      if (entry.name === "node_modules" || entry.name.startsWith(".")) continue;
      const full = path.join(dir, entry.name);
      if (entry.isDirectory()) {
        if (entry.name === "generated") continue;
        walk(full);
      } else if (
        /\.tsx?$/.test(entry.name) &&
        !/\.(?:test|it\.test|spec)\.tsx?$/.test(entry.name) &&
        !entry.name.endsWith(".d.ts")
      ) {
        files.push(full);
      }
    }
  };
  for (const top of ["core", "plugins"]) {
    for (const pkg of fs.readdirSync(path.join(ROOT, top))) {
      const src = path.join(ROOT, top, pkg, "src");
      if (fs.existsSync(src)) walk(src);
    }
  }
  return files;
}

describe("typed config casts", () => {
  it("no production source casts a connection / strategy config, payload or erased definition", () => {
    const offenders = productionSources().flatMap((file) =>
      fs
        .readFileSync(file, "utf8")
        .split("\n")
        .flatMap((line, index) =>
          FORBIDDEN.filter(({ pattern }) => pattern.test(line)).map(
            ({ fix }) =>
              `${path.relative(ROOT, file)}:${index + 1}: ${line.trim()} -> ${fix}`,
          ),
        ),
    );
    expect(offenders).toEqual([]);
  });

  it("flags each forbidden shape", () => {
    const samples = [
      "const config = connection.config as JiraConnectionConfig;",
      "const preview = connection.configPreview as Partial<X>;",
      "await strategyService.getStrategyConfig<SmtpConfig>(id);",
      "items.map((i) => i.payload as unknown as NotificationPayload)",
      "register(provider as IntegrationProvider<unknown>)",
      "...(strategy as NotificationStrategy<unknown, unknown, unknown>)",
    ];
    for (const sample of samples) {
      expect(FORBIDDEN.some(({ pattern }) => pattern.test(sample))).toBe(true);
    }
    expect(
      FORBIDDEN.some(({ pattern }) =>
        pattern.test("const { config } = connection;"),
      ),
    ).toBe(false);
  });
});
