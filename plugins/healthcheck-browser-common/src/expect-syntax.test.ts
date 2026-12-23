import { describe, expect, it } from "bun:test";

import {
  applyExpectText,
  checkStepFromExpectText,
  parseExpect,
  printExpect,
  type ExpectCheck,
} from "./expect-syntax";
import { checkStepSchema } from "./steps";

function mustParse({ text }: { text: string }): ExpectCheck {
  const result = parseExpect({ text });
  if (!result.ok) {
    throw new Error(
      `expected parse success for ${text}: ${result.error.line}:${result.error.column} ${result.error.message}`,
    );
  }
  return result.check;
}

function mustFail({ text }: { text: string }) {
  const result = parseExpect({ text });
  if (result.ok) {
    throw new Error(`expected parse failure for ${text}`);
  }
  return result.error;
}

describe("parseExpect: supported syntax", () => {
  const cases: { text: string; check: ExpectCheck }[] = [
    {
      text: "expect(page.getByRole('button', { name: 'Sign in' })).toBeVisible()",
      check: {
        matcher: "toBeVisible",
        target: { role: "button", name: "Sign in" },
      },
    },
    {
      text: "expect(page).toHaveURL(/dashboard/)",
      check: { matcher: "toHaveURL", expected: { regex: "dashboard" } },
    },
    {
      text: "expect(page).toHaveURL('https://example.com/')",
      check: { matcher: "toHaveURL", expected: "https://example.com/" },
    },
    {
      text: "expect(page).toHaveTitle(/Home/i)",
      check: {
        matcher: "toHaveTitle",
        expected: { regex: "Home", flags: "i" },
      },
    },
    {
      text: 'expect(page.getByLabel("Email")).toHaveValue("a@b.c")',
      check: {
        matcher: "toHaveValue",
        target: { label: "Email" },
        expected: "a@b.c",
      },
    },
    {
      text: "expect(page.getByText('Welcome', { exact: true })).toBeVisible()",
      check: {
        matcher: "toBeVisible",
        target: { text: "Welcome", exact: true },
      },
    },
    {
      text: "expect(page.getByTestId('cart')).toHaveText('3 items')",
      check: {
        matcher: "toHaveText",
        target: { testId: "cart" },
        expected: "3 items",
      },
    },
    {
      text: "expect(page.getByPlaceholder('Search')).toBeEnabled()",
      check: { matcher: "toBeEnabled", target: { placeholder: "Search" } },
    },
    {
      text: "expect(page.locator('.row')).toHaveCount(5)",
      check: { matcher: "toHaveCount", target: { css: ".row" }, expected: 5 },
    },
    {
      text: "expect(page.locator('.row').first()).toContainText('ok')",
      check: {
        matcher: "toContainText",
        target: { css: ".row", nth: 0 },
        expected: "ok",
      },
    },
    {
      text: "expect(page.locator('.row').last()).toBeDisabled()",
      check: { matcher: "toBeDisabled", target: { css: ".row", nth: -1 } },
    },
    {
      text: "expect(page.getByRole('row').nth(3)).toBeChecked()",
      check: { matcher: "toBeChecked", target: { role: "row", nth: 3 } },
    },
    {
      text: "expect(page.getByRole('row').filter({ hasText: 'Bob' })).toBeVisible()",
      check: {
        matcher: "toBeVisible",
        target: { role: "row", hasText: "Bob" },
      },
    },
    {
      text: "expect(page.getByRole('link', { name: 'Docs', exact: true })).not.toBeHidden()",
      check: {
        matcher: "toBeHidden",
        target: { role: "link", name: "Docs", exact: true },
        not: true,
      },
    },
    {
      text: "expect(page).not.toHaveURL(/login/)",
      check: {
        matcher: "toHaveURL",
        expected: { regex: "login" },
        not: true,
      },
    },
    {
      text: "await expect(page.getByRole('button')).toBeVisible({ timeout: 2500 });",
      check: {
        matcher: "toBeVisible",
        target: { role: "button" },
        timeoutMs: 2500,
      },
    },
    {
      text: "expect(page.getByText('x')).toHaveText('y', { timeout: 1000 })",
      check: {
        matcher: "toHaveText",
        target: { text: "x" },
        expected: "y",
        timeoutMs: 1000,
      },
    },
    {
      text: "expect(page.locator('//div[@id=\"a\"]')).toBeVisible()",
      check: {
        matcher: "toBeVisible",
        target: { xpath: '//div[@id="a"]' },
      },
    },
    {
      text: "\n  expect(\n    page.getByRole('button', {\n      name: 'Go',\n    }),\n  ).toBeVisible()\n",
      check: {
        matcher: "toBeVisible",
        target: { role: "button", name: "Go" },
      },
    },
    {
      text: "expect(page.getByText('it\\'s \\\"quoted\\\" \\\\ \\n\\u00e9')).toBeVisible()",
      check: {
        matcher: "toBeVisible",
        target: { text: 'it\'s "quoted" \\ \né' },
      },
    },
    {
      text: "expect(page).toHaveURL(/a\\/b[/]c$/)",
      check: {
        matcher: "toHaveURL",
        expected: { regex: "a\\/b[/]c$" },
      },
    },
  ];

  for (const { text, check } of cases) {
    it(`parses ${text.replaceAll("\n", " ").slice(0, 70)}`, () => {
      expect(mustParse({ text })).toEqual(check);
    });
  }

  it("produces a valid check step for every supported case", () => {
    for (const { check } of cases) {
      const step = { id: "c", type: "check" as const, ...check };
      expect(checkStepSchema.safeParse(step).success).toBe(true);
    }
  });
});

