/* eslint-disable unicorn/prefer-code-point -- without the "u" flag a RegExp works on
   UTF-16 units, so this matcher must compare units, not code points. */
/**
 * A regular expression matcher whose work is bounded.
 *
 * `RegExp` backtracks: an ordinary pattern such as `error.*code.*timeout` needs
 * minutes on a long line that repeats its words, and nothing can interrupt it.
 * This matcher explores the same alternatives in the same order, so it finds the
 * same match and the same capture groups, but it remembers every position at
 * which a part of the pattern has already failed and never tries it twice. The
 * work is then proportional to `pattern length x text length`.
 *
 * Backreferences cannot be remembered this way (whether they match depends on
 * the text captured so far). A pattern with one runs without the memory and, as
 * every pattern, stops with {@link PatternLimitError} at its step limit.
 *
 * Supported is everything `new RegExp(pattern)` accepts without flags, inline
 * flag groups such as `(?i:...)` included. Pure module: no IO, browser-safe.
 */
import { isBrandedInstance } from "../shared-state";

const LIMIT_BRAND = Symbol.for("checkstack.common.PatternLimitError");

/** The pattern needs more work, or more room, than one match may use. */
export class PatternLimitError extends Error {
  override name = "PatternLimitError";
  /** Recognized by `instanceof` across copies of this package. */
  readonly [LIMIT_BRAND] = true;

  static override [Symbol.hasInstance](value: unknown): boolean {
    return isBrandedInstance({ self: this, base: PatternLimitError, brand: LIMIT_BRAND, value });
  }
}

/** The pattern compiles as a `RegExp` but uses something this matcher lacks. */
export class UnsupportedPatternError extends Error {
  override name = "UnsupportedPatternError";
}

/** Steps of one match before it is given up: well below a second of work. */
export const DEFAULT_PATTERN_STEPS = 20_000_000;
/** Compiled size limit. Counted repeats are written out: `a{500}` is 500 long. */
export const MAX_PATTERN_INSTRUCTIONS = 10_000;
const MAX_NESTING = 200;

/** Work left for one or several matches; every step takes one off. */
export interface PatternBudget {
  steps: number;
}

/** The matched text at index 0, then the capture groups, like `RegExp.exec`. */
export type PatternMatch = Array<string | undefined>;

export interface LinearRegex {
  readonly groupCount: number;
  readonly hasBackreference: boolean;
  exec(args: { text: string; budget?: PatternBudget }): PatternMatch | undefined;
  test(args: { text: string; budget?: PatternBudget }): boolean;
}

// ============================================================================
// PARSER
// ============================================================================

type AssertionKind = "start" | "end" | "lineStart" | "lineEnd" | "boundary" | "notBoundary";

/** The flags in force at a place in the pattern; `(?i-s:...)` changes them. */
interface InlineFlags {
  i: boolean;
  m: boolean;
  s: boolean;
}

type PatternNode =
  | { type: "char"; accepts: (code: number) => boolean; literal?: string }
  | { type: "assert"; kind: AssertionKind }
  | { type: "look"; behind: boolean; negate: boolean; body: PatternNode }
  | { type: "group"; index: number; body: PatternNode }
  | { type: "backreference"; groups: () => number[]; ignoreCase: boolean }
  | { type: "sequence"; items: PatternNode[] }
  | { type: "alternatives"; items: PatternNode[] }
  | {
      type: "repeat";
      min: number;
      max: number;
      lazy: boolean;
      body: PatternNode;
      /** Groups inside the body: cleared at the start of every round. */
      groupsFrom: number;
      groupsTo: number;
    };

/** One character of a class or escape, decided by the native engine itself. */
function classMatcher(source: string, { i }: InlineFlags): (code: number) => boolean {
  const native = new RegExp(`^(?:${source})$`, i ? "i" : "");
  const known = new Int8Array(256).fill(-1);
  return (code) => {
    if (code >= known.length) return native.test(String.fromCharCode(code));
    let verdict = known[code]!;
    if (verdict === -1) {
      verdict = native.test(String.fromCharCode(code)) ? 1 : 0;
      known[code] = verdict;
    }
    return verdict === 1;
  };
}

const literalMatcher =
  (wanted: number) =>
  (code: number): boolean =>
    code === wanted;

