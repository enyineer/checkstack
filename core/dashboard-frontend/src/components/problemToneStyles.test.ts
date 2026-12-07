import { describe, expect, it } from "bun:test";
import type { SystemSignalTone } from "@checkstack/catalog-common";
import {
  problemToneStyles,
  resolveProblemToneStyle,
  signalCountCaption,
} from "./problemToneStyles";

describe("resolveProblemToneStyle", () => {
  it("maps each signal tone onto the colorblind-safe status triad", () => {
    expect(resolveProblemToneStyle("error").dot).toBe("bg-status-down");
    expect(resolveProblemToneStyle("warn").dot).toBe("bg-status-degraded");
    // Porcelain: info is not a status, so it reads neutral.
    expect(resolveProblemToneStyle("info").dot).toBe("bg-muted-foreground");
  });

  it("keeps the accent neutral and gives the pill a text colour", () => {
    const tones: SystemSignalTone[] = ["error", "warn", "info"];
    for (const tone of tones) {
      const style = resolveProblemToneStyle(tone);
      // Porcelain has no coloured stripes: the accent is the neutral rule.
      expect(style.accent).toBe("bg-border");
      // Flat pill: a text colour, no tinted fill.
      expect(style.pill).toContain("text-");
      expect(style.pill).not.toContain("/10");
    }
  });

  it("exposes a label for every tone", () => {
    expect(problemToneStyles.error.label).toBe("Critical");
    expect(problemToneStyles.warn.label).toBe("Degraded");
    expect(problemToneStyles.info.label).toBe("Watch");
  });
});

describe("signalCountCaption", () => {
  it("uses the singular form for exactly one signal", () => {
    expect(signalCountCaption(1)).toBe("signal");
  });

  it("uses the plural form for zero or many signals", () => {
    expect(signalCountCaption(0)).toBe("signals");
    expect(signalCountCaption(2)).toBe("signals");
    expect(signalCountCaption(42)).toBe("signals");
  });
});
