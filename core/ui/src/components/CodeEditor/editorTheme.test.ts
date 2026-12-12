import { describe, it, expect } from "bun:test";
import {
  MONACO_A11Y_THEMES,
  MONACO_A11Y_THEME_NAME,
  MONACO_FONT_FAMILY,
  MONACO_THEME_MAP,
  VARIABLE_TOKEN_COLOR,
} from "./editorTheme";

describe("MONACO_THEME_MAP", () => {
  it("maps light to vs", () => {
    expect(MONACO_THEME_MAP["light"]).toBe("vs");
  });

  it("maps dark to vs-dark", () => {
    expect(MONACO_THEME_MAP["dark"]).toBe("vs-dark");
  });

  it("covers both resolved theme values", () => {
    const keys = Object.keys(MONACO_THEME_MAP);
    expect(keys).toContain("light");
    expect(keys).toContain("dark");
    expect(keys).toHaveLength(2);
  });
});

describe("VARIABLE_TOKEN_COLOR", () => {
  it("provides distinct colors for light and dark", () => {
    expect(VARIABLE_TOKEN_COLOR["light"]).not.toBe(VARIABLE_TOKEN_COLOR["dark"]);
  });

  it("light color is a valid hex color", () => {
    expect(VARIABLE_TOKEN_COLOR["light"]).toMatch(/^#[0-9a-fA-F]{6}$/);
  });

  it("dark color is a valid hex color", () => {
    expect(VARIABLE_TOKEN_COLOR["dark"]).toMatch(/^#[0-9a-fA-F]{6}$/);
  });

  it("dark color matches the vs-dark variable token color", () => {
    expect(VARIABLE_TOKEN_COLOR["dark"]).toBe("#9cdcfe");
  });

  it("light color matches the vs light variable token color", () => {
    expect(VARIABLE_TOKEN_COLOR["light"]).toBe("#0070c1");
  });
});

describe("MONACO_FONT_FAMILY", () => {
  it("leads with Atkinson Hyperlegible Mono (PLAN.md M16)", () => {
    expect(MONACO_FONT_FAMILY.startsWith('"Atkinson Hyperlegible Mono"')).toBe(
      true,
    );
  });
});

describe("MONACO_A11Y_THEMES", () => {
  it("extends the matching built-in theme and inherits its rules", () => {
    expect(MONACO_A11Y_THEMES["light"].base as string).toBe(MONACO_THEME_MAP["light"]);
    expect(MONACO_A11Y_THEMES["dark"].base as string).toBe(MONACO_THEME_MAP["dark"]);
    expect(MONACO_A11Y_THEMES["light"].inherit).toBe(true);
  });

  it("uses distinct custom names that never shadow a built-in theme", () => {
    const names: string[] = Object.values(MONACO_A11Y_THEME_NAME);
    expect(new Set(names).size).toBe(2);
    for (const name of names) {
      expect(Object.values(MONACO_THEME_MAP) as string[]).not.toContain(name);
    }
  });

  it("replaces the pure-red attribute.name token of the light theme", () => {
    const rule = MONACO_A11Y_THEMES["light"].rules.find(
      (r) => r.token === "attribute.name",
    );
    expect(rule?.foreground).toMatch(/^[0-9A-F]{6}$/);
    expect(rule?.foreground).not.toBe("FF0000");
  });
});
