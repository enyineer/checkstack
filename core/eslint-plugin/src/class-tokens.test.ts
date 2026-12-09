import { describe, expect, it } from "bun:test";

import {
  baseUtility,
  classifyClassString,
  classifyClassToken,
  classifyEyebrow,
  findEmoji,
  findHardcodedColor,
  looksLikeClassString,
} from "./class-tokens.mjs";

const family = (token: string) => classifyClassToken(token)?.family;

describe("baseUtility", () => {
  it("strips variants, important and negative markers", () => {
    expect(baseUtility("dark:hover:bg-violet-500")).toBe("bg-violet-500");
    expect(baseUtility("!shadow-lg")).toBe("shadow-lg");
    expect(baseUtility("md:-to-x")).toBe("to-x");
    expect(baseUtility("shadow-lg!")).toBe("shadow-lg");
  });

  it("keeps colons inside arbitrary values", () => {
    expect(baseUtility("[&:hover]:bg-[#fff]")).toBe("bg-[#fff]");
    expect(baseUtility("group-hover/item:text-blue-500")).toBe("text-blue-500");
  });
});

describe("classifyClassToken", () => {
  it("allows token classes", () => {
    for (const token of [
      "bg-surface",
      "text-ink",
      "border-border",
      "text-muted-foreground",
      "bg-status-up",
      "text-status-down-text",
      "rounded-md",
      "rounded-lg",
      "shadow-float",
      "shadow-none",
      "border-l",
      "border-l-0",
      "border-l-1",
      "animate-in",
      "fade-in-0",
      "slide-in-from-top-2",
      "bg-[hsl(var(--surface))]",
      "text-[13px]",
      "w-[#not-a-colour",
      "",
    ]) {
      expect({ token, result: classifyClassToken(token) }).toEqual({
        token,
        result: undefined,
      });
    }
  });

  it("flags gradients and gradient stops", () => {
    expect(family("bg-gradient-to-r")).toBe("gradient");
    expect(family("bg-linear-to-b")).toBe("gradient");
    expect(family("bg-radial")).toBe("gradient");
    expect(family("from-surface-2")).toBe("gradient");
    expect(family("via-transparent")).toBe("gradient");
    expect(family("dark:to-violet-500/10")).toBe("gradient");
  });

  it("flags shadows except the floating token", () => {
    expect(family("shadow")).toBe("shadow");
    expect(family("shadow-sm")).toBe("shadow");
    expect(family("hover:shadow-xl")).toBe("shadow");
    expect(family("shadow-[0_10px_30px_-14px_rgba(0,0,0,0.5)]")).toBe("shadow");
    expect(family("shadow-primary/20")).toBe("shadow");
    expect(family("drop-shadow-md")).toBe("shadow");
    expect(family("shadow-float")).toBeUndefined();
    expect(
      classifyClassToken("shadow-lg", {
        allowedShadows: new Set(["shadow-lg"]),
      }),
    ).toBeUndefined();
  });

  it("flags blur filters", () => {
    expect(family("backdrop-blur")).toBe("blur");
    expect(family("backdrop-blur-sm")).toBe("blur");
    expect(family("blur-3xl")).toBe("blur");
    expect(family("blur")).toBe("blur");
  });

  it("flags glow and aurora tokens", () => {
    expect(family("animate-pulse-glow")).toBe("glow");
    expect(family("shadow-glow")).toBe("glow");
    expect(family("aurora-blob")).toBe("aurora");
    expect(family("text-aurora-2")).toBe("aurora");
  });

  it("flags raw palette colours with a hue-specific suggestion", () => {
    expect(classifyClassToken("bg-violet-500")).toEqual({
      family: "paletteColor",
      token: "bg-violet-500",
      suggestion: expect.stringContaining("text-link"),
    });
    expect(classifyClassToken("text-red-600")?.suggestion).toContain(
      "status-down",
    );
    expect(classifyClassToken("text-emerald-500")?.suggestion).toContain(
      "status-up",
    );
    expect(classifyClassToken("bg-amber-100")?.suggestion).toContain(
      "status-degraded",
    );
    expect(classifyClassToken("border-zinc-200")?.suggestion).toContain(
      "neutral",
    );
    expect(family("dark:bg-blue-950/40")).toBe("paletteColor");
    expect(family("ring-sky-400")).toBe("paletteColor");
    expect(family("border-t-slate-50")).toBe("paletteColor");
    expect(family("fill-indigo-300")).toBe("paletteColor");
    expect(family("text-white")).toBe("paletteColor");
    expect(family("bg-black/40")).toBe("paletteColor");
  });

  it("flags arbitrary colour values", () => {
    expect(family("bg-[#123456]")).toBe("arbitraryColor");
    expect(family("text-[#fff]")).toBe("arbitraryColor");
    expect(family("fill-[rgb(0_0_0)]")).toBe("arbitraryColor");
    expect(family("bg-[hsl(262,83%,58%)]")).toBe("arbitraryColor");
  });

  it("flags rounded-full in every side form", () => {
    expect(family("rounded-full")).toBe("roundedFull");
    expect(family("rounded-l-full")).toBe("roundedFull");
    expect(family("rounded-tr-full")).toBe("roundedFull");
    expect(family("rounded-fully")).toBeUndefined();
  });

  it("flags thick left-border stripes", () => {
    expect(family("border-l-4")).toBe("stripe");
    expect(family("border-l-2")).toBe("stripe");
    expect(family("border-s-4")).toBe("stripe");
    expect(family("border-l-[3px]")).toBe("stripe");
  });

  it("flags infinite animations", () => {
    expect(family("animate-pulse")).toBe("animation");
    expect(family("animate-spin")).toBe("animation");
    expect(family("animate-ping")).toBe("animation");
    expect(family("motion-safe:animate-bounce")).toBe("animation");
  });

  it("honours allowedClasses for the full token or its base", () => {
    const allowedClasses = new Set(["rounded-full"]);
    expect(
      classifyClassToken("rounded-full", { allowedClasses }),
    ).toBeUndefined();
    expect(
      classifyClassToken("md:rounded-full", { allowedClasses }),
    ).toBeUndefined();
  });
});

