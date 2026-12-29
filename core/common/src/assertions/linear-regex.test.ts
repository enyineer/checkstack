import { describe, expect, it } from "bun:test";
import { compileLinearRegex, PatternLimitError, UnsupportedPatternError } from "./linear-regex";

/** The match as `RegExp` and as this matcher report it. */
function both({ pattern, text }: { pattern: string; text: string }) {
  const native = new RegExp(pattern).exec(text);
  return {
    native: native ? Array.from(native) : undefined,
    linear: compileLinearRegex({ pattern }).exec({ text }),
  };
}

describe("same match as RegExp", () => {
  it.each([
    ["trace[_-]?id[=:]\\s*([0-9a-fA-F-]{16,36})", "x trace_id=0123456789abcdef-01 y"],
    ["^(\\d{1,3}\\.){3}\\d{1,3}$", "10.20.30.40"],
    ["(a|ab)(c|bcd)(d*)", "abcd"],
    ["(z)((a+)?(b+)?(c))*", "zaacbbbcac"],
    ["(?=(a+))a*b\\1", "baaabac"],
    ["(.*?)a(?!(a+)b\\2c)\\2(.*)", "baaabaac"],
    ["(?<=(\\d+)(\\d+))$", "1053"],
    ["(?<!a)b", "ab b"],
    ["(?<id>x)|(?<other>y)", "zy"],
    ["(?:)*x", "x"],
    ["(a*)*", "b"],
    ["[^]a", "\na"],
    [".a", "\na"],
    ["\\u0041\\x42\\103\\cJ", "ABC\n"],
    ["a{,3}", "a{,3}"],
    ["[]", "a"],
    ["\\bfoo\\B", "foobar"],
    ["é+", "caféé"],
  ])("%s on %j", (pattern, text) => {
    const { native, linear } = both({ pattern, text });
    expect(linear).toEqual(native);
  });

  it("for generated patterns and texts", () => {
    let state = 20_260_101;
    const next = (limit: number): number => {
      state = (state * 1_103_515_245 + 12_345) % 2_147_483_648;
      return (state >>> 8) % limit;
    };
    const pick = (options: string[]): string => options[next(options.length)]!;
    const atom = (depth: number): string => {
      const kind = next(depth > 0 ? 14 : 8);
      if (kind < 5) return pick(["a", "b", "ab", "."]);
      if (kind < 7) return pick(["[ab]", "[^a]", "\\w", "\\s", "\\d", "\\1"]);
      if (kind < 8) return pick(["^", "$", "\\b", "\\B"]);
      const open = kind < 11 ? "(" : pick(["(?:", "(?=", "(?!", "(?<=", "(?<!"]);
      return `${open}${alternatives(depth - 1)})`;
    };
    const item = (depth: number): string => {
      const part = atom(depth);
      const fixed = /^(\^|\$|\\b|\\B|\(\?<?[=!])/.test(part);
      const repeat = pick(["*", "+", "?", "{2}", "{0,2}", "{1,}", "*?", "+?", "{1,3}?"]);
      return !fixed && next(3) === 0 ? part + repeat : part;
    };
    const alternatives = (depth: number): string => {
      let out = Array.from({ length: next(4) }, () => item(depth)).join("");
      while (next(4) === 0) out += `|${item(depth)}`;
      return out;
    };
    const differences: string[] = [];
    let matches = 0;
    for (let round = 0; round < 15_000; round++) {
      const pattern = alternatives(3);
      const text = Array.from({ length: next(9) }, () => pick(["a", "b", "a", " ", "1", "\n"])).join("");
      const { native, linear } = both({ pattern, text });
      if (native) matches += 1;
      if (!Bun.deepEquals(native, linear)) differences.push(`/${pattern}/ on ${JSON.stringify(text)}`);
    }
    expect(matches).toBeGreaterThan(3000);
    expect(differences).toEqual([]);
  });
});

describe("bounded work", () => {
  it.each([
    ["error.*code.*id.*timeout", "error code id "],
    ["(a+)+$", "a"],
    ["(a|a)*b", "a"],
    ["(?:a*)*(?:a*)*b", "a"],
    ["\\d+\\d+(x)", "1"],
  ])("%s grows with the text, not faster", (pattern, piece) => {
    const regex = compileLinearRegex({ pattern });
    const cost = (length: number): number => {
      const budget = { steps: 1e9 };
      expect(regex.test({ text: `${piece.repeat(length / piece.length)}!`, budget })).toBe(false);
      return 1e9 - budget.steps;
    };
    expect(cost(28_000) / cost(2800)).toBeLessThan(11);
  });

  it("stops at its budget", () => {
    const regex = compileLinearRegex({ pattern: "(a+)+\\1b" });
    expect(() => regex.test({ text: "a".repeat(100), budget: { steps: 10_000 } })).toThrow(PatternLimitError);
  });

  it("refuses what it cannot run, and what RegExp refuses", () => {
    expect(() => compileLinearRegex({ pattern: "(a{1000}){1000}" })).toThrow(PatternLimitError);
    expect(() => compileLinearRegex({ pattern: "(" })).toThrow(SyntaxError);
    let nativeAcceptsFlags = true;
    try {
      new RegExp("(?i:a)");
    } catch {
      nativeAcceptsFlags = false;
    }
    expect(() => compileLinearRegex({ pattern: "(?i:a)" })).toThrow(
      nativeAcceptsFlags ? UnsupportedPatternError : SyntaxError,
    );
  });

  it("does not hang on a huge count of an empty group", () => {
    expect(compileLinearRegex({ pattern: "(?:){999999999}x" }).test({ text: "x" })).toBe(true);
  });
});