describe("parseExpect: errors carry line and column", () => {
  it("points at the offending token", () => {
    const error = mustFail({
      text: "expect(page.getByRole('button')).toBeFoo()",
    });
    expect(error.line).toBe(1);
    expect(error.column).toBe(34);
    expect(error.message).toContain("Unsupported matcher");
    expect(error.message).toContain("toBeVisible");
  });

  it("reports the correct line on multi-line input", () => {
    const error = mustFail({
      text: "expect(\n  page.getByRole('button'),\n).toBeVisible(\n  oops)",
    });
    expect(error.line).toBeGreaterThanOrEqual(2);
  });

  it("explains an unsupported locator method", () => {
    const error = mustFail({ text: "expect(page.getByAltText('x')).toBeVisible()" });
    expect(error.message).toContain("getByAltText");
    expect(error.message).toContain("Supported");
  });

  it("explains page vs element matchers", () => {
    expect(mustFail({ text: "expect(page).toBeVisible()" }).message).toContain(
      "needs an element",
    );
    expect(
      mustFail({ text: "expect(page.getByText('x')).toHaveURL('a')" }).message,
    ).toContain("checks the page");
  });

  it("rejects regular expressions inside locators", () => {
    expect(
      mustFail({ text: "expect(page.getByRole('button', { name: /x/ })).toBeVisible()" }).message,
    ).toContain("regular expressions");
    expect(mustFail({ text: "expect(page.getByText(/x/)).toBeVisible()" }).message).toContain(
      "quoted string",
    );
  });

  it("rejects options a call does not take", () => {
    expect(
      mustFail({ text: "expect(page.getByTestId('x', { exact: true })).toBeVisible()" })
        .message,
    ).toBeTruthy();
    expect(
      mustFail({ text: "expect(page.getByRole('button', { checked: true })).toBeVisible()" })
        .message,
    ).toContain("Unsupported option");
  });

  it("rejects bad numbers", () => {
    expect(mustFail({ text: "expect(page.locator('a')).toHaveCount(-1)" }).message).toContain(
      "negative",
    );
    expect(mustFail({ text: "expect(page.locator('a')).toHaveCount(1.5)" }).message).toContain(
      "whole numbers",
    );
    expect(mustFail({ text: "expect(page.locator('a')).toHaveCount('1')" }).message).toContain(
      "whole number",
    );
    expect(mustFail({ text: "expect(page.locator('a').nth(5000)).toBeVisible()" }).message).toContain(
      "1000",
    );
    expect(mustFail({ text: "expect(page.locator('a')).toBeVisible({ timeout: 5 })" }).message).toContain(
      "100",
    );
  });

  it("rejects empty and trailing input", () => {
    expect(mustFail({ text: "   " }).message).toContain("Enter a check");
    expect(
      mustFail({ text: "expect(page).toHaveURL('a') extra" }).message,
    ).toContain("after the expression");
  });

  it("rejects chaining mistakes", () => {
    expect(
      mustFail({ text: "expect(page.locator('a').first().filter({ hasText: 'x' })).toBeVisible()" })
        .message,
    ).toContain("Nothing can follow");
    expect(
      mustFail({
        text: "expect(page.locator('a').filter({ hasText: 'x' }).filter({ hasText: 'y' })).toBeVisible()",
      }).message,
    ).toContain("one .filter()");
    expect(
      mustFail({ text: "expect(page.locator('a').filter({})).toBeVisible()" }).message,
    ).toContain("hasText");
  });

  it("rejects selector engine prefixes", () => {
    expect(
      mustFail({ text: "expect(page.locator('text=Sign in')).toBeVisible()" }).message,
    ).toContain("not supported");
  });
});

