import { afterEach, describe, expect, it } from "bun:test";
import { mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import path from "node:path";
import { findPublicRemotes, unbuiltPublicRemotes } from "./public-remotes.logic";

const REPO = path.resolve(import.meta.dir, "..");
const roots: string[] = [];
afterEach(() => {
  for (const root of roots.splice(0)) rmSync(root, { recursive: true, force: true });
});

function repoWith(packages: Record<string, { publicRemote?: boolean; built?: boolean }>): string {
  const root = mkdtempSync(path.join(tmpdir(), "public-remotes-"));
  roots.push(root);
  for (const [name, { publicRemote, built }] of Object.entries(packages)) {
    const dir = path.join(root, "core", name);
    mkdirSync(path.join(dir, "dist"), { recursive: true });
    writeFileSync(path.join(dir, "package.json"), JSON.stringify({ name, checkstack: { publicRemote } }));
    if (built) writeFileSync(path.join(dir, "dist", "mf-manifest.json"), "{}");
  }
  return root;
}

describe("public remotes", () => {
  it("names the ones that were never built", () => {
    const root = repoWith({ a: { publicRemote: true, built: true }, b: { publicRemote: true }, c: {} });
    expect(findPublicRemotes({ root }).map(({ name }) => name)).toEqual(["a", "b"]);
    expect(unbuiltPublicRemotes({ root })).toEqual(["b"]);
  });

  it("finds the ones that draw the status page blocks of this repo", () => {
    expect(findPublicRemotes({ root: REPO }).map(({ name }) => name)).toEqual(
      expect.arrayContaining([
        "@checkstack/healthcheck-frontend",
        "@checkstack/incident-frontend",
        "@checkstack/maintenance-frontend",
      ]),
    );
  });

  it("are required by the end-to-end server, which else shows public pages without blocks", () => {
    const launcher = readFileSync(path.join(REPO, "core/e2e/scripts/start-e2e-server.ts"), "utf8");
    expect(launcher).toContain("unbuiltPublicRemotes({ root: repoRoot })");
  });
});
