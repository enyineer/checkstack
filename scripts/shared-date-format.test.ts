/**
 * Guard (UX critic L12): dates in the UI go through the shared formatters
 * (`formatDate` / `formatDateTime` from `@checkstack/ui`), which apply the
 * user's time zone and one style ("Dec 11, 2026"). A bare
 * `toLocaleDateString()` printed "12/11/2026" next to "Dec 11, 2026".
 *
 * healthcheck-frontend is reworked on a parallel branch and joins the scan
 * once that lands.
 */
import { describe, expect, it } from "bun:test";
import { Glob } from "bun";

const ROOT = `${import.meta.dir}/..`;
const BARE = /\.toLocale(Date|Time)?String\(\)/;

describe("shared date formatting", () => {
  it("has no bare toLocale*String() in frontends", async () => {
    const offenders: string[] = [];
    const glob = new Glob("{core,plugins}/*-frontend/src/**/*.{ts,tsx}");
    for await (const file of glob.scan({ cwd: ROOT })) {
      if (/\.(test|stories)\.|healthcheck-frontend/.test(file)) continue;
      const source = await Bun.file(`${ROOT}/${file}`).text();
      if (BARE.test(source)) offenders.push(file);
    }
    expect(offenders).toEqual([]);
  });
});