describe("parseExpect: malicious and out-of-subset input is rejected", () => {
  const malicious = [
    "expect(`${process.env.SECRET}`).toBeVisible()",
    "expect(page.getByText(`x${1}`)).toBeVisible()",
    "expect(page.getByText('x')).toHaveText(`a`)",
    "expect(eval('1')).toBeVisible()",
    "expect(page.evaluate(() => 1)).toBeVisible()",
    "expect(page.evaluate('process.exit()')).toBeVisible()",
    "expect(page.constructor.constructor('return process')()).toBeVisible()",
    "expect(page.__proto__).toBeVisible()",
    "expect(page['getByRole']('button')).toBeVisible()",
    "expect(page.getByRole('button').constructor).toBeVisible()",
    "expect(page.getByRole('button')).constructor.prototype.toBeVisible()",
    "expect(page.getByRole('button', { __proto__: { name: 'x' } })).toBeVisible()",
    "expect(page.getByRole('button', { constructor: 1 })).toBeVisible()",
    "expect(page.getByRole('button', { ...evil })).toBeVisible()",
    "expect(page.getByRole('button', { name: foo })).toBeVisible()",
    "expect(page.getByRole('button', { name: 'a' + 'b' })).toBeVisible()",
    "expect(page.getByRole('button', { name: ('a') })).toBeVisible()",
    "expect(page.getByRole('button', { name: () => 'a' })).toBeVisible()",
    "expect(page.getByRole(role)).toBeVisible()",
    "expect(page.getByRole('button')).toBeVisible(() => 1)",
    "expect(page.getByRole('button')).toBeVisible(foo())",
    "expect(page.getByRole('button')).toBeVisible;",
    "expect(page.getByRole('button')).toBeVisible().then(x)",
    "expect(page.getByRole('button')).toBeVisible(); process.exit(1)",
    "process.exit(1)",
    "require('child_process')",
    "import('fs')",
    "expect.poll(() => 1).toBe(1)",
    "expect(1).toBe(1)",
    "expect(page.url()).toBe('a')",
    "expect(page.title()).toBe('a')",
    "expect(page.getByRole('button')).toHaveText(/a/, { useInnerText: true })",
    "expect(page.getByRole('button')).toHaveText(['a','b'])",
    "expect(page.getByRole('button')).toHaveText({})",
    "expect(page.getByText('a'))['toBeVisible']()",
    "page.getByRole('button').click()",
    "expect(page.getByRole('button')).toBeVisible() // comment",
    "/* x */ expect(page.getByRole('button')).toBeVisible()",
    "expect(page.getByRole('button')).toBeVisible() process.exit()",
    "expect(page.getByRole('b\\u0075tton'.toUpperCase())).toBeVisible()",
    "expect(page.getByRole('Button')).toBeVisible()",
    "expect(page.getByRole('')).toBeVisible()",
    "expect(page.getByText('')).toBeVisible()",
    "expect(page.getByText('a')).toHaveURL(/x/)",
    "expect(page).toHaveURL(/x/gg)",
    "expect(page).toHaveURL(/x/z)",
    "expect(page).toHaveURL(/(/)",
    "expect(page).toHaveURL(//)",
    "expect(page).toHaveURL(/unterminated)",
    "expect(page).toHaveURL('unterminated)",
    "expect(page).toHaveURL(12)",
    "expect(page).toHaveCount(1)",
    "expect(page.locator('a'))",
    "expect(page.locator('a')).",
    "expect(page.locator('a')).not",
    "expect(page.locator('a')).not.not.toBeVisible()",
    "expect(page.locator('a')).toBeVisible(",
    "expect((page.locator('a'))).toBeVisible()",
    "expect(page.locator('a', 'b')).toBeVisible()",
    "expect(page.locator()).toBeVisible()",
    "expect(page.getByRole()).toBeVisible()",
    "expect(window.getByRole('button')).toBeVisible()",
    "expect(this.page.getByRole('button')).toBeVisible()",
    "expect(frame.getByRole('button')).toBeVisible()",
    "expect(page.frameLocator('x').getByRole('button')).toBeVisible()",
    "expect(page.getByRole('button').and(page.locator('a'))).toBeVisible()",
    "expect(page.getByRole('button').locator('a')).toBeVisible()",
    "expect(page.getByRole('button').nth('1')).toBeVisible()",
    "expect(page.getByRole('button').nth(-1)).toBeVisible()",
    "expect(page.getByRole('button').nth(1e3)).toBeVisible()",
    "expect(page.getByRole('button').nth(0x1)).toBeVisible()",
    "expect(page.getByRole('button').first(1)).toBeVisible()",
    "expect(page.locator('a')).toHaveCount(99999999999)",
    "\u0000expect(page).toHaveURL('x')",
    "expect(page).toHaveURL('x')\u0000",
    "x".repeat(5000),
  ];
  for (const text of malicious) {
    it(`rejects ${JSON.stringify(text.slice(0, 80))}`, () => {
      const result = parseExpect({ text });
      expect(result.ok).toBe(false);
      if (!result.ok) {
        expect(result.error.line).toBeGreaterThanOrEqual(1);
        expect(result.error.column).toBeGreaterThanOrEqual(1);
        expect(result.error.message.length).toBeGreaterThan(0);
      }
    });
  }

  it("accepts a trailing comma (prettier style)", () => {
    expect(parseExpect({ text: "expect(page,).toHaveURL('x')" }).ok).toBe(true);
  });

  it("never pollutes Object.prototype", () => {
    parseExpect({
      text: "expect(page.getByRole('button', { __proto__: { polluted: true } })).toBeVisible()",
    });
    parseExpect({ text: "expect(page.getByRole('button', { constructor: 1 })).toBeVisible()" });
    expect(({} as Record<string, unknown>).polluted).toBeUndefined();
    expect(Object.keys(Object.prototype)).toEqual([]);
  });

  it("does not execute code embedded in strings or regexes", () => {
    const globals = globalThis as unknown as Record<string, unknown>;
    globals.__expectPwned = false;
    const check = mustParse({
      text: "expect(page.getByText('globalThis.__expectPwned = true')).toHaveText(/(?:globalThis.__expectPwned = true)/)",
    });
    expect(globals.__expectPwned).toBe(false);
    expect(check.target?.text).toBe("globalThis.__expectPwned = true");
    delete globals.__expectPwned;
  });

  it("treats very long valid-looking input within the cap without hanging", () => {
    const text = `expect(page.getByText('${"a".repeat(3000)}')).toBeVisible()`;
    const start = performance.now();
    const result = parseExpect({ text });
    expect(performance.now() - start).toBeLessThan(500);
    expect(result.ok).toBe(false); // schema: text max 500
  });
});

