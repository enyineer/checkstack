import { describe, expect, it } from "bun:test";
import { readFileSync } from "node:fs";
import path from "node:path";
import { Glob } from "bun";

/**
 * A plain TanStack `QueryClient` drops an invalidation that arrives during a
 * query's first load, so a page keeps showing the older answer. The app must
 * create its client with `AppQueryClient` from `@checkstack/frontend-api/host`, and so
 * must the harness plugin tests render in.
 */
const ROOT = path.resolve(import.meta.dir, "..");
const createsPlainClient = (source: string): boolean => /\bnew QueryClient\b/.test(source);

describe("the app's query client", () => {
  it("recognizes a plain client", () => {
    expect(createsPlainClient("const c = new QueryClient({});")).toBe(true);
    expect(createsPlainClient("const c = new AppQueryClient({});")).toBe(false);
  });

  it("is an AppQueryClient everywhere outside tests and stories", async () => {
    const offenders: string[] = [];
    let scanned = 0;
    for await (const file of new Glob("{core,plugins}/*/src/**/*.{ts,tsx}").scan({ cwd: ROOT })) {
      if (/\.(test|stories)\.tsx?$|\/testing\//.test(file)) continue;
      scanned += 1;
      if (createsPlainClient(readFileSync(path.join(ROOT, file), "utf8"))) offenders.push(file);
    }
    expect(scanned).toBeGreaterThan(1000);
    expect(offenders).toEqual([]);
  });

  it("is reached by the app shell and the test tools only", async () => {
    const mayImport = /^core\/(frontend|frontend-api|test-utils-frontend)\//;
    const offenders: string[] = [];
    for await (const file of new Glob("{core,plugins}/*/src/**/*.{ts,tsx}").scan({ cwd: ROOT })) {
      if (/\.(test|stories)\.tsx?$/.test(file) || mayImport.test(file)) continue;
      const source = readFileSync(path.join(ROOT, file), "utf8");
      if (source.includes('"@checkstack/frontend-api/host"')) offenders.push(file);
    }
    expect(offenders).toEqual([]);
  });
});
