import { describe, expect, test } from "bun:test";
import { BlobIntegrityError, BlobUnavailableError } from "./blob-hash";
import { convergeOnStartup, reconcileWithSelfHeal } from "./reconcile-self-heal";

const mismatch = () =>
  new BlobIntegrityError({
    entry: { name: "a", version: "1.0.0", integrity: "sha-a" },
    expected: "x",
    actual: "y",
  });

describe("reconcileWithSelfHeal", () => {
  test("no reinstall when reconcile succeeds", async () => {
    let reinstalls = 0;
    await reconcileWithSelfHeal({
      reconcile: async () => {},
      reinstall: async () => {
        reinstalls++;
        return { started: true };
      },
    });
    expect(reinstalls).toBe(0);
  });

  test("on a blob mismatch: warns, reinstalls, retries reconcile once", async () => {
    let calls = 0;
    const warns: string[] = [];
    await reconcileWithSelfHeal({
      reconcile: async () => {
        if (++calls === 1) throw mismatch();
      },
      reinstall: async () => ({ started: true }),
      logger: { warn: (m) => warns.push(m) },
    });
    expect(calls).toBe(2);
    expect(warns).toHaveLength(1);
  });

  test("an archive missing from storage re-publishes via a reinstall, then reconciles once more", async () => {
    let calls = 0;
    let reinstalls = 0;
    await reconcileWithSelfHeal({
      reconcile: async () => {
        if (++calls === 1) throw new BlobUnavailableError({ integrity: "sha-a" });
      },
      reinstall: async () => {
        reinstalls++;
        return { started: true };
      },
      logger: { warn: () => {} },
    });
    expect(calls).toBe(2);
    expect(reinstalls).toBe(1);
  });

  test("a second mismatch propagates (never accepted, no loop)", async () => {
    let calls = 0;
    await expect(
      reconcileWithSelfHeal({
        reconcile: async () => {
          calls++;
          throw mismatch();
        },
        reinstall: async () => ({ started: true }),
      }),
    ).rejects.toBeInstanceOf(BlobIntegrityError);
    expect(calls).toBe(2);
  });

  test("other errors propagate without reinstall", async () => {
    let reinstalls = 0;
    await expect(
      reconcileWithSelfHeal({
        reconcile: async () => {
          throw new Error("boom");
        },
        reinstall: async () => {
          reinstalls++;
          return { started: true };
        },
      }),
    ).rejects.toThrow("boom");
    expect(reinstalls).toBe(0);
  });

  test("does not wait when the reinstall itself failed", async () => {
    let calls = 0;
    await expect(
      reconcileWithSelfHeal({
        reconcile: async () => {
          calls++;
          throw mismatch();
        },
        reinstall: async () => ({ started: false, reason: "registry down" }),
        waitMs: 60_000,
        pollMs: 1,
      }),
    ).rejects.toThrow("registry down");
    expect(calls).toBe(1);
  });

  test("reports when the reinstall could not run", async () => {
    await expect(
      reconcileWithSelfHeal({
        reconcile: async () => {
          throw mismatch();
        },
        reinstall: async () => ({ started: false, busy: true, reason: "locked" }),
        waitMs: 5,
        pollMs: 1,
      }),
    ).rejects.toThrow("locked");
  });

  test("waits for the pod that is already repairing the archives", async () => {
    let calls = 0;
    await reconcileWithSelfHeal({
      reconcile: async () => {
        if (++calls < 4) throw new BlobUnavailableError({ integrity: "sha-a" });
      },
      reinstall: async () => ({ started: false, busy: true, reason: "locked" }),
      logger: { warn: () => {} },
      pollMs: 1,
    });
    expect(calls).toBe(4);
  });
});

describe("convergeOnStartup", () => {
  const mk = (status: string, loads: string[] = []) => {
    const calls: string[] = [];
    let current = status;
    return {
      calls,
      args: {
        loadStatus: async () => {
          loads.push(current);
          return { status: current, hasLockfile: true };
        },
        reconcile: async () => {
          calls.push("reconcile");
        },
        repair: async () => {
          calls.push("repair");
          return { started: true };
        },
        retryInstall: async () => {
          calls.push("retryInstall");
          current = "ready";
          return { started: true };
        },
      },
    };
  };

  test("ready: just reconciles", async () => {
    const t = mk("ready");
    await convergeOnStartup(t.args);
    expect(t.calls).toEqual(["reconcile"]);
  });

  test("error: uses what is installed, retries the install once, then reconciles the fresh state", async () => {
    const t = mk("error");
    await convergeOnStartup(t.args);
    expect(t.calls).toEqual(["reconcile", "retryInstall", "reconcile"]);
  });

  test("installing (crashed installer): retried; the install lock guards stampedes", async () => {
    const t = mk("installing");
    await convergeOnStartup(t.args);
    expect(t.calls).toEqual(["reconcile", "retryInstall", "reconcile"]);
  });

  test("error + install not started (lock held elsewhere): keeps the installed packages", async () => {
    const t = mk("error");
    t.args.retryInstall = async () => ({ started: false, reason: "locked" });
    await convergeOnStartup(t.args);
    expect(t.calls).toEqual(["reconcile"]);
  });

  test("a failed reconcile is still reported when no new install starts", async () => {
    const t = mk("error");
    await expect(
      convergeOnStartup({
        ...t.args,
        reconcile: async () => {
          throw new Error("disk full");
        },
        retryInstall: async () => ({ started: false, reason: "registry down" }),
      }),
    ).rejects.toThrow("disk full");
  });

  test("an incomplete lockfile is resolved again from what is installed", async () => {
    const t = mk("ready");
    await convergeOnStartup({
      ...t.args,
      loadStatus: async () => ({
        status: "ready",
        hasLockfile: true,
        incompleteLockfile: true,
      }),
    });
    expect(t.calls).toEqual(["reconcile", "repair", "reconcile"]);
  });

  test("idle: nothing to do", async () => {
    const t = mk("idle");
    await convergeOnStartup({
      ...t.args,
      loadStatus: async () => ({ status: "idle", hasLockfile: false }),
    });
    expect(t.calls).toEqual([]);
  });
});
