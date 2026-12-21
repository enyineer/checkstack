import { describe, expect, it } from "bun:test";
import { readFileSync } from "node:fs";
import path from "node:path";
import { Glob } from "bun";

/**
 * Guard: scaffolded plugins ship with display names (the required-name rule).
 * Every plugin-metadata template declares a `title`, and every family template
 * that defines a registered thing carries a human `label` / `displayName`.
 */
const TEMPLATES = path.join(import.meta.dir, "templates");

describe("scaffold templates carry display names", () => {
  it("every plugin-metadata template declares a title", async () => {
    const missing: string[] = [];
    for await (const file of new Glob("**/plugin-metadata.ts.hbs").scan(TEMPLATES)) {
      if (!/\btitle:\s*"/.test(readFileSync(path.join(TEMPLATES, file), "utf8"))) {
        missing.push(file);
      }
    }
    expect(missing).toEqual([]);
  });

  it("every family definition template declares its name", () => {
    const expectations: Array<{ file: string; pattern: RegExp }> = [
      { file: "families/status-widget/backend/src/widget.ts.hbs", pattern: /label:\s*"/ },
      { file: "families/notification-channel/backend/src/strategy.ts.hbs", pattern: /label:\s*"\{\{localTitle\}\}"/ },
      { file: "families/automation-action/backend/src/action.ts.hbs", pattern: /label:\s*"/ },
      { file: "families/auth-strategy/backend/src/strategy.ts.hbs", pattern: /label:\s*"\{\{localTitle\}\}"/ },
      { file: "families/flow-node-type/backend/src/node-type.ts.hbs", pattern: /label:\s*"/ },
      { file: "families/integration-provider/backend/src/provider.ts.hbs", pattern: /label:\s*"\{\{localTitle\}\}"/ },
      { file: "families/speech-engine/backend/src/engines.ts.hbs", pattern: /displayName:\s*"/ },
      { file: "families/storage-backend/backend/src/adapter.ts.hbs", pattern: /label:\s*"\{\{localTitle\}\}"/ },
      { file: "families/secrets-backend/backend/src/env-backend.ts.hbs", pattern: /label:\s*"\{\{localTitle\}\}"/ },
      { file: "families/cache-backend/backend/src/plugin.ts.hbs", pattern: /label\s*=\s*"\{\{localTitle\}\}"/ },
      { file: "families/queue-backend/backend/src/plugin.ts.hbs", pattern: /label\s*=\s*"\{\{localTitle\}\}"/ },
      { file: "families/healthcheck-strategy/backend/src/strategy.ts.hbs", pattern: /label\s*=\s*"/ },
      { file: "families/dashboard-widget/common/src/widget.ts.hbs", pattern: /title:\s*"\{\{localTitle\}\}"/ },
    ];
    const missing = expectations
      .filter(({ file, pattern }) => !pattern.test(readFileSync(path.join(TEMPLATES, file), "utf8")))
      .map(({ file }) => file);
    expect(missing).toEqual([]);
  });
});
