import { describe, expect, it } from "bun:test";
import { Glob } from "bun";
import { findUngatedTips } from "./tip-gate-audit.logic";

describe("findUngatedTips", () => {
  it("flags a tip with an action and no gate", () => {
    const source = `<TipBanner plugin={p} id="a" title="t" action={{ label: "Add", onClick: go }} />`;
    expect(findUngatedTips({ file: "x.tsx", source })).toEqual([
      { file: "x.tsx", line: 1, tag: "TipBanner", problem: "missing-gate" },
    ]);
  });

  it("accepts a procedure gate and an open gate with a reason", () => {
    const source = [
      `<Tip plugin={p} id="a" title="t" gate={{ procedure: fooContract.create }}><b/></Tip>`,
      `<TipBanner plugin={p} id="b" title="t" gate={{ open: "Explains a concept only." }} />`,
    ].join("\n");
    expect(findUngatedTips({ file: "x.tsx", source })).toEqual([]);
  });

  it("rejects an open gate without a real reason", () => {
    const source = `<Tip plugin={p} id="a" title="t" gate={{ open: "" }}><b/></Tip>`;
    expect(findUngatedTips({ file: "x.tsx", source })[0]?.problem).toBe(
      "open-without-reason",
    );
  });

  it("ignores a gate that only appears inside another prop", () => {
    const source = `<Tip plugin={p} id="a" title="t" description={<i gate={{x:1}}/>}><b/></Tip>`;
    expect(findUngatedTips({ file: "x.tsx", source })).toHaveLength(1);
  });

  it("does not confuse TipBanner with Tip or other tags", () => {
    expect(
      findUngatedTips({ file: "x.tsx", source: `<TipsSettings />` }),
    ).toEqual([]);
  });
});

describe("every tip in the repo declares who it is for", () => {
  it("has no ungated <Tip> or <TipBanner>", async () => {
    const findings = [];
    let scanned = 0;
    for (const pattern of [
      "core/*-frontend/src/**/*.tsx",
      "plugins/*-frontend/src/**/*.tsx",
    ]) {
      for await (const file of new Glob(pattern).scan({
        cwd: `${import.meta.dir}/../../..`,
      })) {
        if (
          file.startsWith("core/tips-frontend/") ||
          file.endsWith(".test.tsx") ||
          file.includes("/stories/")
        ) {
          continue;
        }
        scanned++;
        const source = await Bun.file(
          `${import.meta.dir}/../../../${file}`,
        ).text();
        findings.push(...findUngatedTips({ file, source }));
      }
    }
    expect(scanned).toBeGreaterThan(50);
    expect(findings).toEqual([]);
  });
});
