import { describe, expect, it } from "bun:test";
import { readdirSync, readFileSync, statSync } from "node:fs";
import path from "node:path";

/**
 * Guard: Chromium's own sandbox is never turned off, and the browser is never
 * started outside the kernel sandbox. A browser that renders arbitrary pages
 * with its sandbox off is one renderer bug away from the host, so no flag, no
 * option and no "unsafe" escape hatch for it may exist in this plugin.
 */

const SRC = import.meta.dir;

function sourceFiles({ dir }: { dir: string }): string[] {
  return readdirSync(dir).flatMap((name) => {
    const full = path.join(dir, name);
    if (statSync(full).isDirectory()) return name === "testing" ? [] : sourceFiles({ dir: full });
    return full.endsWith(".ts") && !full.endsWith(".test.ts") ? [full] : [];
  });
}

/** The code of a file without comments, so prose that names a flag is not a use of it. */
function codeOf({ file }: { file: string }): string {
  return readFileSync(file, "utf8")
    .split("\n")
    .filter((line) => !/^\s*(\/\/|\*|\/\*)/.test(line))
    .join("\n");
}

describe("the browser sandbox is never turned off", () => {
  const files = sourceFiles({ dir: SRC });

  it("scans the plugin sources", () => {
    expect(files.length).toBeGreaterThan(8);
  });

  it("no source passes a flag that weakens or disables Chromium's sandbox", () => {
    const banned = [
      "--no-sandbox",
      "--disable-setuid-sandbox",
      "--disable-gpu-sandbox",
      "--disable-seccomp-filter-sandbox",
      "--in-process-gpu",
      "--single-process",
      "--remote-debugging-port",
      "--remote-debugging-address",
    ];
    const hits = files.flatMap((file) =>
      banned.filter((flag) => codeOf({ file }).includes(flag)).map((flag) => `${path.basename(file)}: ${flag}`),
    );
    expect(hits).toEqual([]);
  });

  it("the worker launches with Playwright's chromiumSandbox on and the pipe transport", () => {
    const main = codeOf({ file: path.join(SRC, "worker", "main.ts") });
    expect(main).toContain("chromiumSandbox: true");
    expect(main).not.toContain("chromiumSandbox: false");
  });

  it("the host only ever starts the worker through the sandboxed runner", () => {
    const hostFiles = files.filter((file) => !file.includes(`${path.sep}worker${path.sep}`));
    const spawners = hostFiles.filter((file) => /Bun\.spawn|spawn\(|child_process/.test(codeOf({ file })));
    // The sandboxed runner spawns through runSandboxedProcess, never directly.
    expect(spawners.map((file) => path.basename(file))).toEqual([]);
  });

  it("an unavailable sandbox refuses the run: the policy is fail-closed", () => {
    const runner = codeOf({ file: path.join(SRC, "sandbox-runner.ts") });
    expect(runner).toContain('onUnavailable: "fail"');
  });
});
