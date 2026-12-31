import { describe, expect, it } from "bun:test";
import { readdirSync, readFileSync, existsSync } from "node:fs";
import path from "node:path";

/**
 * Guard for a leak that shipped once: the embed widgets read record data with
 * the trusted SERVICE client (`context.rpcClient`) and filtered by system id
 * only. A service principal is exempt from every per-record read filter
 * (team-private incidents and maintenance, per-kind problem gates, per-check
 * run rules, anomaly and dashboard visibility), so a viewer saw records
 * Checkstack's own UI hides from them.
 *
 * Every widget therefore reads through `context.userClient` (the viewer's own
 * client). No `embed-widget.ts` of any plugin may touch `context.rpcClient`.
 * If a widget genuinely needs a non-viewer read, add the plugin to ALLOWED with
 * the reason, so the exception is a reviewed decision.
 */
const ALLOWED = new Set<string>([]);

const coreDir = path.resolve(import.meta.dir, "..", "..");

describe("embed widgets never read with the service client", () => {
  const files = readdirSync(coreDir)
    .map((name) => path.join(coreDir, name, "src", "embed-widget.ts"))
    .filter((file) => existsSync(file));

  it("finds the widget files", () => {
    expect(files.length).toBeGreaterThanOrEqual(7);
  });

  for (const file of files) {
    const plugin = path.basename(path.dirname(path.dirname(file)));
    it(`${plugin} reads through context.userClient only`, () => {
      if (ALLOWED.has(plugin)) return;
      const source = readFileSync(file, "utf8");
      expect(source.includes("context.rpcClient")).toBe(false);
    });
  }
});
