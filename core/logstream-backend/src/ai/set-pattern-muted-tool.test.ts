import { describe, expect, test, mock } from "bun:test";
import type { AuthUser, RpcClient } from "@checkstack/backend-api";
import { createSetPatternMutedTool } from "./set-pattern-muted-tool";
import { stubRpcClient } from "@checkstack/test-utils-backend";

const principal: AuthUser = {
  type: "user",
  id: "u1",
  accessRules: ["logstream.stream.operate"],
};
const NOW = new Date("2026-12-05T12:00:00Z");

function fakeRpcClient(setPatternMuted: ReturnType<typeof mock>): RpcClient {
  return stubRpcClient({ forPlugin: () => ({ setPatternMuted }) });
}

const result = { patternId: "p1", mute: null, referencingChecks: [] };

describe("logstream.setPatternMuted tool", () => {
  test("is a mutate tool gated on the stream operate rule", () => {
    const tool = createSetPatternMutedTool();
    expect(tool.name).toBe("logstream.setPatternMuted");
    expect(tool.effect).toBe("mutate");
    expect(tool.requiredAccessRules).toEqual(["logstream.stream.operate"]);
    expect(typeof tool.dryRun).toBe("function");
  });

  test("dryRun describes the change and never calls the API", async () => {
    const setPatternMuted = mock(() => Promise.resolve(result));
    const tool = createSetPatternMutedTool();
    const input = {
      streamId: "s1",
      patternId: "p1",
      muted: true,
      reason: "noisy retry",
      muteForHours: 24,
    };
    const preview = await tool.dryRun!({
      input,
      principal,
      rpcClient: fakeRpcClient(setPatternMuted),
    });
    expect(setPatternMuted).not.toHaveBeenCalled();
    expect(preview.summary).toContain("for 24 hour(s)");
    expect(preview.summary).toContain("noisy retry");
    expect(preview.payload).toEqual(input);
  });

  test("execute converts muteForHours into an absolute expiry", async () => {
    const setPatternMuted = mock(() => Promise.resolve(result));
    const tool = createSetPatternMutedTool({ now: () => NOW });
    await tool.execute({
      input: { streamId: "s1", patternId: "p1", muted: true, muteForHours: 168 },
      principal,
      rpcClient: fakeRpcClient(setPatternMuted),
    });
    expect(setPatternMuted).toHaveBeenCalledWith({
      streamId: "s1",
      patternId: "p1",
      muted: true,
      reason: undefined,
      until: new Date("2026-12-12T12:00:00Z"),
    });
  });

  test("unmute drops reason and expiry", async () => {
    const setPatternMuted = mock(() => Promise.resolve(result));
    const tool = createSetPatternMutedTool({ now: () => NOW });
    await tool.execute({
      input: { streamId: "s1", patternId: "p1", muted: false, reason: "x", muteForHours: 2 },
      principal,
      rpcClient: fakeRpcClient(setPatternMuted),
    });
    expect(setPatternMuted).toHaveBeenCalledWith({
      streamId: "s1",
      patternId: "p1",
      muted: false,
      reason: undefined,
      until: undefined,
    });
  });
});
