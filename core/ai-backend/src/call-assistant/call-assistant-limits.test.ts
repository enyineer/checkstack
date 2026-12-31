import { describe, expect, it } from "bun:test";
import { readFileSync } from "node:fs";
import path from "node:path";

const read = (file: string) =>
  readFileSync(path.resolve(import.meta.dir, file), "utf8");

/**
 * Guards for the cost controls of phone calls. A call that composes or
 * responds spends the same tokens as a chat turn, for a person who never sat at
 * the keyboard: it must go through the platform's limits, and it must never
 * choose an AI connection by itself.
 */
describe("guard: calls are metered like chat", () => {
  const registration = read("../index.ts").slice(
    read("../index.ts").indexOf("createCallAssistant({"),
  );
  const wired = registration.slice(
    0,
    registration.indexOf("}),\n        );") + 20,
  );

  it("the assistant's registration wires the spend cap, the ledger and the tool budget", () => {
    expect(wired).toMatch(/enforceSpendCap:/);
    expect(wired).toMatch(/recordSpend:/);
    expect(wired).toMatch(/enforceToolBudget:/);
  });

  it("the three limits are REQUIRED dependencies, so leaving one out does not compile", () => {
    const deps = read("./call-assistant.ts");
    expect(deps).toMatch(/^ {2}enforceSpendCap: \(/m);
    expect(deps).toMatch(/^ {2}recordSpend: \(/m);
    expect(deps).toMatch(/^ {2}enforceToolBudget: \(/m);
  });

  it("no AI connection is chosen implicitly for calls (no first-connection fallback)", () => {
    expect(wired).not.toMatch(/\[first\]/);
    expect(wired).not.toMatch(/\.list\(\)\s*\)\s*\[0\]/);
    expect(wired).toMatch(/resolveConnection:/);
    expect(read("./call-assistant.ts")).toMatch(
      /No AI connection is chosen for calls/,
    );
  });
});