describe("classifyClassString", () => {
  it("returns one violation per offending token", () => {
    const result = classifyClassString(
      "flex gap-2 bg-gradient-to-r from-violet-500 shadow-lg rounded-full",
    );
    expect(result.map((violation) => violation.family)).toEqual([
      "gradient",
      "gradient",
      "shadow",
      "roundedFull",
    ]);
  });

  it("handles extra whitespace", () => {
    expect(classifyClassString("  \n bg-surface   text-ink \t")).toEqual([]);
  });
});

describe("looksLikeClassString", () => {
  it("accepts utility strings", () => {
    expect(looksLikeClassString("flex items-center gap-2")).toBe(true);
    expect(looksLikeClassString("hover:bg-surface md:p-4")).toBe(true);
    expect(looksLikeClassString("rounded-xl")).toBe(true);
    expect(
      looksLikeClassString("bg-gradient-to-r from-violet-500 to-fuchsia-500"),
    ).toBe(true);
  });

  it("rejects prose, URLs, ids and plain words", () => {
    expect(looksLikeClassString("Move to-do items from the list")).toBe(false);
    expect(looksLikeClassString("https://example.com/text-sm bg-red-500")).toBe(
      false,
    );
    expect(looksLikeClassString("/health-checks/text-sm")).toBe(false);
    expect(looksLikeClassString("blur")).toBe(false);
    expect(looksLikeClassString("uppercase")).toBe(false);
    expect(looksLikeClassString("from-here to-there")).toBe(false);
    expect(looksLikeClassString("health-check-runs")).toBe(false);
    expect(looksLikeClassString("Text size: text-sm is the default.")).toBe(
      false,
    );
  });
});

