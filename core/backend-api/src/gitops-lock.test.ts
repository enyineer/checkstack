import { describe, expect, it, mock } from "bun:test";
import { assertNotGitOpsLocked, lockedObjectOf } from "./gitops-lock";

const gitops = { kind: "System", idParam: "id" };

describe("lockedObjectOf", () => {
  it("reads the object from the declared input path", () => {
    expect(lockedObjectOf({ gitops, input: { id: "sys-1" } })).toEqual({
      kind: "System",
      entityId: "sys-1",
    });
  });

  it("follows a dotted path", () => {
    expect(
      lockedObjectOf({
        gitops: { kind: "Group", idParam: "target.id" },
        input: { target: { id: "grp-1" } },
      }),
    ).toEqual({ kind: "Group", entityId: "grp-1" });
  });

  it("is undefined when the input carries no id there", () => {
    expect(lockedObjectOf({ gitops, input: {} })).toBeUndefined();
    expect(lockedObjectOf({ gitops, input: { id: "" } })).toBeUndefined();
    expect(lockedObjectOf({ gitops, input: { id: 7 } })).toBeUndefined();
    expect(lockedObjectOf({ gitops, input: undefined })).toBeUndefined();
  });
});

describe("assertNotGitOpsLocked", () => {
  it("throws FORBIDDEN naming the kind when the object is locked", async () => {
    const isLocked = mock(async () => true);
    const error = await assertNotGitOpsLocked({
      gitops,
      input: { id: "sys-1" },
      lock: { isLocked },
    }).catch((caught: unknown) => caught);
    expect(error).toMatchObject({
      code: "FORBIDDEN",
      message: "System is managed by GitOps and cannot be modified manually.",
    });
    expect(isLocked).toHaveBeenCalledWith({ kind: "System", entityId: "sys-1" });
  });

  it("resolves when the object is not locked", async () => {
    await expect(
      assertNotGitOpsLocked({
        gitops,
        input: { id: "sys-1" },
        lock: { isLocked: async () => false },
      }),
    ).resolves.toBeUndefined();
  });

  it("resolves without a lock service (GitOps not loaded)", async () => {
    await expect(
      assertNotGitOpsLocked({ gitops, input: { id: "sys-1" }, lock: undefined }),
    ).resolves.toBeUndefined();
  });

  it("does not ask the lock when the input has no id", async () => {
    const isLocked = mock(async () => true);
    await assertNotGitOpsLocked({ gitops, input: {}, lock: { isLocked } });
    expect(isLocked).not.toHaveBeenCalled();
  });
});