describe("printExpect", () => {
  it("prints canonical text", () => {
    expect(
      printExpect({
        step: {
          matcher: "toBeVisible",
          target: { role: "button", name: "Sign in", exact: true },
        },
      }),
    ).toEqual({
      ok: true,
      text: "expect(page.getByRole('button', { name: 'Sign in', exact: true })).toBeVisible()",
    });
    expect(
      printExpect({
        step: { matcher: "toHaveURL", expected: { regex: "dash/board", flags: "i" } },
      }),
    ).toEqual({ ok: true, text: "expect(page).toHaveURL(/dash\\/board/i)" });
    expect(
      printExpect({
        step: {
          matcher: "toHaveText",
          target: { css: ".a", nth: 0, hasText: "x" },
          expected: "it's",
          not: true,
          timeoutMs: 3000,
        },
      }),
    ).toEqual({
      ok: true,
      text: "expect(page.locator('.a').filter({ hasText: 'x' }).first()).not.toHaveText('it\\'s', { timeout: 3000 })",
    });
  });

  it("ignores fallbacks", () => {
    const printed = printExpect({
      step: {
        matcher: "toBeVisible",
        target: { role: "button", fallbacks: [{ css: "#a" }] },
      },
    });
    expect(printed).toEqual({
      ok: true,
      text: "expect(page.getByRole('button')).toBeVisible()",
    });
  });

  it("explains locators the text form cannot express", () => {
    const printed = printExpect({
      step: {
        matcher: "toBeVisible",
        target: { role: "button", label: "x" },
      },
    });
    expect(printed.ok).toBe(false);
    if (!printed.ok) expect(printed.reason).toContain("one strategy");
  });

  it("refuses CSS the text form would misread", () => {
    for (const css of ["//div", "xpath=//a", "text=Hi", "../x"]) {
      expect(
        printExpect({ step: { matcher: "toBeVisible", target: { css } } }).ok,
      ).toBe(false);
    }
  });

  it("reports a missing expected value", () => {
    expect(printExpect({ step: { matcher: "toHaveURL" } }).ok).toBe(false);
  });
});

