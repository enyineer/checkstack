import { describe, it, expect } from "bun:test";
import { createProposeRoleTool } from "./propose-role-tool";
import { buildAuthGuidance } from "./guidance";

type Preview = {
  valid: boolean;
  issues: { code: string; path: string; message: string; fix: string }[];
  summary: string;
  diff: { gainedCapabilities: string[]; lostCapabilities: string[] };
  warnings: string[];
};

const fakeClient = ({ preview, calls }: { preview: Preview; calls: unknown[] }) => ({
  forPlugin: () => ({
    getCapabilities: async () => ({
      groups: [
        { title: "Incidents", capabilities: [{ id: "incident.respond", title: "Respond" }] },
      ],
    }),
    previewRoleChange: async (input: unknown) => {
      calls.push({ preview: input });
      return preview;
    },
    createCustomRole: async (input: unknown) => {
      calls.push({ create: input });
      return { id: "new-id" };
    },
    updateCustomRole: async (input: unknown) => {
      calls.push({ update: input });
    },
  }),
});

const tool = createProposeRoleTool();
const principal = { type: "user" } as never;

describe("auth.proposeRole", () => {
  it("is a mutate tool gated on role management", () => {
    expect(tool.effect).toBe("mutate");
    expect(tool.requiredAccessRules).toEqual(["auth.roles.manage"]);
  });

  it("rejects a new role without a name", async () => {
    await expect(
      tool.dryRun?.({ input: {}, principal, rpcClient: fakeClient({ preview: {} as Preview, calls: [] }) as never }),
    ).rejects.toThrow("needs a name");
  });

  it("rejects an invalid draft with every issue listed", async () => {
    const preview: Preview = {
      valid: false,
      issues: [
        { code: "unknown-capability", path: "addedCapabilities.0", message: "No such capability.", fix: "Pick one." },
        { code: "unknown-rule", path: "extraRules.0", message: "No such rule.", fix: "Pick another." },
      ],
      summary: "",
      diff: { gainedCapabilities: [], lostCapabilities: [] },
      warnings: [],
    };
    await expect(
      tool.dryRun?.({ input: { name: "X" }, principal, rpcClient: fakeClient({ preview, calls: [] }) as never }),
    ).rejects.toThrow(/addedCapabilities\.0[\s\S]*extraRules\.0/);
  });

  it("returns a readable summary and a diff for a valid change", async () => {
    const calls: unknown[] = [];
    const preview: Preview = {
      valid: true,
      issues: [],
      summary: 'Change "Ops": gains 1 capability (Respond).',
      diff: { gainedCapabilities: ["incident.respond"], lostCapabilities: [] },
      warnings: ["Careful."],
    };
    const result = await tool.dryRun?.({
      input: { roleId: "ops", addedCapabilities: ["incident.respond"] },
      principal,
      rpcClient: fakeClient({ preview, calls }) as never,
    });
    expect(result?.summary).toContain("gains 1 capability");
    expect(result?.summary).toContain("Careful.");
    expect(result?.diff).toEqual([
      {
        path: "capabilities.incident.respond",
        label: "Incidents > Respond",
        before: "Not allowed",
        after: "Allowed",
      },
    ]);
  });

  it("applies a create and an update through the contract", async () => {
    const calls: unknown[] = [];
    const rpcClient = fakeClient({ preview: {} as Preview, calls }) as never;
    const created = await tool.execute({ input: { name: "Ops", basePreset: "viewer" }, principal, rpcClient });
    expect(created).toEqual({ id: "new-id" });
    await tool.execute({ input: { roleId: "ops", name: "Ops2" }, principal, rpcClient });
    expect(calls).toEqual([
      { create: { name: "Ops", description: undefined, basePreset: "viewer", addedCapabilities: [], removedCapabilities: [], extraRules: [] } },
      { update: { id: "ops", name: "Ops2" } },
    ]);
  });
});

describe("auth guidance", () => {
  it("contributes the Designing roles section", () => {
    const [section] = buildAuthGuidance();
    expect(section.label).toBe("Designing roles");
    expect(section.body).toContain("{{tool:auth.proposeRole}}");
  });
});