describe("classifyEyebrow", () => {
  const run = (value: string) => classifyEyebrow(value.split(/\s+/));

  it("flags uppercase with small text or wide tracking", () => {
    expect(run("uppercase text-xs")?.family).toBe("eyebrow");
    expect(run("uppercase tracking-wider")?.family).toBe("eyebrow");
    expect(run("uppercase text-[10px]")?.family).toBe("eyebrow");
  });

  it("flags the mono eyebrow (mono + wide tracking + small or uppercase)", () => {
    expect(run("font-mono uppercase tracking-widest")?.family).toBe("eyebrow");
    expect(run("font-mono text-xs tracking-wider")?.family).toBe("eyebrow");
  });

  it("allows code-like monospace uppercase tokens", () => {
    expect(run("font-mono text-xs uppercase")).toBeUndefined();
    expect(run("uppercase font-mono")).toBeUndefined();
  });

  it("ignores big uppercase and plain small text", () => {
    expect(run("uppercase text-lg")).toBeUndefined();
    expect(run("text-xs tracking-normal")).toBeUndefined();
  });
});

describe("findEmoji", () => {
  it("finds pictographs", () => {
    expect(findEmoji("Goal \u{1F3AF}")).toBe("\u{1F3AF}");
    expect(findEmoji("\u26A0\uFE0F careful")).toBeDefined();
    expect(findEmoji("\u2705 ok")).toBe("\u2705");
  });

  it("ignores typographic symbols", () => {
    expect(
      findEmoji("a \u2192 b \u2022 c \u2713 \u00A9 \u2014 ..."),
    ).toBeUndefined();
  });
});

describe("findHardcodedColor", () => {
  it("finds whole hex / rgb values and css declarations", () => {
    expect(findHardcodedColor("#7c3aed")).toBe("#7c3aed");
    expect(findHardcodedColor("#fff")).toBe("#fff");
    expect(findHardcodedColor("rgb(0, 0, 0)")).toBeDefined();
    expect(findHardcodedColor("color: #7c3aed; padding: 4px")).toBeDefined();
  });

  it("ignores variables, prose and non-colour hashes", () => {
    expect(findHardcodedColor("hsl(var(--ink))")).toBeUndefined();
    expect(findHardcodedColor("#section-title")).toBeUndefined();
    expect(findHardcodedColor("Use #7c3aed as the brand")).toBeUndefined();
  });
});

describe("new token families", () => {
  it("flags large radii but not rounded-lg", () => {
    expect(classifyClassToken("rounded-2xl")?.family).toBe("largeRadius");
    expect(classifyClassToken("md:rounded-b-xl")?.family).toBe("largeRadius");
    expect(classifyClassToken("rounded-lg")).toBeUndefined();
  });

  it("flags tinted primary fills but not solid or hover", () => {
    expect(classifyClassToken("bg-primary/10")?.family).toBe("primaryFill");
    expect(classifyClassToken("bg-primary")).toBeUndefined();
    expect(classifyClassToken("hover:bg-primary/90")).toBeUndefined();
    expect(classifyClassToken("text-primary/80")).toBeUndefined();
  });
});

describe("linear-time scans (no polynomial backtracking)", () => {
  it("classifies a pathological variant chain quickly and correctly", () => {
    const hostile = `${":data-[".repeat(20_000)}bg-primary/10`;
    const started = performance.now();
    classifyClassToken(hostile);
    expect(performance.now() - started).toBeLessThan(200);
    expect(
      classifyClassToken("data-[state=open]:bg-primary/10"),
    ).toBeUndefined();
    expect(classifyClassToken("group-hover/row:bg-primary/10")).toBeUndefined();
    expect(classifyClassToken("md:bg-primary/10")?.family).toBe("primaryFill");
  });

  it("finds a hex in a style string quickly and keeps the snippet shape", () => {
    const hostile = "fill".repeat(50_000);
    const started = performance.now();
    expect(findHardcodedColor(hostile)).toBeUndefined();
    expect(performance.now() - started).toBeLessThan(200);
    expect(findHardcodedColor("padding: 4px; --brand-color: #7c3aed")).toBe(
      "lor: #7c3aed",
    );
    expect(findHardcodedColor("margin: #fff")).toBeUndefined();
  });
});
