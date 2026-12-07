import { describe, expect, it } from "bun:test";

import {
  baseUtility,
  classifyClassString,
  classifyClassToken,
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
      classifyClassToken("shadow-lg", { allowedShadows: new Set(["shadow-lg"]) }),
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
    expect(classifyClassToken("rounded-full", { allowedClasses })).toBeUndefined();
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