// ---------------------------------------------------------------------------
// Property-based round trips (seeded PRNG, no extra dependency)
// ---------------------------------------------------------------------------

function mulberry32(seed: number): () => number {
  let state = seed;
  return () => {
    state = (state + 0x6d_2b_79_f5) | 0;
    let t = Math.imul(state ^ (state >>> 15), 1 | state);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4_294_967_296;
  };
}

const STRING_ALPHABET = [
  "a",
  "B",
  "z",
  "0",
  "9",
  " ",
  "'",
  '"',
  "\\",
  "/",
  "\n",
  "\t",
  "\r",
  "é",
  "ü",
  "中",
  "\u{1F600}",
  "{",
  "}",
  "(",
  ")",
  "$",
  "`",
  " ",
  "\u0001",
  "-",
  "[",
  "]",
  ".",
  ",",
  ":",
  ";",
];
const REGEX_BODIES = [
  "dashboard",
  "^\\/dash.*$",
  "a[/]b",
  "\\d+",
  "(x|y)+",
  "[a-z]+\\/\\d",
  "\\\\",
  "\\.com$",
  "^$",
];
const ROLES = ["button", "link", "heading", "textbox", "checkbox", "row"];

function pick<T>({ rng, items }: { rng: () => number; items: readonly T[] }): T {
  return items[Math.floor(rng() * items.length)];
}
function randomString({ rng, max = 12 }: { rng: () => number; max?: number }): string {
  const length = 1 + Math.floor(rng() * max);
  let out = "";
  for (let i = 0; i < length; i += 1) out += pick({ rng, items: STRING_ALPHABET });
  return out;
}

function randomCheck({ rng }: { rng: () => number }): ExpectCheck {
  const matchers = [
    "toBeVisible",
    "toBeHidden",
    "toHaveText",
    "toContainText",
    "toHaveValue",
    "toHaveCount",
    "toBeEnabled",
    "toBeDisabled",
    "toBeChecked",
    "toHaveURL",
    "toHaveTitle",
  ] as const;
  const matcher = pick({ rng, items: matchers });
  const check: ExpectCheck = { matcher };
  if (matcher !== "toHaveURL" && matcher !== "toHaveTitle") {
    const strategy = pick({
      rng,
      items: ["role", "label", "text", "testId", "placeholder", "css", "xpath"] as const,
    });
    const target: NonNullable<ExpectCheck["target"]> = {};
    if (strategy === "role") {
      target.role = pick({ rng, items: ROLES });
      if (rng() < 0.7) target.name = randomString({ rng });
      if (rng() < 0.3) target.exact = rng() < 0.5;
    } else if (strategy === "css") {
      target.css = randomString({ rng });
    } else if (strategy === "xpath") {
      target.xpath = `//${randomString({ rng })}`;
    } else if (strategy === "testId") {
      target.testId = randomString({ rng });
    } else {
      target[strategy] = randomString({ rng });
      if (rng() < 0.3) target.exact = rng() < 0.5;
    }
    if (rng() < 0.3) target.hasText = randomString({ rng });
    if (rng() < 0.4) {
      target.nth = pick({ rng, items: [0, -1, 1, 2, 7, 1000] });
    }
    check.target = target;
  }
  const expects = {
    toHaveCount: "count",
    toHaveText: "text",
    toContainText: "text",
    toHaveValue: "text",
    toHaveURL: "text",
    toHaveTitle: "text",
  } as const;
  const kind = expects[matcher as keyof typeof expects];
  if (kind === "count") check.expected = Math.floor(rng() * 50);
  else if (kind === "text") {
    check.expected =
      rng() < 0.5
        ? randomString({ rng, max: 30 })
        : rng() < 0.5
          ? { regex: pick({ rng, items: REGEX_BODIES }) }
          : {
              regex: pick({ rng, items: REGEX_BODIES }),
              flags: pick({ rng, items: ["i", "g", "gi", "m", "s", "u"] }),
            };
  }
  if (rng() < 0.3) check.not = true;
  if (rng() < 0.3) check.timeoutMs = 100 + Math.floor(rng() * 60_000);
  return check;
}

