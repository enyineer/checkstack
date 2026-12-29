/**
 * Every reactive entity kind in the repository says who may read it
 * (`readRequires`): its changes start automations and conditions read its state
 * on behalf of a service account. A kind without it is left out of conditions.
 */
import { describe, expect, it } from "bun:test";
import { Glob } from "bun";
import path from "node:path";

const root = path.resolve(import.meta.dir, "..");
const DECLARATION = /defineEntityType\(\{[\s\S]*?\n\}\);/g;

describe("entity kinds", () => {
  it("all declare who may read them", async () => {
    const found: string[] = [];
    const missing: string[] = [];
    for await (const file of new Glob("{core,plugins}/*-backend/src/**/*.ts").scan(root)) {
      if (file.endsWith(".test.ts")) continue;
      const source = await Bun.file(path.join(root, file)).text();
      for (const [declaration] of source.matchAll(DECLARATION)) {
        found.push(file);
        if (!declaration.includes("readRequires")) missing.push(file);
      }
    }
    expect(found.length).toBeGreaterThanOrEqual(9);
    expect(missing).toEqual([]);
  });
});
