import { describe, expect, it } from "bun:test";
import { readFileSync } from "node:fs";
import path from "node:path";
import { satelliteHooks } from "@checkstack/satellite-common";
import {
  satelliteCapabilityConfigChangedHook,
  satelliteTestRunRequestedHook,
} from "./internal-hooks";

describe("satellite internal hooks", () => {
  it("keeps the cluster-coordination hooks out of the public hook set", () => {
    const publicIds = Object.values(satelliteHooks).map((hook) => hook.id);
    expect(publicIds).not.toContain(satelliteCapabilityConfigChangedHook.id);
    expect(publicIds).not.toContain(satelliteTestRunRequestedHook.id);
  });

  it("never re-exports the internal hooks from the package entry point", () => {
    const entry = readFileSync(path.join(import.meta.dir, "index.ts"), "utf8");
    // An `export ... from "./internal-hooks"` statement (any form) is the leak.
    expect(entry).not.toMatch(
      /export\s+(?:type\s+)?(?:\*|\{[^}]*\})\s*from\s*["']\.\/internal-hooks["']/,
    );
    expect(entry).not.toMatch(/export[^;]*satelliteTestRunRequestedHook/);
    expect(entry).not.toMatch(
      /export[^;]*satelliteCapabilityConfigChangedHook/,
    );
  });
});