const isLineTerminator = (code: number): boolean =>
  code === 10 || code === 13 || code === 0x20_28 || code === 0x20_29;

/** Every character but the line terminators. */
const anyMatcher = (code: number): boolean => !isLineTerminator(code);

/** How `RegExp` compares a character when it ignores case (without the "u" flag). */
function foldCase(code: number): number {
  const upper = String.fromCharCode(code).toUpperCase();
  if (upper.length !== 1) return code;
  const folded = upper.charCodeAt(0);
  return code >= 128 && folded < 128 ? code : folded;
}

const ESCAPED_CHARACTER =
  /^\\(?:c[A-Za-z]|x[0-9A-Fa-f]{2}|u[0-9A-Fa-f]{4}|[0-3][0-7]{0,2}|[4-7][0-7]?|[^])/;
const COUNTED_REPEAT = /^\{(\d+)(,(\d*))?\}/;

class PatternParser {
  private position = 0;
  private groupsSeen = 0;
  private depth = 0;
  private flags: InlineFlags = { i: false, m: false, s: false };
  private readonly named = new Map<string, number[]>();
  private readonly hasNamedGroups: boolean;
  hasBackreference = false;

  constructor(
    private readonly source: string,
    private readonly groupCount: number,
  ) {
    this.hasNamedGroups = new RegExp(`${source}|`).exec("")?.groups !== undefined;
  }

  parse(): PatternNode {
    const node = this.alternatives();
    if (this.position < this.source.length) {
      throw new UnsupportedPatternError("the pattern cannot be read");
    }
    return node;
  }

  private alternatives(): PatternNode {
    this.depth += 1;
    if (this.depth > MAX_NESTING) throw new PatternLimitError("the pattern is nested too deeply");
    const items = [this.sequence()];
    while (this.source[this.position] === "|") {
      this.position += 1;
      items.push(this.sequence());
    }
    this.depth -= 1;
    return items.length === 1 ? items[0]! : { type: "alternatives", items };
  }

  private sequence(): PatternNode {
    const items: PatternNode[] = [];
    while (this.position < this.source.length) {
      const next = this.source[this.position];
      if (next === "|" || next === ")") break;
      const groupsFrom = this.groupsSeen + 1;
      items.push(this.repeated({ body: this.atom(), groupsFrom }));
    }
    return { type: "sequence", items };
  }

  private repeated({ body, groupsFrom }: { body: PatternNode; groupsFrom: number }): PatternNode {
    const next = this.source[this.position];
    let min = 0;
    let max = Number.POSITIVE_INFINITY;
    if (next === "*" || next === "+" || next === "?") {
      if (next === "+") min = 1;
      if (next === "?") max = 1;
      this.position += 1;
    } else {
      const counted =
        next === "{" ? COUNTED_REPEAT.exec(this.source.slice(this.position)) : null;
      if (!counted) return body;
      min = Number(counted[1]);
      if (counted[2] === undefined) max = min;
      else if (counted[3]) max = Number(counted[3]);
      this.position += counted[0].length;
    }
    const lazy = this.source[this.position] === "?";
    if (lazy) this.position += 1;
    return { type: "repeat", min, max, lazy, body, groupsFrom, groupsTo: this.groupsSeen };
  }

  private atom(): PatternNode {
    const char = this.source[this.position]!;
    if (char === "(") return this.group();
    if (char === "\\") return this.escape();
    if (char === "[") {
      const from = this.position;
      this.position += 1;
      while (this.position < this.source.length && this.source[this.position] !== "]") {
        this.position += this.source[this.position] === "\\" ? 2 : 1;
      }
      this.position += 1;
      return { type: "char", accepts: classMatcher(this.source.slice(from, this.position), this.flags) };
    }
    this.position += 1;
    const { i, m, s } = this.flags;
    if (char === ".") return { type: "char", accepts: s ? () => true : anyMatcher };
    if (char === "^") return { type: "assert", kind: m ? "lineStart" : "start" };
    if (char === "$") return { type: "assert", kind: m ? "lineEnd" : "end" };
    if (i) {
      // No `literal`: the text may spell it in the other case.
      const source = String.raw`\u${char.charCodeAt(0).toString(16).padStart(4, "0")}`;
      return { type: "char", accepts: classMatcher(source, this.flags) };
    }
    return { type: "char", accepts: literalMatcher(char.charCodeAt(0)), literal: char };
  }

