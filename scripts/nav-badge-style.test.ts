/**
 * Guard (UX critic L8): every sidebar (IA) badge renders through the shared
 * `NavBadge`, so Home and Incidents badges look alike.
 */
import { describe, expect, it } from "bun:test";
import { Glob } from "bun";

const ROOT = `${import.meta.dir}/..`;

describe("sidebar badges", () => {
  it("render through NavBadge", async () => {
    const offenders: string[] = [];
    let found = 0;
    const glob = new Glob("{core,plugins}/*-frontend/src/**/*.tsx");
    for await (const file of glob.scan({ cwd: ROOT })) {
      if (/\.(test|stories)\./.test(file)) continue;
      const source = await Bun.file(`${ROOT}/${file}`).text();
      if (!/React\.FC<(IaBadgeContext|SlotContext<typeof IaBadgeSlot>)>/.test(source)) {
        continue;
      }
      found += 1;
      if (!source.includes("<NavBadge")) offenders.push(file);
    }
    expect(found).toBeGreaterThan(1);
    expect(offenders).toEqual([]);
  });
});
