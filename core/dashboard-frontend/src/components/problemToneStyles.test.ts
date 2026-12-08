import { describe, expect, it } from "bun:test";
import {
  signalStatusKind,
  type SystemSignalTone,
} from "@checkstack/catalog-common";
import {
  problemToneStyles,
  resolveProblemToneStyle,
  signalCountCaption,
} from "./problemToneStyles";

describe("resolveProblemToneStyle", () => {
  it("maps each signal tone onto a Porcelain status kind", () => {
    expect(resolveProblemToneStyle("error").status).toBe("down");
    expect(resolveProblemToneStyle("warn").status).toBe("degraded");
    // Porcelain: info is not a status, so it reads neutral (no glyph).
    expect(resolveProblemToneStyle("info").status).toBe("neutral");
  });

  it("agrees with catalog's signalStatusKind for every tone", () => {
    const tones: SystemSignalTone[] = ["error", "warn", "info"];
    for (const tone of tones) {
      expect(resolveProblemToneStyle(tone).status).toBe(
        signalStatusKind({ signal: { tone } }),
      );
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
