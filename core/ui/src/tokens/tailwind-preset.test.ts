import { describe, expect, it } from "bun:test";
import preset from "../../tailwind-preset.js";
import { porcelainCssVariables } from "./porcelain";

interface PresetShape {
  theme: {
    extend: {
      colors: Record<string, unknown>;
      borderRadius: Record<string, string>;
      boxShadow: Record<string, string>;
      fontFamily: Record<string, string[]>;
      fontWeight: Record<string, string>;
    };
  };
}

const extend = (preset as unknown as PresetShape).theme.extend;

function collectVarRefs({ value }: { value: unknown }): string[] {
  if (typeof value === "string") {
    return [...value.matchAll(/var\(--([\w-]+)\)/g)].map((m) => m[1]);
  }
  if (value && typeof value === "object") {
    return Object.values(value).flatMap((v) => collectVarRefs({ value: v }));
  }
  return [];
}

describe("porcelain tailwind preset", () => {
  it("has no aurora colour", () => {
    expect(extend.colors.aurora).toBeUndefined();
  });

  it("every colour it names exists in the generated token set", () => {
    const defined = new Set(
      porcelainCssVariables({ theme: "light" }).map((e) => e.name),
    );
    for (const ref of collectVarRefs({ value: extend.colors })) {
      expect(defined.has(ref)).toBe(true);
    }
  });

  it("clamps radius to 4px controls and 6px cards", () => {
    expect(extend.borderRadius.md).toBe("var(--radius-control)");
    expect(extend.borderRadius.lg).toBe("var(--radius-card)");
    expect(extend.borderRadius["2xl"]).toBe("var(--radius-card)");
  });

  it("kills resting shadows and shares one floating shadow", () => {
    expect(extend.boxShadow.sm).toBe("none");
    expect(extend.boxShadow.DEFAULT).toBe("none");
    expect(extend.boxShadow.md).toBe("none");
    expect(extend.boxShadow.lg).toBe("var(--shadow-float)");
    expect(extend.boxShadow.xl).toBe("var(--shadow-float)");
  });

  it("uses the Atkinson stacks and maps semibold to 700", () => {
    expect(extend.fontFamily.sans).toEqual(["var(--font-sans)"]);
    expect(extend.fontFamily.mono).toEqual(["var(--font-mono)"]);
    expect(extend.fontWeight.semibold).toBe("700");
  });
});
