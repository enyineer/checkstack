import { describe, expect, it } from "bun:test";
import { loadDrizzleKit } from "./drizzle-kit";

describe("loadDrizzleKit", () => {
  it("leaves arrays and strings as other code expects them", async () => {
    const kit = await loadDrizzleKit({ dir: import.meta.dir });
    expect(typeof kit.generateDrizzleJson).toBe("function");
    const seen: string[] = [];
    for (const key in ["only"]) seen.push(key);
    expect(seen).toEqual(["0"]);
    expect(Object.keys(String.prototype)).toEqual([]);
  });
});
