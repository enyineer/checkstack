import { describe, expect, it, mock } from "bun:test";
import { sandboxPolicySchema } from "@checkstack/common";
import type { EffectiveSandbox } from "@checkstack/backend-api/sandbox";
import { ExecuteCollector } from "./execute-collector";
import { InlineScriptCollector } from "./inline-script-collector";
import { createSandboxReportLogger } from "./sandbox-report";
import { ScriptHealthCheckStrategy } from "./strategy";

const REFUSED = "sandbox unavailable: network: no namespace support";

function report(reason?: string): EffectiveSandbox {
  return {
    requested: sandboxPolicySchema.parse({}),
    enforced: { resources: false, filesystem: false, network: false, privilege: false },
    downgrades: reason === undefined ? [] : [{ layer: "network", reason }],
    notes: [],
    platform: "linux",
  };
}

const makeLogger = () => ({
  debug: mock(() => {}),
  info: mock(() => {}),
  warn: mock(() => {}),
  error: mock(() => {}),
});

describe("a script the sandbox refused", () => {
  it("fails the shell item as a run that did not happen, and logs why", async () => {
    const logger = makeLogger();
    const strategy = new ScriptHealthCheckStrategy(
      {
        execute: async () => ({
          exitCode: -1,
          stdout: "",
          stderr: REFUSED,
          timedOut: false,
          error: REFUSED,
          sandbox: report("no namespace support"),
        }),
      },
      createSandboxReportLogger({ logger }),
    );
    const { client } = await strategy.createClient({ config: {} });
    const out = await new ExecuteCollector().execute({
      config: { script: "exit 0", timeout: 1000 },
      client,
      pluginId: "healthcheck-script",
    });
    expect(out.error).toBe(REFUSED);
    expect(logger.warn).toHaveBeenCalledTimes(1);
  });

  it("logs the report of the TypeScript item too", async () => {
    const logger = makeLogger();
    const collector = new InlineScriptCollector(
      {
        execute: async () => ({
          stdout: "",
          stderr: "",
          timedOut: false,
          error: REFUSED,
          sandbox: report("no namespace support"),
        }),
      },
      undefined,
      createSandboxReportLogger({ logger }),
    );
    const out = await collector.execute({
      config: { script: "export default true", timeout: 1000 },
      client: { exec: async () => ({ exitCode: 0, stdout: "", stderr: "", timedOut: false }) },
      pluginId: "healthcheck-script",
    });
    expect(out.error).toBe(REFUSED);
    expect(logger.warn).toHaveBeenCalledTimes(1);
  });
});

describe("createSandboxReportLogger", () => {
  it("logs a report once, and again when it changes", () => {
    const logger = makeLogger();
    const sink = createSandboxReportLogger({ logger });
    sink(undefined);
    sink(report());
    expect(logger.warn).not.toHaveBeenCalled();
    sink(report("a"));
    sink(report("a"));
    expect(logger.warn).toHaveBeenCalledTimes(1);
    sink(report("b"));
    sink(report());
    sink(report("b"));
    expect(logger.warn).toHaveBeenCalledTimes(3);
  });
});
