/**
 * Tokenizer for the Playwright `expect` subset. Hand written, no `eval`, no
 * `Function`, no regular-expression execution: input is only ever scanned
 * character by character.
 */

export interface SourcePosition {
  /** 0-based offset into the text. */
  offset: number;
  /** 1-based line. */
  line: number;
  /** 1-based column. */
  column: number;
}

export interface ExpectSyntaxError extends SourcePosition {
  message: string;
}

export type Token = SourcePosition &
  (
    | { kind: "ident"; value: string }
    | { kind: "string"; value: string }
    | { kind: "number"; value: number }
    | { kind: "regex"; pattern: string; flags: string }
    | { kind: "punct"; value: "(" | ")" | "{" | "}" | "," | "." | ":" | ";" }
    | { kind: "eof" }
  );

export type TokenizeResult =
  | { ok: true; tokens: Token[] }
  | { ok: false; error: ExpectSyntaxError };

const PUNCT = new Set(["(", ")", "{", "}", ",", ".", ":", ";"]);
const REGEX_FLAGS = new Set(["d", "g", "i", "m", "s", "u", "v", "y"]);
/** Upper bound for a whole expect line; keeps the scanner trivially cheap. */
export const MAX_EXPECT_TEXT_LENGTH = 4000;

function isIdentStart(ch: string): boolean {
  return /[A-Za-z_$]/.test(ch);
}
function isIdentPart(ch: string): boolean {
  return /[A-Za-z0-9_$]/.test(ch);
}
function isDigit(ch: string): boolean {
  return ch >= "0" && ch <= "9";
}

const SIMPLE_ESCAPES: Record<string, string> = {
  n: "\n",
  r: "\r",
  t: "\t",
  b: "\b",
  f: "\f",
  v: "\v",
  "0": "\0",
};

export function tokenizeExpect({ text }: { text: string }): TokenizeResult {
  const tokens: Token[] = [];
  let offset = 0;
  let line = 1;
  let column = 1;

  const here = (): SourcePosition => ({ offset, line, column });
  const advance = (): string => {
    const ch = text[offset];
    offset += 1;
    if (ch === "\n") {
      line += 1;
      column = 1;
    } else {
      column += 1;
    }
    return ch;
  };
  const fail = ({
    message,
    at,
  }: {
    message: string;
    at: SourcePosition;
  }): TokenizeResult => ({ ok: false, error: { message, ...at } });

  if (text.length > MAX_EXPECT_TEXT_LENGTH) {
    return fail({
      message: `Expression is too long (max ${MAX_EXPECT_TEXT_LENGTH} characters)`,
      at: here(),
    });
  }

  while (offset < text.length) {
    const ch = text[offset];

    if (ch === " " || ch === "\t" || ch === "\n" || ch === "\r") {
      advance();
      continue;
    }

    const start = here();

    if (isIdentStart(ch)) {
      let value = "";
      while (offset < text.length && isIdentPart(text[offset])) {
        value += advance();
      }
      tokens.push({ kind: "ident", value, ...start });
      continue;
    }

    if (isDigit(ch)) {
      let digits = "";
      while (offset < text.length && isDigit(text[offset])) {
        digits += advance();
      }
      if (
        offset < text.length &&
        (text[offset] === "." || isIdentStart(text[offset]))
      ) {
        return fail({
          message: "Only whole numbers are supported",
          at: here(),
        });
      }
      if (digits.length > 9) {
        return fail({ message: "Number is too large", at: start });
      }
      tokens.push({ kind: "number", value: Number(digits), ...start });
      continue;
    }

    if (ch === "'" || ch === '"') {
      const quote = advance();
      let value = "";
      let closed = false;
      while (offset < text.length) {
        const c = text[offset];
        if (c === quote) {
          advance();
          closed = true;
          break;
        }
        if (c === "\n" || c === "\r") break;
        if (c === "\\") {
          advance();
          if (offset >= text.length) break;
          const esc = advance();
          switch (esc) {
          case "x": {
            const hex = text.slice(offset, offset + 2);
            if (!/^[0-9a-fA-F]{2}$/.test(hex)) {
              return fail({ message: String.raw`Invalid \x escape`, at: here() });
            }
            value += String.fromCodePoint(Number.parseInt(hex, 16));
            advance();
            advance();
          
          break;
          }
          case "u": {
            const hex = text.slice(offset, offset + 4);
            if (!/^[0-9a-fA-F]{4}$/.test(hex)) {
              return fail({ message: String.raw`Invalid \u escape`, at: here() });
            }
            value += String.fromCodePoint(Number.parseInt(hex, 16));
            for (let i = 0; i < 4; i += 1) advance();
          
          break;
          }
          case "\n": {
            // line continuation
          
          break;
          }
          default: {
            value += SIMPLE_ESCAPES[esc] ?? esc;
          }
          }
          continue;
        }
        value += advance();
      }
      if (!closed) {
        return fail({ message: "Unterminated string", at: start });
      }
      tokens.push({ kind: "string", value, ...start });
      continue;
    }

    if (ch === "`") {
      return fail({
        message:
          "Template literals are not supported; use a quoted string like 'text'",
        at: start,
      });
    }

    if (ch === "/") {
      const next = text[offset + 1];
      if (next === "/" || next === "*") {
        return fail({ message: "Comments are not supported", at: start });
      }
      advance();
      let pattern = "";
      let inClass = false;
      let closed = false;
      while (offset < text.length) {
        const c = text[offset];
        if (c === "\n" || c === "\r") break;
        if (c === "\\") {
          pattern += advance();
          if (offset >= text.length || text[offset] === "\n") break;
          pattern += advance();
          continue;
        }
        if (c === "[") inClass = true;
        else if (c === "]") inClass = false;
        else if (c === "/" && !inClass) {
          advance();
          closed = true;
          break;
        }
        pattern += advance();
      }
      if (!closed) {
        return fail({
          message: "Unterminated regular expression",
          at: start,
        });
      }
      let flags = "";
      while (offset < text.length && isIdentPart(text[offset])) {
        const flag = advance();
        if (!REGEX_FLAGS.has(flag) || flags.includes(flag)) {
          return fail({
            message: `Unsupported regular expression flag "${flag}"`,
            at: start,
          });
        }
        flags += flag;
      }
      if (pattern.length === 0) {
        return fail({ message: "Empty regular expression", at: start });
      }
      tokens.push({ kind: "regex", pattern, flags, ...start });
      continue;
    }

    if (PUNCT.has(ch)) {
      advance();
      tokens.push({
        kind: "punct",
        value: ch as "(" | ")" | "{" | "}" | "," | "." | ":" | ";",
        ...start,
      });
      continue;
    }

    const hint =
      ch === "-"
        ? " (negative numbers are not supported; use .last() for the last match)"
        : ch === "["
          ? " (indexing is not supported)"
          : "";
    return fail({
      message: `Unexpected character "${ch}"${hint}`,
      at: start,
    });
  }

  tokens.push({ kind: "eof", ...here() });
  return { ok: true, tokens };
}
