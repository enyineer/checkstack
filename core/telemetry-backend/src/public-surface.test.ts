import { describe, expect, it } from "bun:test";
import fs from "node:fs";
import path from "node:path";

/**
 * Guard: telemetry-backend's entry file exports only the plugin (its default
 * export). The contract (extension points, definition types, hooks, services)
 * lives in `@checkstack/telemetry-backend-api`; the internal hooks
 * (`telemetry.source.reconcile-requested`) and registry implementations stay
 * unexported. A contributor that imports a named symbol from
 * `@checkstack/telemetry-backend` would drag the whole platform in again.
 */
describe("telemetry-backend public surface", () => {
  const entry = fs.readFileSync(path.join(import.meta.dir, "index.ts"), "utf8");

  it("re-exports nothing from sibling modules", () => {
    expect(entry).not.toMatch(/^export\s+(\*|\{|type\s*\{)[^;]*from\s+["']\./m);
  });

  it("declares no named exports besides the default plugin", () => {
    const named = [
      ...entry.matchAll(
        /^export\s+(?!default)(const|function|class|interface|type|enum)\s+(\w+)/gm,
      ),
    ];
    expect(named.map((match) => match[2])).toEqual([]);
  });

  it("keeps the reconcile hook internal (not in the api package)", () => {
    const api = fs.readFileSync(
      path.join(import.meta.dir, "../../telemetry-backend-api/src/hooks.ts"),
      "utf8",
    );
    expect(api).not.toContain("reconcile-requested");
  });
});
