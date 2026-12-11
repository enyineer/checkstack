import { describe, expect, it } from "bun:test";
import type { AuthUser, RpcClient } from "@checkstack/backend-api";
import { ToolValidationError } from "@checkstack/ai-backend";
import type { TeamChannel } from "@checkstack/notification-common";
import { createProposeTeamChannelTool } from "./team-channel-propose-tool";
import type { TeamChannelService } from "./team-channels";

const validateDraft: TeamChannelService["validateDraft"] = async ({ address, name }) => {
  const url = (address as { url?: string }).url;
  const issues = [
    ...(name.trim() ? [] : [{ path: "name", message: "Give the channel a name." }]),
    ...(url?.startsWith("https://") ? [] : [{ path: "address.url", message: "Invalid URL" }]),
  ];
  return issues.length > 0
    ? { ok: false, issues }
    : {
        ok: true,
        draft: {
          strategy: {} as never,
          address: { version: 1, data: address },
          destination: new URL(url ?? "https://x").host,
        },
      };
};

const existing: TeamChannel = {
  id: "c1",
  teamId: "t1",
  strategyQualifiedId: "test.hook",
  strategyDisplayName: "Hook",
  name: "#old",
  destination: "old.example",
  enabled: true,
  verified: true,
  createdAt: new Date(0),
  strategyAvailable: true,
};

function rpcClient({ canManage }: { canManage: boolean }): RpcClient {
  return {
    forPlugin: () => ({
      getTeamChannelAccess: async () => ({ canManage }),
      listTeamChannels: async () => [existing],
    }),
  } as unknown as RpcClient;
}

const user = { type: "user", id: "u" } as unknown as AuthUser;
const tool = createProposeTeamChannelTool({ teamChannels: { validateDraft } });
const draft = {
  teamId: "t1",
  strategyQualifiedId: "test.hook",
  name: "#payments",
  address: { url: "https://hooks.example/abc" },
};

describe("notification.proposeTeamChannel dry run", () => {
  it("summarizes a valid new channel", async () => {
    const preview = await tool.dryRun?.({
      input: draft,
      principal: user,
      rpcClient: rpcClient({ canManage: true }),
    } as never);
    expect(preview?.summary).toContain("hooks.example");
    expect(preview?.summary).toContain("verification code");
  });

  it("rejects a caller who does not manage the team", async () => {
    await expect(
      tool.dryRun?.({ input: draft, principal: user, rpcClient: rpcClient({ canManage: false }) } as never),
    ).rejects.toBeInstanceOf(ToolValidationError);
  });

  it("rejects an invalid draft with every issue", async () => {
    try {
      await tool.dryRun?.({
        input: { ...draft, name: " ", address: { url: "ftp://x" } },
        principal: user,
        rpcClient: rpcClient({ canManage: true }),
      } as never);
      throw new Error("expected a validation error");
    } catch (error) {
      expect(error).toBeInstanceOf(ToolValidationError);
      expect((error as Error).message).toContain("name");
      expect((error as Error).message).toContain("address.url");
    }
  });

  it("diffs an edit and notes the new code", async () => {
    const preview = await tool.dryRun?.({
      input: { ...draft, channelId: "c1" },
      principal: user,
      rpcClient: rpcClient({ canManage: true }),
    } as never);
    expect(preview?.diff?.map((d) => d.path)).toEqual(["name", "destination"]);
    expect(preview?.summary).toContain("new code");
  });

  it("rejects an edit of an unknown channel or a changed channel type", async () => {
    await expect(
      tool.dryRun?.({
        input: { ...draft, channelId: "nope" },
        principal: user,
        rpcClient: rpcClient({ canManage: true }),
      } as never),
    ).rejects.toBeInstanceOf(ToolValidationError);
    await expect(
      tool.dryRun?.({
        input: { ...draft, channelId: "c1", strategyQualifiedId: "other.x" },
        principal: user,
        rpcClient: rpcClient({ canManage: true }),
      } as never),
    ).rejects.toBeInstanceOf(ToolValidationError);
  });
});
