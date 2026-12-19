import {
  locatorKey,
  locatorStrategies,
  primaryLocator,
  type Locator,
  type Target,
} from "./locator";
import {
  ALL_MATCHERS,
  ELEMENT_MATCHERS,
  MATCHER_EXPECTS,
  PAGE_MATCHERS,
  checkStepSchema,
  isPageMatcher,
  type ExpectedValue,
  type Matcher,
  type StepOfType,
} from "./steps";
import {
  tokenizeExpect,
  type ExpectSyntaxError,
  type Token,
} from "./expect-tokenizer";

export type { ExpectSyntaxError } from "./expect-tokenizer";

/**
 * Playwright `expect(...)` subset <-> structured `check` step.
 *
 * The text is PARSED by a hand-written tokenizer + recursive-descent parser;
 * nothing is evaluated (no `eval`, no `Function`, no regex execution). Only the
 * grammar below is accepted, everything else is an error with line and column:
 *
 *   [await] expect( SUBJECT )[.not].MATCHER( args ) [;]
 *   SUBJECT := page | page.LOCATOR CHAIN*
 *   LOCATOR := getByRole(role[, { name, exact }]) | getByLabel(s[, { exact }])
 *            | getByText(s[, { exact }]) | getByPlaceholder(s[, { exact }])
 *            | getByTestId(s) | locator(css)
 *   CHAIN   := .first() | .last() | .nth(n) | .filter({ hasText: s })
 *
 * See https://playwright.dev/docs/test-assertions for the matcher semantics.
 */

export type CheckStep = StepOfType<"check">;

/** The assertion content of a check step (everything the text form can express). */
export interface ExpectCheck {
  matcher: Matcher;
  target?: Target;
  expected?: ExpectedValue;
  not?: boolean;
  timeoutMs?: number;
}

export type ParseExpectResult =
  | { ok: true; check: ExpectCheck }
  | { ok: false; error: ExpectSyntaxError };

const LOCATOR_FACTORIES = [
  "getByRole",
  "getByLabel",
  "getByText",
  "getByTestId",
  "getByPlaceholder",
  "locator",
] as const;
type LocatorFactory = (typeof LOCATOR_FACTORIES)[number];

const SUPPORTED_SUMMARY = `Supported: page.${LOCATOR_FACTORIES.join("/")}, .first()/.last()/.nth(n)/.filter({ hasText }), matchers ${[...ELEMENT_MATCHERS, ...PAGE_MATCHERS].join(", ")}`;

