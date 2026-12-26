import { describe, expect, it } from "bun:test";
import { Glob } from "bun";
import { readFileSync } from "node:fs";
import path from "node:path";
import {
  isCallAssistantTool,
  selectCallAssistantTools,
} from "./read-only-tools";

type ToolStub = {
  name: string;
  effect: "read" | "mutate" | "destructive";
  callAssistant?: boolean;
};
const stub = (
  name: string,
  effect: ToolStub["effect"] = "read",
  callAssistant?: boolean,
): ToolStub => ({ name, effect, callAssistant });

describe("selectCallAssistantTools", () => {
  it("never passes a mutate or destructive tool, even one that opted in", () => {
    expect(isCallAssistantTool({ tool: stub("x_doIt", "mutate", true) })).toBe(
      false,
    );
    expect(
      isCallAssistantTool({ tool: stub("x_removeIt", "destructive", true) }),
    ).toBe(false);
  });

  it("passes only read tools whose author opted in, whatever the plugin or name", () => {
    const tools = [
      stub("problems_listProblems", "read", true),
      stub("acme_status", "read", true),
      stub("acme_testConnection", "read", true),
      stub("catalog_getSystem"),
      stub("auth_getUsers", "read", false),
      stub("healthcheck_testNow"),
    ];
    expect(selectCallAssistantTools({ tools }).map((t) => t.name)).toEqual([
      "problems_listProblems",
      "acme_status",
      "acme_testConnection",
    ]);
  });
});

/**
 * Guard: the call assistant's source must never reach for writes. These are
 * structural checks over the files of this folder, so a later change that
 * hands the assistant a write path fails here, not in production.
 */
describe("guard: the call assistant is never given write tools", () => {
  const dir = import.meta.dir;
  const sources = [...new Glob("*.ts").scanSync({ cwd: dir })]
    .filter((file) => !file.endsWith(".test.ts"))
    .map((file) => ({
      file,
      text: readFileSync(path.join(dir, file), "utf8"),
    }));

  it("routes every tool through selectCallAssistantTools and never imports propose/apply or the mutating chat path", () => {
    const engine = sources.find((s) => s.file === "call-assistant.ts")!;
    expect(engine.text).toContain(
      "selectCallAssistantTools({ tools: allowed })",
    );
    // The resolved tool list is only ever used through the selector.
    expect(engine.text.match(/resolveToolsAsync/g)).toHaveLength(1);
    for (const { file, text } of sources) {
      expect(text, `${file} imports propose/apply`).not.toMatch(
        /from "\.\.\/propose-apply/,
      );
      expect(text, `${file} imports the chat service`).not.toMatch(
        /from "\.\.\/chat\/chat-service"/,
      );
      expect(
        text,
        `${file} imports the agent runner (it applies writes)`,
      ).not.toMatch(/from "\.\.\/agent-runner"/);
      expect(text, `${file} lets a tool apply a write`).not.toMatch(
        /\.(apply|dryRun)\(/,
      );
    }
  });

  it("re-checks the selector at execution time, so a tool swapped in later still cannot write", () => {
    const engine = sources.find((s) => s.file === "call-assistant.ts")!;
    expect(engine.text).toContain("isCallAssistantTool({ tool: registered })");
  });

  it("keeps no namespace allowlist and no name heuristic in the platform source", () => {
    const tool = sources.find((s) => s.file === "read-only-tools.ts")!;
    expect(tool.text).not.toMatch(/NAMESPACES/);
    expect(tool.text).not.toMatch(/\/\^\(/);
    for (const { file, text } of sources) {
      // No quoted list of domain plugin ids in any call-assistant source.
      const domainIds = [
        "catalog",
        "healthcheck",
        "incident",
        "maintenance",
        "slo",
        "anomaly",
        "dependency",
      ];
      const hits = domainIds.filter((id) => text.includes(`"${id}"`));
      expect(hits.length, `${file} lists domain plugin ids`).toBeLessThan(3);
    }
  });
});
