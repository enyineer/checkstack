import { describe, expect, it } from "bun:test";
import { readFileSync } from "node:fs";
import path from "node:path";
import { Glob } from "bun";

const SRC = import.meta.dir;
const read = (file: string) => readFileSync(path.join(SRC, file), "utf8");

/**
 * Guard: EVERY path in ai-backend that calls a model is metered. A model call
 * spends the connection's tokens for a person (or a service account) who may
 * not be at the keyboard, so it must go through the platform's limits: the
 * connection's per-principal spend cap before the request, the shared
 * `ai_spend` ledger after it, and the per-principal tool budget for tool calls.
 *
 * Files are found by scanning the source, not from a list, so a NEW file that
 * calls `generateText` and is not classified below fails this test.
 */

/** A path that starts a model run itself: it owns all three limits. */
const ENTRY_POINTS: Record<
  string,
  { spendCap: RegExp; ledger: RegExp; toolBudget: RegExp }
> = {
  "chat/chat-service.ts": {
    spendCap: /enforceSpendCap\(/,
    ledger: /recordSpend\(/,
    toolBudget: /enforceToolBudget\(/,
  },
  "call-assistant/call-assistant.ts": {
    spendCap: /deps\.enforceSpendCap\(/,
    ledger: /deps\s*\.recordSpend\(/,
    toolBudget: /deps\.enforceToolBudget\(/,
  },
  "agent-runner.ts": {
    spendCap: /meter\.enforceSpendCap\(/,
    ledger: /meter\s*\.recordSpend\(/,
    toolBudget: /meter\.enforceToolBudget\(/,
  },
};

/**
 * A small model call made INSIDE a chat turn. It runs on the turn's already
 * checked connection and must hand its usage back so `chat-service.ts` writes it
 * to the ledger: `calledFrom` must pass the usage to `recordUsage`.
 */
const TURN_HELPERS: Record<string, { calledFrom: RegExp }> = {
  "chat/title-service.ts": {
    calledFrom: /applyAutoTitle\(\{[^}]*recordUsage/s,
  },
  "chat/classifier-service.ts": {
    calledFrom: /classifyTopic\([\s\S]{0,400}?await recordUsage\(usage\)/,
  },
  "chat/summarize-turns.ts": {
    calledFrom: /summarizeTurns\([\s\S]{0,400}?await recordUsage\(result\.usage\)/,
  },
};

/**
 * A file that imports a model function from the AI SDK can make a request (also
 * through an injectable alias such as `const gen = deps.generateText ?? generateText`),
 * so the import, not the call syntax, is what is scanned for.
 */
const MODEL_CALL =
  /import\s*\{[^}]*(?<![\w])(?:generateText|streamText|generateObject|streamObject|ToolLoopAgent|Agent)\b[^}]*\}\s*from\s*"ai"/;

function sourceFiles(): string[] {
  return [...new Glob("**/*.ts").scanSync({ cwd: SRC })].filter(
    (file) =>
      !/\.(test|it\.test)\.ts$/.test(file) &&
      !file.startsWith("generated/") &&
      !file.startsWith("builtin-skills/"),
  );
}

/** Drop comments so prose that mentions a model function is not an import. */
function code(file: string): string {
  return read(file)
    .replaceAll(/\/\*[\s\S]*?\*\//g, "")
    .replaceAll(/^\s*\/\/.*$/gm, "");
}

describe("guard: every model-calling path in ai-backend is metered", () => {
  const callers = sourceFiles().filter((file) => MODEL_CALL.test(code(file)));

  it("finds the known model callers (the scan itself works)", () => {
    expect(callers).toEqual(
      expect.arrayContaining([
        ...Object.keys(ENTRY_POINTS),
        ...Object.keys(TURN_HELPERS),
      ]),
    );
  });

  it("classifies every file that calls a model (a new caller must be metered)", () => {
    const unclassified = callers.filter(
      (file) => !(file in ENTRY_POINTS) && !(file in TURN_HELPERS),
    );
    expect(
      unclassified,
      `${unclassified.join(", ")} call a model but are not metered. Route the call through an entry ` +
        "point's spend cap, ledger and tool budget, or return its usage to chat-service, then " +
        "register the file in ENTRY_POINTS / TURN_HELPERS.",
    ).toEqual([]);
  });

  for (const [file, patterns] of Object.entries(ENTRY_POINTS)) {
    it(`${file} enforces the spend cap, writes the ledger and enforces the tool budget`, () => {
      const text = code(file);
      expect(text, "spend cap").toMatch(patterns.spendCap);
      expect(text, "spend ledger").toMatch(patterns.ledger);
      expect(text, "tool budget").toMatch(patterns.toolBudget);
    });
  }

  for (const [file, { calledFrom }] of Object.entries(TURN_HELPERS)) {
    it(`${file} returns its usage and chat-service records it`, () => {
      expect(code(file), "the helper exposes the call's usage").toMatch(
        /\busage\b/,
      );
      expect(
        code("chat/chat-service.ts"),
        "chat-service records the usage",
      ).toMatch(calledFrom);
    });
  }

  it("the AI action runner's registration wires all three limits", () => {
    const index = read("index.ts");
    const registration = index.slice(index.indexOf("createAgentRunner({"));
    const wired = registration.slice(
      0,
      registration.indexOf("recordToolCall:"),
    );
    expect(wired).toMatch(/meter:/);
    expect(wired).toMatch(/enforceSpendCap:/);
    expect(wired).toMatch(/recordSpend:/);
    expect(wired).toMatch(/enforceToolBudget:/);
  });

  it("the runner's limits are REQUIRED dependencies, so leaving one out does not compile", () => {
    const runner = read("agent-runner.ts");
    expect(runner).toMatch(/^ {2}meter: AgentRunnerMeter;/m);
    expect(runner).toMatch(/^ {2}enforceSpendCap: \(/m);
    expect(runner).toMatch(/^ {2}recordSpend: \(/m);
    expect(runner).toMatch(/^ {2}enforceToolBudget: \(/m);
  });
});
