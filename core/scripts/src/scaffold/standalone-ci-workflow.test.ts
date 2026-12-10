import { afterEach, describe, expect, test } from "bun:test";
import { mkdtempSync, readFileSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import path from "node:path";
import { scaffoldStandaloneRoot } from "./scaffold-plugin";

const roots: string[] = [];

afterEach(() => {
  for (const root of roots.splice(0)) {
    rmSync(root, { recursive: true, force: true });
  }
});

describe("standalone root CI workflow", () => {
  test("runs doctor, compat, typecheck, lint and test with SHA-pinned actions", () => {
    const rootDir = mkdtempSync(path.join(tmpdir(), "standalone-root-"));
    roots.push(rootDir);
    scaffoldStandaloneRoot({
      rootDir,
      baseName: "demo",
      description: "Demo plugin",
    });
    const workflow = readFileSync(
      path.join(rootDir, ".github", "workflows", "ci.yml"),
      "utf8",
    );

    for (const step of [
      "checkstack-scripts doctor",
      "checkstack-scripts compat",
      "bun run typecheck",
      "bun run lint",
      "bun run test",
    ]) {
      expect(workflow).toContain(step);
    }
    // Every `uses:` is pinned to a full commit SHA.
    const uses = [...workflow.matchAll(/uses:\s*(\S+)/g)].map(
      (match) => match[1] ?? "",
    );
    expect(uses.length).toBeGreaterThanOrEqual(2);
    for (const ref of uses) {
      expect(ref).toMatch(/@[0-9a-f]{40}$/);
    }
  });
});