describe("round trip: step -> text -> step", () => {
  it("is stable for 3000 random checks", () => {
    const rng = mulberry32(0xc0ffee);
    let unprintable = 0;
    for (let i = 0; i < 3000; i += 1) {
      const check = randomCheck({ rng });
      const printed = printExpect({ step: check });
      if (!printed.ok) {
        // Only ambiguous CSS (starting like XPath) may be unprintable.
        expect(printed.reason).toContain("misread");
        unprintable += 1;
        continue;
      }
      const parsed = parseExpect({ text: printed.text });
      if (!parsed.ok) {
        throw new Error(
          `reparse failed for ${printed.text}: ${parsed.error.message} at ${parsed.error.column}`,
        );
      }
      // Normalize key order by JSON round trip.
      expect(JSON.parse(JSON.stringify(parsed.check))).toEqual(
        JSON.parse(JSON.stringify(check)),
      );
      // text -> step -> text is a fixed point.
      const again = printExpect({ step: parsed.check });
      expect(again).toEqual(printed);
    }
    expect(unprintable).toBeLessThan(30);
  });

  it("random garbage never throws and always fails or succeeds cleanly", () => {
    const rng = mulberry32(42);
    const pieces = [
      "expect",
      "(",
      ")",
      "page",
      ".",
      "getByRole",
      "'x'",
      "{",
      "}",
      ":",
      ",",
      "name",
      "toBeVisible",
      "not",
      "/re/",
      "`",
      "1",
      "-",
      "[",
      "\\",
      "await",
      ";",
      "\n",
    ];
    for (let i = 0; i < 3000; i += 1) {
      const count = 1 + Math.floor(rng() * 14);
      let text = "";
      for (let j = 0; j < count; j += 1) text += pick({ rng, items: pieces });
      const result = parseExpect({ text });
      if (!result.ok) {
        expect(result.error.line).toBeGreaterThanOrEqual(1);
        expect(result.error.column).toBeGreaterThanOrEqual(1);
      }
    }
  });
});

describe("form <-> text sync", () => {
  it("keeps id, name and retries and replaces the assertion", () => {
    const result = applyExpectText({
      step: {
        id: "ready",
        type: "check",
        name: "Page ready",
        retries: 2,
        matcher: "toBeVisible",
        target: { role: "button" },
      },
      text: "expect(page).toHaveTitle('Home')",
    });
    expect(result).toEqual({
      ok: true,
      step: {
        id: "ready",
        type: "check",
        name: "Page ready",
        retries: 2,
        matcher: "toHaveTitle",
        expected: "Home",
      },
    });
  });

  it("keeps fallbacks while the primary locator is unchanged", () => {
    const base = {
      id: "ready",
      type: "check" as const,
      matcher: "toBeVisible" as const,
      target: { role: "button", name: "Go", fallbacks: [{ css: "#go" }] },
    };
    const same = applyExpectText({
      step: base,
      text: "expect(page.getByRole('button', { name: 'Go' })).toBeHidden()",
    });
    expect(same.ok && same.step.target?.fallbacks).toEqual([{ css: "#go" }]);
    const changed = applyExpectText({
      step: base,
      text: "expect(page.getByRole('button', { name: 'Stop' })).toBeVisible()",
    });
    expect(changed.ok && changed.step.target?.fallbacks).toBeUndefined();
  });

  it("returns the syntax error and leaves the step alone", () => {
    const step = {
      id: "ready",
      type: "check" as const,
      matcher: "toBeVisible" as const,
      target: { role: "button" },
    };
    const result = applyExpectText({ step, text: "expect(" });
    expect(result.ok).toBe(false);
  });

  it("creates a step from text", () => {
    const result = checkStepFromExpectText({
      id: "c1",
      text: "expect(page.getByText('Done')).toBeVisible()",
    });
    expect(result.ok && result.step).toEqual({
      id: "c1",
      type: "check",
      matcher: "toBeVisible",
      target: { text: "Done" },
    });
  });
});