  private group(): PatternNode {
    // The longest opening is "(?ims-:"; the engine has already checked its syntax.
    const rest = this.source.slice(this.position, this.position + 8);
    const look = /^\(\?(<?)([=!])/.exec(rest);
    if (look) {
      this.position += look[0].length;
      const body = this.groupBody();
      return { type: "look", behind: look[1] === "<", negate: look[2] === "!", body };
    }
    const plain = /^\(\?([ims]*)(?:-([ims]*))?:/.exec(rest);
    if (plain) {
      this.position += plain[0].length;
      const outer = this.flags;
      const flags = { ...outer };
      for (const flag of ["i", "m", "s"] as const) {
        if (plain[1]!.includes(flag)) flags[flag] = true;
        if (plain[2]?.includes(flag)) flags[flag] = false;
      }
      this.flags = flags;
      const body = this.groupBody();
      this.flags = outer;
      return body;
    }
    this.groupsSeen += 1;
    const index = this.groupsSeen;
    if (rest.startsWith("(?<")) {
      const end = this.source.indexOf(">", this.position);
      const name = this.source.slice(this.position + 3, end);
      this.named.set(name, [...(this.named.get(name) ?? []), index]);
      this.position = end + 1;
    } else if (rest.startsWith("(?")) {
      throw new UnsupportedPatternError(`groups that start with "${rest.slice(0, 3)}" are not supported`);
    } else {
      this.position += 1;
    }
    return { type: "group", index, body: this.groupBody() };
  }

  private groupBody(): PatternNode {
    const body = this.alternatives();
    this.position += 1; // the ")"
    return body;
  }

  private escape(): PatternNode {
    const rest = this.source.slice(this.position);
    if (rest[1] === "b" || rest[1] === "B") {
      this.position += 2;
      return { type: "assert", kind: rest[1] === "b" ? "boundary" : "notBoundary" };
    }
    const numbered = /^\\([1-9]\d*)/.exec(rest);
    if (numbered && Number(numbered[1]) <= this.groupCount) {
      const index = Number(numbered[1]);
      this.position += numbered[0].length;
      this.hasBackreference = true;
      return { type: "backreference", groups: () => [index], ignoreCase: this.flags.i };
    }
    const byName = this.hasNamedGroups ? /^\\k<([^>]*)>/.exec(rest) : null;
    if (byName) {
      const name = byName[1]!;
      this.position += byName[0].length;
      this.hasBackreference = true;
      // Resolved later: the group may follow the reference.
      return {
        type: "backreference",
        groups: () => this.named.get(name) ?? [],
        ignoreCase: this.flags.i,
      };
    }
    // `\c` without a letter is a backslash followed by an ordinary "c".
    if (/^\\c(?![A-Za-z])/.test(rest)) {
      this.position += 1;
      return { type: "char", accepts: literalMatcher(92) };
    }
    const source = ESCAPED_CHARACTER.exec(rest)?.[0] ?? rest.slice(0, 2);
    this.position += source.length;
    return { type: "char", accepts: classMatcher(source, this.flags) };
  }
}

/** The plain text every match starts with ("trace=" of `trace=(\\w+)`), if any. */
function literalPrefix(root: PatternNode): string {
  if (root.type !== "sequence") return "";
  let prefix = "";
  for (const item of root.items) {
    if (item.type !== "char" || item.literal === undefined) break;
    prefix += item.literal;
  }
  return prefix;
}

/** Whether a node can match without consuming a character. */
function canBeEmpty(node: PatternNode): boolean {
  switch (node.type) {
    case "char": {
      return false;
    }
    case "group": {
      return canBeEmpty(node.body);
    }
    case "sequence": {
      return node.items.every((item) => canBeEmpty(item));
    }
    case "alternatives": {
      return node.items.some((item) => canBeEmpty(item));
    }
    case "repeat": {
      return node.min === 0 || canBeEmpty(node.body);
    }
    default: {
      return true;
    }
  }
}

// ============================================================================
// COMPILER
// ============================================================================

type Instruction =
  | { op: "char"; accepts: (code: number) => boolean; back: boolean }
  | { op: "assert"; kind: AssertionKind }
  /** Try `first`, then `second`. `id` numbers the split for the memory. */
  | { op: "split"; id: number; first: number; second: number }
  | { op: "jump"; to: number }
  /** Remember the position in a register (a group edge or a round's start). */
  | { op: "save"; register: number }
  | { op: "clear"; from: number; to: number }
  /** Fail when the round that started at `register` consumed nothing. */
  | { op: "progress"; register: number }
  | { op: "look"; negate: boolean; body: number; next: number }
  | { op: "backreference"; groups: number[]; ignoreCase: boolean; back: boolean }
  | { op: "match" };

interface Program {
  code: Instruction[];
  splits: number;
  registers: number;
}

function compileProgram({ root, groupCount }: { root: PatternNode; groupCount: number }): Program {
  const code: Instruction[] = [];
  let splits = 0;
  let registers = (groupCount + 1) * 2;

  const add = <T extends Instruction>(instruction: T): T => {
    if (code.length >= MAX_PATTERN_INSTRUCTIONS) {
      throw new PatternLimitError("the pattern repeats too much; use smaller counts");
    }
    code.push(instruction);
    return instruction;
  };

  /** One optional round; `leave` is patched to the instruction after it. */
  const addSplit = ({ lazy }: { lazy: boolean }) => {
    const split = add({ op: "split" as const, id: splits, first: 0, second: 0 });
    splits += 1;
    const enter = code.length;
    return {
      leaveTo(target: number) {
        split.first = lazy ? target : enter;
        split.second = lazy ? enter : target;
      },
    };
  };

  const addRepeat = (node: Extract<PatternNode, { type: "repeat" }>, back: boolean) => {
    const round = () => {
      if (node.groupsTo >= node.groupsFrom) {
        add({ op: "clear", from: node.groupsFrom * 2, to: node.groupsTo * 2 + 1 });
      }
      addNode(node.body, back);
    };
    // `RegExp` refuses an optional round that consumes nothing.
    const optionalRound = () => {
      if (!canBeEmpty(node.body)) return round();
      const register = registers;
      registers += 1;
      add({ op: "save", register });
      round();
      add({ op: "progress", register });
    };
    for (let count = 0; count < node.min; count++) {
      const before = code.length;
      round();
      if (code.length === before) break; // an empty body: more rounds change nothing
    }
    if (node.max === Number.POSITIVE_INFINITY) {
      const start = code.length;
      const split = addSplit({ lazy: node.lazy });
      optionalRound();
      add({ op: "jump", to: start });
      split.leaveTo(code.length);
      return;
    }
    const rounds: Array<ReturnType<typeof addSplit>> = [];
    for (let count = node.min; count < node.max; count++) {
      rounds.push(addSplit({ lazy: node.lazy }));
      optionalRound();
    }
    for (const split of rounds) split.leaveTo(code.length);
  };

  /** `back`: inside a lookbehind, which reads from right to left. */
  const addNode = (node: PatternNode, back: boolean): void => {
    switch (node.type) {
      case "char": {
        add({ op: "char", accepts: node.accepts, back });
        return;
      }
      case "assert": {
        add({ op: "assert", kind: node.kind });
        return;
      }
      case "backreference": {
        add({ op: "backreference", groups: node.groups(), ignoreCase: node.ignoreCase, back });
        return;
      }
      case "group": {
        add({ op: "save", register: node.index * 2 + (back ? 1 : 0) });
        addNode(node.body, back);
        add({ op: "save", register: node.index * 2 + (back ? 0 : 1) });
        return;
      }
      case "sequence": {
        for (const item of back ? node.items.toReversed() : node.items) addNode(item, back);
        return;
      }
      case "alternatives": {
        const ends: Array<{ to: number }> = [];
        for (const [index, item] of node.items.entries()) {
          if (index === node.items.length - 1) {
            addNode(item, back);
            break;
          }
          const split = addSplit({ lazy: false });
          addNode(item, back);
          ends.push(add({ op: "jump" as const, to: 0 }));
          split.leaveTo(code.length);
        }
        for (const end of ends) end.to = code.length;
        return;
      }
      case "look": {
        const look = add({ op: "look" as const, negate: node.negate, body: 0, next: 0 });
        look.body = code.length;
        addNode(node.body, node.behind);
        add({ op: "match" });
        look.next = code.length;
        return;
      }
      case "repeat": {
        addRepeat(node, back);
        return;
      }
    }
  };

  add({ op: "save", register: 0 });
  addNode(root, false);
  add({ op: "save", register: 1 });
  add({ op: "match" });
  return { code, splits, registers };
}

// ============================================================================
// MATCHER
// ============================================================================

function isWordAt(text: string, index: number): boolean {
  const code = text.charCodeAt(index); // NaN outside the text
  return (
    (code >= 48 && code <= 57) ||
    (code >= 65 && code <= 90) ||
    (code >= 97 && code <= 122) ||
    code === 95
  );
}

function assertionHolds(kind: AssertionKind, text: string, position: number): boolean {
  switch (kind) {
    case "start": {
      return position === 0;
    }
    case "end": {
      return position === text.length;
    }
    case "lineStart": {
      return position === 0 || isLineTerminator(text.charCodeAt(position - 1));
    }
    case "lineEnd": {
      return position === text.length || isLineTerminator(text.charCodeAt(position));
    }
    default: {
      const boundary = isWordAt(text, position - 1) !== isWordAt(text, position);
      return boundary === (kind === "boundary");
    }
  }
}

const PAGE_BITS = 32_768;

/** The (split, position) pairs that were already tried, in pages made on demand. */
class TriedStates {
  private readonly pages: Array<Uint32Array | undefined> = [];

  /** Mark a state; false when it was marked before. */
  add(state: number): boolean {
    const pageIndex = Math.floor(state / PAGE_BITS);
    const bit = state % PAGE_BITS;
    const page = (this.pages[pageIndex] ??= new Uint32Array(PAGE_BITS / 32));
    const mask = 1 << (bit & 31);
    if ((page[bit >>> 5]! & mask) !== 0) return false;
    page[bit >>> 5]! |= mask;
    return true;
  }

  remove(state: number): void {
    const page = this.pages[Math.floor(state / PAGE_BITS)];
    const bit = state % PAGE_BITS;
    if (page) page[bit >>> 5]! &= ~(1 << (bit & 31));
  }
}

class Matcher {
  readonly registers: number[];
  private readonly tried: TriedStates | undefined;
  /** Old register values, to restore when an alternative fails. */
  private readonly undoRegister: number[] = [];
  private readonly undoValue: number[] = [];
  /** Alternatives left to try: instruction, position, undo length. */
  private readonly waiting: number[] = [];

  constructor(
    private readonly program: Program,
    private readonly text: string,
    private readonly budget: PatternBudget,
    remember: boolean,
  ) {
    this.registers = Array.from<number>({ length: program.registers }).fill(-1);
    this.tried = remember ? new TriedStates() : undefined;
  }

  private set(register: number, value: number): void {
    this.undoRegister.push(register);
    this.undoValue.push(this.registers[register]!);
    this.registers[register] = value;
  }

  private restore(length: number): void {
    while (this.undoRegister.length > length) {
      this.registers[this.undoRegister.pop()!] = this.undoValue.pop()!;
    }
  }

  /** The position after a backreference, or -1 when the text differs. */
  private afterBackreference(
    { groups, ignoreCase, back }: Extract<Instruction, { op: "backreference" }>,
    position: number,
  ): number {
    for (const group of groups) {
      const from = this.registers[group * 2]!;
      const to = this.registers[group * 2 + 1]!;
      if (from < 0 || to < 0) continue; // a group that did not take part matches nothing
      const length = to - from;
      this.budget.steps -= length;
      const start = back ? position - length : position;
      if (start < 0 || start + length > this.text.length) return -1;
      for (let offset = 0; offset < length; offset++) {
        const wanted = this.text.charCodeAt(from + offset);
        const found = this.text.charCodeAt(start + offset);
        if (wanted === found) continue;
        if (!ignoreCase || foldCase(wanted) !== foldCase(found)) return -1;
      }
      return back ? start : start + length;
    }
    return position;
  }

  /**
   * Run from an instruction and position to the next `match`. `insideLook`
   * forgets what it tried when it succeeds: those states did not fail.
   */
  run(entry: number, from: number, insideLook: boolean): boolean {
    const { code, splits } = this.program;
    const { text, budget, tried, waiting } = this;
    const waitingAtStart = waiting.length;
    const undoAtStart = this.undoRegister.length;
    const marked: number[] = [];
    let at = entry;
    let position = from;
    for (;;) {
      budget.steps -= 1;
      if (budget.steps < 0) {
        throw new PatternLimitError("the pattern needs too much work on this text; simplify it");
      }
      const instruction = code[at]!;
      let ok = true;
      switch (instruction.op) {
        case "char": {
          const index = instruction.back ? position - 1 : position;
          ok = index >= 0 && index < text.length && instruction.accepts(text.charCodeAt(index));
          position = instruction.back ? index : index + 1;
          at += 1;
          break;
        }
        case "split": {
          if (tried) {
            const state = position * splits + instruction.id;
            ok = tried.add(state);
            if (!ok) break;
            if (insideLook) marked.push(state);
          }
          waiting.push(instruction.second, position, this.undoRegister.length);
          at = instruction.first;
          break;
        }
        case "jump": {
          at = instruction.to;
          break;
        }
        case "save": {
          this.set(instruction.register, position);
          at += 1;
          break;
        }
        case "clear": {
          for (let register = instruction.from; register <= instruction.to; register++) {
            if (this.registers[register] !== -1) this.set(register, -1);
          }
          at += 1;
          break;
        }
        case "progress": {
          ok = this.registers[instruction.register] !== position;
          at += 1;
          break;
        }
        case "assert": {
          ok = assertionHolds(instruction.kind, text, position);
          at += 1;
          break;
        }
        case "look": {
          const undoLength = this.undoRegister.length;
          const found = this.run(instruction.body, position, true);
          ok = found !== instruction.negate;
          if (instruction.negate) this.restore(undoLength); // it never captures
          at = instruction.next;
          break;
        }
        case "backreference": {
          const next = this.afterBackreference(instruction, position);
          ok = next >= 0;
          position = next;
          at += 1;
          break;
        }
        case "match": {
          if (tried) for (const state of marked) tried.remove(state);
          waiting.length = waitingAtStart; // the alternatives of a lookaround end with it
          return true;
        }
      }
      if (ok) continue;
      if (waiting.length === waitingAtStart) {
        this.restore(undoAtStart);
        return false;
      }
      this.restore(waiting.pop()!);
      position = waiting.pop()!;
      at = waiting.pop()!;
    }
  }
}

/**
 * Compile a pattern. Throws a `SyntaxError` for one that `RegExp` refuses, an
 * {@link UnsupportedPatternError} or a {@link PatternLimitError}.
 */
export function compileLinearRegex({ pattern }: { pattern: string }): LinearRegex {
  new RegExp(pattern); // the syntax check: from here on the pattern is well formed
  const groupCount = (new RegExp(`${pattern}|`).exec("")?.length ?? 1) - 1;
  const parser = new PatternParser(pattern, groupCount);
  const root = parser.parse();
  const program = compileProgram({ root, groupCount });
  const { hasBackreference } = parser;
  const prefix = literalPrefix(root);

  const find = ({
    text,
    budget = { steps: DEFAULT_PATTERN_STEPS },
  }: {
    text: string;
    budget?: PatternBudget;
  }): Matcher | undefined => {
    if (prefix !== "" && !text.includes(prefix)) return undefined;
    const matcher = new Matcher(program, text, budget, !hasBackreference);
    for (let start = 0; start <= text.length; start++) {
      if (prefix !== "") {
        // Jump to where a match can start; most texts have no such place.
        const next = text.indexOf(prefix, start);
        budget.steps -= Math.ceil(((next === -1 ? text.length : next) - start) / 16);
        if (next === -1) return undefined;
        start = next;
      }
      if (matcher.run(0, start, false)) return matcher;
    }
    return undefined;
  };

  return {
    groupCount,
    hasBackreference,
    test: (args) => find(args) !== undefined,
    exec: (args) => {
      const matcher = find(args);
      if (!matcher) return;
      const { registers } = matcher;
      return Array.from({ length: groupCount + 1 }, (_, group) => {
        const from = registers[group * 2]!;
        const to = registers[group * 2 + 1]!;
        return from < 0 || to < 0 ? undefined : args.text.slice(from, to);
      });
    },
  };
}
