import { describe, expect, it } from "bun:test";

import { describeStep, stepLabel } from "./sentence";
import type { BrowserStep } from "./steps";

const cases: [BrowserStep, string][] = [
  [{ id: "a", type: "goto", url: "https://x.test/login" }, "Go to https://x.test/login"],
  [{ id: "a", type: "click", target: { role: "button", name: "Sign in" } }, "Click button 'Sign in'"],
  [{ id: "a", type: "click", target: { css: ".a" }, button: "right" }, "Right-click element matching '.a'"],
  [{ id: "a", type: "dblclick", target: { text: "Row" } }, "Double-click text 'Row'"],
  [{ id: "a", type: "fill", target: { label: "Email" }, value: "a@b.c" }, "Type 'a@b.c' into field labeled 'Email'"],
  [
    { id: "a", type: "fill", target: { label: "Password" }, value: "${{ secrets.P }}", sensitive: true },
    "Type a secret value into field labeled 'Password'",
  ],
  [{ id: "a", type: "select", target: { label: "Country" }, value: "DE" }, "Select 'DE' in field labeled 'Country'"],
  [{ id: "a", type: "setChecked", target: { label: "Agree" }, checked: false }, "Uncheck field labeled 'Agree'"],
  [{ id: "a", type: "press", key: "Enter" }, "Press Enter"],
  [{ id: "a", type: "press", key: "Tab", target: { label: "x" } }, "Press Tab on field labeled 'x'"],
  [{ id: "a", type: "hover", target: { text: "Menu" } }, "Hover over text 'Menu'"],
  [{ id: "a", type: "waitFor", target: { testId: "r" }, state: "hidden" }, "Wait for element with test id 'r' to be hidden"],
  [{ id: "a", type: "check", matcher: "toHaveURL", expected: { regex: "dashboard" } }, "Check that the page URL matches /dashboard/"],
  [{ id: "a", type: "check", matcher: "toHaveURL", expected: "https://x.test/" }, "Check that the page URL is 'https://x.test/'"],
  [{ id: "a", type: "check", matcher: "toHaveTitle", expected: { regex: "Home", flags: "i" }, not: true }, "Check that the page title does not match /Home/i"],
  [{ id: "a", type: "check", matcher: "toBeVisible", target: { role: "button", name: "Sign in" } }, "Check that button 'Sign in' is visible"],
  [{ id: "a", type: "check", matcher: "toBeVisible", target: { css: "a" }, not: true }, "Check that element matching 'a' is not visible"],
  [{ id: "a", type: "check", matcher: "toHaveText", target: { css: "h1" }, expected: "Hi" }, "Check that element matching 'h1' has text 'Hi'"],
  [{ id: "a", type: "check", matcher: "toContainText", target: { css: "h1" }, expected: "Hi", not: true }, "Check that element matching 'h1' does not contain text 'Hi'"],
  [{ id: "a", type: "check", matcher: "toHaveCount", target: { css: "li" }, expected: 3 }, "Check that element matching 'li' has 3 matches"],
  [{ id: "a", type: "check", matcher: "toHaveCount", target: { css: "li" }, expected: 1 }, "Check that element matching 'li' has 1 match"],
  [{ id: "a", type: "check", matcher: "toHaveValue", target: { label: "x" }, expected: "y" }, "Check that field labeled 'x' has value 'y'"],
  [{ id: "a", type: "check", matcher: "toBeChecked", target: { label: "x" } }, "Check that field labeled 'x' is checked"],
  [{ id: "a", type: "extract", target: { css: ".id" }, from: "text", variable: "orderId" }, "Save the text of element matching '.id' as orderId"],
  [{ id: "a", type: "extract", from: "url" }, "Save the page URL as value"],
  [{ id: "a", type: "extract", target: { css: "a" }, from: "attribute", attribute: "href" }, "Save the 'href' attribute of element matching 'a' as value"],
  [{ id: "a", type: "screenshot" }, "Take a screenshot"],
  [{ id: "a", type: "screenshot", fullPage: true }, "Take a full-page screenshot"],
  [{ id: "a", type: "screenshot", target: { css: "main" } }, "Take a screenshot of element matching 'main'"],
  [{ id: "a", type: "script", code: "x" }, "Run a script"],
];

describe("describeStep", () => {
  for (const [step, sentence] of cases) {
    it(`${step.type}: ${sentence}`, () => {
      expect(describeStep({ step })).toBe(sentence);
    });
  }

  it("never reveals a sensitive value", () => {
    const sentence = describeStep({
      step: { id: "a", type: "fill", target: { label: "p" }, value: "${{ secrets.TOPSECRET }}", sensitive: true },
    });
    expect(sentence).not.toContain("TOPSECRET");
  });
});

describe("stepLabel", () => {
  it("prefers the custom name", () => {
    expect(stepLabel({ step: { id: "a", type: "goto", url: "https://x.test", name: "Open site" } })).toBe("Open site");
    expect(stepLabel({ step: { id: "a", type: "press", key: "Enter" } })).toBe("Press Enter");
  });
});
