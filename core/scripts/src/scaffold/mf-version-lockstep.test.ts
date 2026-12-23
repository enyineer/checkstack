import { describe, expect, it } from "bun:test";
import { readFileSync } from "node:fs";
import path from "node:path";
import { dependencyRange } from "./dependency-ranges";

/**
 * `@module-federation/vite` is deliberately pinned EXACTLY - in the host
 * (`core/frontend-api`, which owns the federation helper, so a broken
 * upstream release can never ride in on the automerged lock-file-maintenance
 * PR and hold every other security update hostage) and in what a scaffold declares (a scaffolded
 * workspace has no lockfile, so a range there resolves to whatever upstream
 * published minutes ago - exactly how 1.17.1 broke CI). MF is the host<->
 * remote ABI surface, so the two pins MUST be the same version: this guard
 * fails the moment someone bumps one side without the other.
 */
describe("@module-federation/vite pin lockstep", () => {
  const hostPinOf = (): string => {
    const source = readFileSync(
      path.join(__dirname, "../../../frontend-api/package.json"),
      "utf8",
    );
    const match = source.match(/"@module-federation\/vite":\s*"([^"]+)"/);
    if (!match) throw new Error("core/frontend-api declares no @module-federation/vite");
    return match[1]!;
  };

  it("host and plugin template pin the identical exact version", () => {
    const hostPin = hostPinOf();
    // What every template declares (`{{{range "@module-federation/vite"}}}`).
    const templatePin = dependencyRange({ name: "@module-federation/vite" });

    expect(templatePin).toBe(hostPin);
    // An exact pin, not a range: ranges are what let an untested upstream
    // release into a build.
    expect(hostPin).toMatch(/^\d+\.\d+\.\d+$/);
  });
});