/** A `locator()` string starting like this is read as XPath. */
const XPATH_LIKE = /^(xpath=|\/\/|\.\.\/|\(\/\/)/;
/** A `locator()` string starting like this selects a Playwright engine we do not support. */
const ENGINE_PREFIX = /^(css|text|role|id|data-testid)=/;

class ParseFailure extends Error {
  constructor(readonly error: ExpectSyntaxError) {
    super(error.message);
  }
}

type OptionValue = string | number | boolean | { regex: string; flags: string };
type Options = Map<string, { value: OptionValue; token: Token }>;

class Parser {
  private index = 0;
  constructor(private readonly tokens: Token[]) {}

  private peek(): Token {
    return this.tokens[this.index];
  }
  private next(): Token {
    const token = this.tokens[this.index];
    if (token.kind !== "eof") this.index += 1;
    return token;
  }
  fail({ message, token }: { message: string; token?: Token }): never {
    const at = token ?? this.peek();
    throw new ParseFailure({
      message,
      offset: at.offset,
      line: at.line,
      column: at.column,
    });
  }
  private describe(token: Token): string {
    switch (token.kind) {
      case "eof": {
        return "end of input";
      }
      case "punct":
      case "ident": {
        return `"${token.value}"`;
      }
      case "string": {
        return "a string";
      }
      case "number": {
        return "a number";
      }
      case "regex": {
        return "a regular expression";
      }
    }
  }
  private isPunct(value: string): boolean {
    const token = this.peek();
    return token.kind === "punct" && token.value === value;
  }
  private expectPunct(value: string): Token {
    const token = this.peek();
    if (token.kind === "punct" && token.value === value) return this.next();
    return this.fail({
      message: `Expected "${value}" but found ${this.describe(token)}`,
      token,
    });
  }
  private expectIdent(): Extract<Token, { kind: "ident" }> {
    const token = this.peek();
    if (token.kind === "ident") {
      this.next();
      return token;
    }
    return this.fail({
      message: `Expected a name but found ${this.describe(token)}`,
      token,
    });
  }
  private expectString({ what }: { what: string }): string {
    const token = this.peek();
    if (token.kind === "string") {
      this.next();
      if (token.value.length === 0) {
        this.fail({ message: `${what} must not be empty`, token });
      }
      return token.value;
    }
    if (token.kind === "regex") {
      return this.fail({
        message: `${what} must be a quoted string; regular expressions are only supported in toHaveURL/toHaveTitle/toHaveText/toContainText/toHaveValue`,
        token,
      });
    }
    return this.fail({
      message: `Expected ${what} as a quoted string but found ${this.describe(token)}`,
      token,
    });
  }

  private parseOptionValue(): OptionValue {
    const token = this.peek();
    switch (token.kind) {
      case "string": {
        this.next();
        return token.value;
      }
      case "number": {
        this.next();
        return token.value;
      }
      case "regex": {
        this.next();
        return { regex: token.pattern, flags: token.flags };
      }
      case "ident": {
        if (token.value === "true" || token.value === "false") {
          this.next();
          return token.value === "true";
        }
        break;
      }
      default: {
        break;
      }
    }
    return this.fail({
      message: `Expected a string, number, true or false but found ${this.describe(token)}`,
      token,
    });
  }

  /** Parses `{ key: value, ... }` with a whitelist of keys. */
  private parseOptions({ allowed }: { allowed: readonly string[] }): Options {
    this.expectPunct("{");
    const options: Options = new Map();
    while (!this.isPunct("}")) {
      const keyToken = this.expectIdent();
      if (!allowed.includes(keyToken.value)) {
        this.fail({
          message:
            allowed.length === 0
              ? `Unsupported option "${keyToken.value}"; this call takes no options`
              : `Unsupported option "${keyToken.value}"; supported: ${allowed.join(", ")}`,
          token: keyToken,
        });
      }
      if (options.has(keyToken.value)) {
        this.fail({
          message: `Duplicate option "${keyToken.value}"`,
          token: keyToken,
        });
      }
      this.expectPunct(":");
      const value = this.parseOptionValue();
      options.set(keyToken.value, { value, token: keyToken });
      if (this.isPunct(",")) this.next();
      else break;
    }
    this.expectPunct("}");
    return options;
  }

  private optionString({
    options,
    key,
  }: {
    options: Options;
    key: string;
  }): string | undefined {
    const entry = options.get(key);
    if (!entry) return undefined;
    if (typeof entry.value !== "string") {
      return this.fail({
        message: `Option "${key}" must be a quoted string${typeof entry.value === "object" ? " (regular expressions are not supported in locators)" : ""}`,
        token: entry.token,
      });
    }
    if (entry.value.length === 0) {
      return this.fail({
        message: `Option "${key}" must not be empty`,
        token: entry.token,
      });
    }
    return entry.value;
  }
  private optionBoolean({
    options,
    key,
  }: {
    options: Options;
    key: string;
  }): boolean | undefined {
    const entry = options.get(key);
    if (!entry) return undefined;
    if (typeof entry.value !== "boolean") {
      return this.fail({
        message: `Option "${key}" must be true or false`,
        token: entry.token,
      });
    }
    return entry.value;
  }

  private parseLocatorFactory(): Locator {
    const nameToken = this.expectIdent();
    const factory = nameToken.value;
    if (!(LOCATOR_FACTORIES as readonly string[]).includes(factory)) {
      this.fail({
        message: `Unsupported locator "page.${factory}()". ${SUPPORTED_SUMMARY}`,
        token: nameToken,
      });
    }
    this.expectPunct("(");
    const kind = factory as LocatorFactory;
    const locator: Locator = {};
    switch (kind) {
      case "getByRole": {
        const roleToken = this.peek();
        const role = this.expectString({ what: "the role" });
        if (!/^[a-z]{1,64}$/.test(role)) {
          this.fail({
            message: `"${role}" is not a valid ARIA role`,
            token: roleToken,
          });
        }
        locator.role = role;
        if (this.isPunct(",")) {
          this.next();
          if (!this.isPunct(")")) {
            const options = this.parseOptions({ allowed: ["name", "exact"] });
            const name = this.optionString({ options, key: "name" });
            if (name !== undefined) locator.name = name;
            const exact = this.optionBoolean({ options, key: "exact" });
            if (exact !== undefined) locator.exact = exact;
          }
        }
        break;
      }
      case "getByLabel":
      case "getByText":
      case "getByPlaceholder": {
        const field =
          kind === "getByLabel"
            ? "label"
            : kind === "getByText"
              ? "text"
              : "placeholder";
        locator[field] = this.expectString({ what: `the ${field}` });
        if (this.isPunct(",")) {
          this.next();
          if (!this.isPunct(")")) {
            const options = this.parseOptions({ allowed: ["exact"] });
            const exact = this.optionBoolean({ options, key: "exact" });
            if (exact !== undefined) locator.exact = exact;
          }
        }
        break;
      }
      case "getByTestId": {
        locator.testId = this.expectString({ what: "the test id" });
        break;
      }
      case "locator": {
        const selector = this.expectString({ what: "the selector" });
        if (XPATH_LIKE.test(selector)) {
          locator.xpath = selector.replace(/^xpath=/, "");
        } else if (ENGINE_PREFIX.test(selector)) {
          this.fail({
            message: `Selector engines like "${selector.split("=")[0]}=" are not supported; use getByRole/getByText/... or a plain CSS selector`,
          });
        } else {
          locator.css = selector;
        }
        break;
      }
    }
    this.expectPunct(")");
    return locator;
  }

  private parseLocatorChain(): Locator {
    const pageToken = this.expectIdent();
    if (pageToken.value !== "page") {
      this.fail({
        message: `Locators start from "page", for example page.getByRole('button'); found "${pageToken.value}"`,
        token: pageToken,
      });
    }
    this.expectPunct(".");
    const locator = this.parseLocatorFactory();
    let filtered = false;
    let indexed = false;
    while (this.isPunct(".")) {
      const dot = this.next();
      const methodToken = this.expectIdent();
      const method = methodToken.value;
      if (indexed) {
        this.fail({
          message: `Nothing can follow .first()/.last()/.nth(); apply .${method}() earlier in the chain`,
          token: dot,
        });
      }
      switch (method) {
        case "first": {
          this.expectPunct("(");
          this.expectPunct(")");
          locator.nth = 0;
          indexed = true;
          break;
        }
        case "last": {
          this.expectPunct("(");
          this.expectPunct(")");
          locator.nth = -1;
          indexed = true;
          break;
        }
        case "nth": {
          this.expectPunct("(");
          const numberToken = this.peek();
          if (numberToken.kind !== "number") {
            this.fail({
              message: `nth() needs a whole number but found ${this.describe(numberToken)}`,
              token: numberToken,
            });
          } else if (numberToken.value > 1000) {
            this.fail({
              message: "nth() index must be at most 1000",
              token: numberToken,
            });
          }
          this.next();
          this.expectPunct(")");
          locator.nth = (numberToken as Extract<Token, { kind: "number" }>)
            .value;
          indexed = true;
          break;
        }
        case "filter": {
          if (filtered) {
            this.fail({
              message: "Only one .filter() is supported",
              token: methodToken,
            });
          }
          this.expectPunct("(");
          const options = this.parseOptions({ allowed: ["hasText"] });
          this.expectPunct(")");
          const hasText = this.optionString({ options, key: "hasText" });
          if (hasText === undefined) {
            this.fail({
              message: "filter() needs { hasText: '...' }",
              token: methodToken,
            });
          }
          locator.hasText = hasText;
          filtered = true;
          break;
        }
        default: {
          this.fail({
            message: `Unsupported locator method ".${method}()". Supported: .first(), .last(), .nth(n), .filter({ hasText })`,
            token: methodToken,
          });
        }
      }
    }
    return locator;
  }

  parseStatement(): ExpectCheck {
    const first = this.peek();
    if (first.kind === "ident" && first.value === "await") this.next();

    const expectToken = this.expectIdent();
    if (expectToken.value !== "expect") {
      this.fail({
        message: `Start with expect(...), for example expect(page.getByRole('button')).toBeVisible(); found "${expectToken.value}"`,
        token: expectToken,
      });
    }
    this.expectPunct("(");

    let target: Locator | undefined;
    const subjectToken = this.peek();
    const afterPage = this.tokens[this.index + 1];
    const isPageSubject =
      subjectToken.kind === "ident" &&
      subjectToken.value === "page" &&
      afterPage.kind === "punct" &&
      (afterPage.value === ")" || afterPage.value === ",");
    if (isPageSubject) {
      this.next();
    } else {
      target = this.parseLocatorChain();
    }
    if (this.isPunct(",")) this.next(); // trailing comma (prettier style)
    this.expectPunct(")");
    this.expectPunct(".");

    let not = false;
    const maybeNot = this.peek();
    if (maybeNot.kind === "ident" && maybeNot.value === "not") {
      this.next();
      not = true;
      this.expectPunct(".");
    }

    const matcherToken = this.expectIdent();
    const matcher = matcherToken.value;
    if (!(ALL_MATCHERS as readonly string[]).includes(matcher)) {
      this.fail({
        message: `Unsupported matcher ".${matcher}()". ${SUPPORTED_SUMMARY}`,
        token: matcherToken,
      });
    }
    const typedMatcher = matcher as Matcher;
    const pageMatcher = isPageMatcher(typedMatcher);
    if (pageMatcher && target !== undefined) {
      this.fail({
        message: `${matcher} checks the page; use expect(page).${matcher}(...)`,
        token: matcherToken,
      });
    }
    if (!pageMatcher && target === undefined) {
      this.fail({
        message: `${matcher} needs an element, for example expect(page.getByRole('button')).${matcher}()`,
        token: matcherToken,
      });
    }

    this.expectPunct("(");
    let expected: ExpectedValue | undefined;
    const expects = MATCHER_EXPECTS[typedMatcher];
    if (expects === "count") {
      const numberToken = this.peek();
      if (numberToken.kind !== "number") {
        this.fail({
          message: `${matcher} needs a whole number but found ${this.describe(numberToken)}`,
          token: numberToken,
        });
      }
      this.next();
      expected = (numberToken as Extract<Token, { kind: "number" }>).value;
    } else if (expects === "textOrRegex") {
      const valueToken = this.peek();
      if (valueToken.kind === "string") {
        this.next();
        expected = valueToken.value;
      } else if (valueToken.kind === "regex") {
        this.next();
        expected =
          valueToken.flags.length > 0
            ? { regex: valueToken.pattern, flags: valueToken.flags }
            : { regex: valueToken.pattern };
      } else {
        this.fail({
          message: `${matcher} needs a quoted string or a /regex/ but found ${this.describe(valueToken)}`,
          token: valueToken,
        });
      }
    }

    let timeoutMs: number | undefined;
    const hasOptions = expects === "none" ? !this.isPunct(")") : this.isPunct(",");
    if (hasOptions) {
      if (expects !== "none") this.next();
      if (!this.isPunct(")")) {
        const options = this.parseOptions({ allowed: ["timeout"] });
        const timeout = options.get("timeout");
        if (timeout) {
          if (typeof timeout.value !== "number") {
            this.fail({
              message: "timeout must be a number of milliseconds",
              token: timeout.token,
            });
          } else if (timeout.value < 100) {
            this.fail({
              message: "timeout must be at least 100 ms",
              token: timeout.token,
            });
          }
          timeoutMs = timeout.value as number;
        }
      }
    }
    this.expectPunct(")");
    if (this.isPunct(";")) this.next();
    const trailing = this.peek();
    if (trailing.kind !== "eof") {
      this.fail({
        message: `Unexpected ${this.describe(trailing)} after the expression; only one expect(...) per check is supported`,
        token: trailing,
      });
    }

    const check: ExpectCheck = { matcher: typedMatcher };
    if (target) check.target = target;
    if (expected !== undefined) check.expected = expected;
    if (not) check.not = true;
    if (timeoutMs !== undefined) check.timeoutMs = timeoutMs;
    return check;
  }
}

/** Parses one Playwright `expect(...)` line into the content of a `check` step. */
export function parseExpect({ text }: { text: string }): ParseExpectResult {
  const tokenized = tokenizeExpect({ text });
  if (!tokenized.ok) return tokenized;
  if (tokenized.tokens.length === 1) {
    return {
      ok: false,
      error: {
        message:
          "Enter a check, for example expect(page.getByRole('button', { name: 'Sign in' })).toBeVisible()",
        offset: 0,
        line: 1,
        column: 1,
      },
    };
  }
  try {
    const check = new Parser(tokenized.tokens).parseStatement();
    // Safety net: the structured schema is the source of truth.
    const validated = checkStepSchema.safeParse({
      ...check,
      id: "check",
      type: "check",
    });
    if (!validated.success) {
      const issue = validated.error.issues[0];
      return {
        ok: false,
        error: {
          message: issue?.message ?? "Invalid check",
          offset: 0,
          line: 1,
          column: 1,
        },
      };
    }
    return { ok: true, check };
  } catch (error) {
    if (error instanceof ParseFailure) return { ok: false, error: error.error };
    throw error;
  }
}

// ---------------------------------------------------------------------------
// Printer
// ---------------------------------------------------------------------------

export type PrintExpectResult =
  | { ok: true; text: string }
  | { ok: false; reason: string };

function quoteString({ value }: { value: string }): string {
  let out = "'";
  for (const ch of value) {
    const code = ch.codePointAt(0) ?? 0;
    switch (ch) {
    case "\\": {
    out += "\\\\";
    break;
    }
    case "'": {
    out += String.raw`\'`;
    break;
    }
    case "\n": {
    out += String.raw`\n`;
    break;
    }
    case "\r": {
    out += String.raw`\r`;
    break;
    }
    case "\t": {
    out += String.raw`\t`;
    break;
    }
    default: { if (code < 0x20 || code === 0x7F) {
      out += String.raw`\x${code.toString(16).padStart(2, "0")}`;
    } else if (code === 0x20_28 || code === 0x20_29) {
      out += String.raw`\u${code.toString(16).padStart(4, "0")}`;
    } else out += ch;
    }
    }
  }
  return `${out}'`;
}

/** Escapes unescaped `/` outside character classes so the pattern is a valid literal body. */
function escapeRegexBody({ pattern }: { pattern: string }): string {
  let out = "";
  let inClass = false;
  for (let i = 0; i < pattern.length; i += 1) {
    const ch = pattern[i];
    if (ch === "\\") {
      out += ch + (pattern[i + 1] ?? "");
      i += 1;
      continue;
    }
    if (ch === "[") inClass = true;
    else if (ch === "]") inClass = false;
    if (ch === "/" && !inClass) out += String.raw`\/`;
    else if (ch === "\n") out += String.raw`\n`;
    else if (ch === "\r") out += String.raw`\r`;
    else out += ch;
  }
  return out;
}

function printOptions({
  entries,
}: {
  entries: [string, string | number | boolean | undefined][];
}): string {
  const parts = entries
    .filter((entry): entry is [string, string | number | boolean] => entry[1] !== undefined)
    .map(([key, value]) =>
      typeof value === "string"
        ? `${key}: ${quoteString({ value })}`
        : `${key}: ${String(value)}`,
    );
  return parts.length === 0 ? "" : `{ ${parts.join(", ")} }`;
}

/** Prints a locator in canonical Playwright syntax, or explains why it cannot be expressed. */
export function printLocator({
  locator,
}: {
  locator: Locator;
}): { ok: true; text: string } | { ok: false; reason: string } {
  const strategies = locatorStrategies({ locator });
  if (strategies.length !== 1) {
    return {
      ok: false,
      reason:
        strategies.length === 0
          ? "The locator has no strategy"
          : `The locator combines ${strategies.join(" and ")}; the text form supports one strategy per locator`,
    };
  }
  const [strategy] = strategies;
  let base: string;
  switch (strategy) {
    case "role": {
      const options = printOptions({
        entries: [
          ["name", locator.name],
          ["exact", locator.exact],
        ],
      });
      base = `page.getByRole(${quoteString({ value: locator.role as string })}${options ? `, ${options}` : ""})`;
      break;
    }
    case "label":
    case "text":
    case "placeholder": {
      const fn =
        strategy === "label"
          ? "getByLabel"
          : strategy === "text"
            ? "getByText"
            : "getByPlaceholder";
      const options = printOptions({ entries: [["exact", locator.exact]] });
      base = `page.${fn}(${quoteString({ value: locator[strategy] as string })}${options ? `, ${options}` : ""})`;
      break;
    }
    case "testId": {
      base = `page.getByTestId(${quoteString({ value: locator.testId as string })})`;
      break;
    }
    case "css": {
      const css = locator.css as string;
      if (XPATH_LIKE.test(css) || ENGINE_PREFIX.test(css)) {
        return {
          ok: false,
          reason:
            "This CSS selector starts like an XPath or engine prefix, which the text form would misread; edit it in the form",
        };
      }
      base = `page.locator(${quoteString({ value: locator.css as string })})`;
      break;
    }
    case "xpath": {
      base = `page.locator(${quoteString({ value: `xpath=${locator.xpath as string}` })})`;
      break;
    }
  }
  if (strategy !== "role" && locator.name !== undefined) {
    return { ok: false, reason: "name only applies to role locators" };
  }
  if (
    (strategy === "testId" || strategy === "css" || strategy === "xpath") &&
    locator.exact !== undefined
  ) {
    return { ok: false, reason: `exact does not apply to ${strategy} locators` };
  }
  if (locator.hasText !== undefined) {
    base += `.filter({ hasText: ${quoteString({ value: locator.hasText })} })`;
  }
  if (locator.nth !== undefined) {
    base +=
      locator.nth === 0
        ? ".first()"
        : locator.nth === -1
          ? ".last()"
          : `.nth(${locator.nth})`;
  }
  return { ok: true, text: base };
}

/** Prints the content of a `check` step as one canonical Playwright line. */
export function printExpect({
  step,
}: {
  step: ExpectCheck;
}): PrintExpectResult {
  let subject = "page";
  if (step.target !== undefined) {
    const printed = printLocator({ locator: primaryLocator({ target: step.target }) });
    if (!printed.ok) return printed;
    subject = printed.text;
  }
  const expects = MATCHER_EXPECTS[step.matcher];
  const args: string[] = [];
  if (expects !== "none") {
    const expected = step.expected;
    if (expected === undefined) {
      return { ok: false, reason: `${step.matcher} needs an expected value` };
    }
    if (typeof expected === "number") args.push(String(expected));
    else if (typeof expected === "string") {
      args.push(quoteString({ value: expected }));
    } else {
      args.push(
        `/${escapeRegexBody({ pattern: expected.regex })}/${expected.flags ?? ""}`,
      );
    }
  }
  if (step.timeoutMs !== undefined) {
    args.push(printOptions({ entries: [["timeout", step.timeoutMs]] }));
  }
  return {
    ok: true,
    text: `expect(${subject})${step.not ? ".not" : ""}.${step.matcher}(${args.join(", ")})`,
  };
}

/** Prints a full `check` step (convenience over {@link printExpect}). */
export function printCheckStep({ step }: { step: CheckStep }): PrintExpectResult {
  return printExpect({ step });
}

/**
 * Applies edited Playwright text to an existing check step: step metadata
 * (`id`, `name`, `retries`) is kept, the assertion content is replaced, and the
 * target's `fallbacks` survive when the primary locator is unchanged (the text
 * form cannot show them).
 */
export function applyExpectText({
  step,
  text,
}: {
  step: CheckStep;
  text: string;
}): { ok: true; step: CheckStep } | { ok: false; error: ExpectSyntaxError } {
  const parsed = parseExpect({ text });
  if (!parsed.ok) return parsed;
  const { check } = parsed;
  const next: CheckStep = {
    id: step.id,
    type: "check",
    matcher: check.matcher,
  };
  if (step.name !== undefined) next.name = step.name;
  if (step.retries !== undefined) next.retries = step.retries;
  if (check.timeoutMs !== undefined) next.timeoutMs = check.timeoutMs;
  if (check.expected !== undefined) next.expected = check.expected;
  if (check.not) next.not = true;
  if (check.target) {
    const unchanged =
      step.target !== undefined &&
      locatorKey({ locator: primaryLocator({ target: step.target }) }) ===
        locatorKey({ locator: check.target });
    next.target =
      unchanged && step.target?.fallbacks
        ? { ...check.target, fallbacks: step.target.fallbacks }
        : check.target;
  }
  return { ok: true, step: next };
}

/** Builds a fresh check step from Playwright text (for the "add check" box). */
export function checkStepFromExpectText({
  id,
  text,
}: {
  id: string;
  text: string;
}): { ok: true; step: CheckStep } | { ok: false; error: ExpectSyntaxError } {
  return applyExpectText({
    step: { id, type: "check", matcher: "toBeVisible" },
    text,
  });
}
