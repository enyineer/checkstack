import { describe, expect, it } from "bun:test";
import {
  extractVariables,
  renderTemplate,
  resolveLocalized,
  sanitizeSpokenValue,
  hasUnbalancedBraces,
} from "./template";

describe("template", () => {
  it("substitutes variables with or without inner spaces", () => {
    expect(
      renderTemplate({
        template: "{{system.name}} and {{ problem.title }}",
        variables: { "system.name": "API", "problem.title": "Down" },
      }),
    ).toBe("API and Down");
  });

  it("renders an unknown or missing variable as nothing", () => {
    expect(renderTemplate({ template: "a {{nope}} b", variables: {} })).toBe(
      "a b",
    );
  });

  it("makes untrusted values safe to speak", () => {
    expect(sanitizeSpokenValue({ value: "<b>Hi</b>\n{{x}}\u0000there" })).toBe(
      "b Hi /b x there",
    );
    expect(
      sanitizeSpokenValue({ value: "a".repeat(500) }).length,
    ).toBeLessThanOrEqual(200);
    expect(
      renderTemplate({
        template: "{{problem.title}}",
        variables: { "problem.title": "x {{system.name}} y" },
      }),
    ).not.toContain("{{");
  });

  it("lists used variables and detects unbalanced braces", () => {
    expect(extractVariables({ template: "{{a}} {{ b }} {{a}}" })).toEqual([
      "a",
      "b",
      "a",
    ]);
    expect(hasUnbalancedBraces({ template: "{{a}} {{b" })).toBe(true);
    expect(hasUnbalancedBraces({ template: "{{a}}" })).toBe(false);
  });

  it("falls back from the exact locale to the language, then to English", () => {
    const text = { en: "Hello", de: "Hallo", "pt-BR": "Ola BR" };
    expect(resolveLocalized({ text, locale: "de" })).toBe("Hallo");
    expect(resolveLocalized({ text, locale: "de-AT" })).toBe("Hallo");
    expect(resolveLocalized({ text, locale: "fr" })).toBe("Hello");
    expect(resolveLocalized({ text, locale: "pt-BR" })).toBe("Ola BR");
    expect(
      resolveLocalized({ text: { en: "Hello", de: " " }, locale: "de" }),
    ).toBe("Hello");
    expect(resolveLocalized({ text: undefined, locale: "en" })).toBe("");
  });
});
