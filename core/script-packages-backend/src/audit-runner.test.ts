import { describe, expect, it } from "bun:test";
import { createInMemoryProblems } from "@checkstack/problems-backend/testing";
import { canReadProblemOfKind, staticGateFacts } from "@checkstack/problems-common";
import {
  scriptPackagesAccess,
  scriptPackageVulnerabilityAlertType,
  scriptPackageVulnerabilityProblem,
  type AuditAdvisory,
  type AuditState,
} from "@checkstack/script-packages-common";
import { createAuditRunner, type AuditRunnerDeps } from "./audit-runner";
import {
  advisoryKey,
  buildVulnerabilityProblemDispatch,
  reportVulnerabilityProblems,
} from "./problems";

function adv(
  packageName: string,
  advisoryId: string,
  severity: AuditAdvisory["severity"],
): AuditAdvisory {
  return {
    packageName,
    advisoryId,
    severity,
    title: `${packageName} ${advisoryId}`,
    vulnerableVersions: "<1",
    url: `https://github.com/advisories/${advisoryId}`,
    cvssScore: null,
  };
}

/** In-memory audit store (rows per lockfile hash) + the real problem lifecycle. */
function makeHarness(opts: { lockfileHash: string | null; scanResult: AuditAdvisory[] }) {
  const rows = new Map<string, Map<string, AuditAdvisory>>(); // hash -> key -> advisory
  let lastState: AuditState | null = null;
  let locked = false;
  let failReports = false;
  let lockfileHash = opts.lockfileHash;
  let scanResult = opts.scanResult;
  const completed: { lockfileHash: string | null; total: number }[] = [];
  const pruneCalls: string[][] = [];
  const sent: Array<ReturnType<typeof buildVulnerabilityProblemDispatch>> = [];

  const sim = createInMemoryProblems({ kind: scriptPackageVulnerabilityProblem, notify: async (context) => void sent.push(buildVulnerabilityProblemDispatch({ context })), defaultFollowerUserIds: ["manager-1"] });

  const deps: AuditRunnerDeps = {
    installerLock: {
      async tryInstallerLock() {
        if (locked) return null;
        locked = true;
        return { release: async () => { locked = false; } };
      },
    },
    auditStore: {
      async allAdvisories() {
        return [...rows.values()].flatMap((m) => [...m.values()]);
      },
      async replaceForHash({ lockfileHash: hash, advisories }) {
        rows.set(hash, new Map(advisories.map((a) => [advisoryKey(a), a])));
      },
      async pruneHashesNotIn(keepHashes: string[]) {
        pruneCalls.push(keepHashes);
        for (const hash of [...rows.keys()]) if (!keepHashes.includes(hash)) rows.delete(hash);
      },
      async recordRun({ lockfileHash: hash, total, counts }) {
        lastState = { lastRunAt: new Date(), lockfileHash: hash, total, counts, errorMessage: null };
      },
      async recordError(message) {
        lastState = {
          lastRunAt: new Date(),
          lockfileHash: null,
          total: 0,
          counts: { low: 0, moderate: 0, high: 0, critical: 0 },
          errorMessage: message,
        };
      },
    },
    async loadCurrent() {
      return {
        lockfileHash,
        manifest: [
          { name: "lodash", version: "4.0.0", integrity: "sha512-lodash" },
        ],
        bunLock: null,
      };
    },
    async scan() {
      return { advisories: scanResult };
    },
    reportFindings: (input) =>
      reportVulnerabilityProblems({
        handle: {
          report: async (report) => {
            if (failReports) throw new Error("problems down");
            return sim.handle.report(report);
          },
        },
        ...input,
        now: () => sim.date(),
      }),
    async emitCompleted(input) {
      completed.push(input);
    },
  };

  return {
    deps,
    sim,
    sent,
    completed,
    rows,
    pruneCalls,
    run: createAuditRunner(deps),
    getState: () => lastState,
    setScan: (next: { lockfileHash?: string | null; advisories: AuditAdvisory[] }) => {
      if (next.lockfileHash !== undefined) lockfileHash = next.lockfileHash;
      scanResult = next.advisories;
    },
    failReports: (value: boolean) => {
      failReports = value;
    },
    titles: () => sent.map((s) => s.title),
  };
}

describe("createAuditRunner", () => {
  it("records every severity and opens a problem per advisory at or above moderate", async () => {
    const h = makeHarness({
      lockfileHash: "hash-1",
      scanResult: [adv("lodash", "1", "high"), adv("a", "2", "low")],
    });
    const summary = await h.run();

    expect(summary).toMatchObject({ ran: true, lockfileHash: "hash-1", total: 2, notified: 1 });
    expect(h.pruneCalls).toEqual([["hash-1"]]);
    expect(h.getState()?.counts).toEqual({ low: 1, moderate: 0, high: 1, critical: 0 });
    expect(h.completed).toEqual([{ lockfileHash: "hash-1", total: 2 }]);

    const [problem] = h.sim.problems();
    expect(h.sim.problems()).toHaveLength(1);
    expect(problem!.state).toBe("open");
    expect(problem!.severity).toBe("error");
    expect(problem!.title).toBe("Vulnerable script package: lodash");
    // Managers hear about it without a follow, once, idempotently.
    expect(h.sent).toHaveLength(1);
    expect(h.sent[0]!.alertTypeId).toBe(scriptPackageVulnerabilityAlertType.id);
    expect(h.sent[0]!.defaultFollowerUserIds).toEqual(["manager-1"]);
    expect(h.sent[0]!.idempotencyKey).toMatch(/^problem:/);
    expect(h.sent[0]!.subjects).toEqual([
      expect.objectContaining({ name: "lodash@4.0.0", url: "https://github.com/advisories/1" }),
    ]);
    expect(h.sent[0]!.collapseKey).toContain("lodash 1");
  });

  it("audits what is installed and keeps the findings when the check fails", async () => {
    const h = makeHarness({ lockfileHash: "hash-1", scanResult: [adv("lodash", "1", "high")] });
    await h.run();
    const scanned: unknown[] = [];
    const manifest = [
      { name: "lodash", version: "4.17.21", integrity: "sha512-new" },
      { name: "lodash", version: "3.0.0", integrity: "sha512-old" },
    ];
    const summary = await createAuditRunner({
      ...h.deps,
      loadCurrent: async () => ({ lockfileHash: "hash-1", manifest, bunLock: "the lockfile" }),
      scan: async (input) => {
        scanned.push(input);
        throw new Error("bun audit printed no result.");
      },
    })();
    expect(scanned).toEqual([{ manifest, bunLock: "the lockfile" }]);
    expect(summary).toMatchObject({ ran: false, reason: "bun audit printed no result." });
    expect(h.getState()?.errorMessage).toBe("bun audit printed no result.");
    expect(h.rows.get("hash-1")?.size).toBe(1);
    expect(h.sim.problems()[0]!.state).toBe("open");
  });

  it("does not notify an unchanged set again (spam guard)", async () => {
    const h = makeHarness({ lockfileHash: "hash-1", scanResult: [adv("lodash", "1", "high")] });
    await h.run();
    await h.run();
    expect(h.sim.problems()).toHaveLength(1);
    expect(h.sent).toHaveLength(1);
  });

  it("escalates the open problem when the advisory gets more severe", async () => {
    const h = makeHarness({ lockfileHash: "hash-1", scanResult: [adv("lodash", "1", "moderate")] });
    await h.run();
    h.setScan({ advisories: [adv("lodash", "1", "critical")] });
    await h.run();
    expect(h.sim.problems()).toHaveLength(1);
    expect(h.sim.problems()[0]!.severity).toBe("critical");
    expect(h.titles()).toEqual([
      "Vulnerable script package: lodash",
      "Vulnerability now critical: lodash",
    ]);
  });

  it("clears an advisory the next audit no longer finds, across a lockfile change", async () => {
    const h = makeHarness({
      lockfileHash: "hash-1",
      scanResult: [adv("lodash", "1", "high"), adv("minimist", "9", "moderate")],
    });
    await h.run();
    // The upgrade fixed lodash; minimist dropped below the threshold.
    h.setScan({ lockfileHash: "hash-2", advisories: [adv("minimist", "9", "low")] });
    const summary = await h.run();
    expect(summary.notified).toBe(0);
    await h.sim.advance(0);
    expect(h.sim.problems().map((p) => p.state)).toEqual(["closed", "closed"]);
    expect(h.titles()).toContain("Vulnerability resolved: lodash");
    expect(h.titles()).toContain("Vulnerability resolved: minimist");
    // The superseded hash is pruned once its clears landed.
    expect([...h.rows.keys()]).toEqual(["hash-2"]);
  });

  it("clears every open problem when nothing is installed anymore", async () => {
    const h = makeHarness({ lockfileHash: "hash-1", scanResult: [adv("lodash", "1", "high")] });
    await h.run();
    h.setScan({ lockfileHash: null, advisories: [] });
    const summary = await h.run();
    expect(summary).toMatchObject({ ran: true, lockfileHash: null, total: 0, notified: 0 });
    await h.sim.advance(0);
    expect(h.sim.problems()[0]!.state).toBe("closed");
    expect(h.rows.size).toBe(0);
  });

  it("keeps the superseded findings when a report fails, so the next pass clears them", async () => {
    const h = makeHarness({ lockfileHash: "hash-1", scanResult: [adv("lodash", "1", "high")] });
    await h.run();
    h.setScan({ lockfileHash: "hash-2", advisories: [] });
    h.failReports(true);
    const failed = await h.run();
    expect(failed.ran).toBe(true);
    expect([...h.rows.keys()].toSorted()).toEqual(["hash-1", "hash-2"]);
    expect(h.sim.problems()[0]!.state).toBe("open");

    h.failReports(false);
    await h.run();
    await h.sim.advance(0);
    expect(h.sim.problems()[0]!.state).toBe("closed");
    expect([...h.rows.keys()]).toEqual(["hash-2"]);
  });

  it("refuses cleanly when the installer lock is held", async () => {
    const h = makeHarness({ lockfileHash: "hash-1", scanResult: [adv("lodash", "1", "high")] });
    await h.deps.installerLock.tryInstallerLock();
    const summary = await h.run();
    expect(summary.ran).toBe(false);
    expect(summary.reason).toContain("right now");
    expect(h.sim.problems()).toHaveLength(0);
  });

  it("records an error and does not throw when the scan fails", async () => {
    const h = makeHarness({ lockfileHash: "hash-1", scanResult: [] });
    h.deps.scan = async () => {
      throw new Error("bun audit boom");
    };
    const summary = await h.run();
    expect(summary.ran).toBe(false);
    expect(summary.reason).toContain("boom");
    expect(h.getState()?.errorMessage).toContain("boom");
  });
});

describe("Script package vulnerability problem", () => {
  it("is readable only with the global script-packages manage rule", () => {
    const key = { packageName: "lodash", advisoryId: "1" };
    const kind = scriptPackageVulnerabilityProblem;
    expect(
      canReadProblemOfKind({ kind, key, facts: staticGateFacts({ rules: [scriptPackagesAccess.manage] }) }),
    ).toBe(true);
    expect(
      canReadProblemOfKind({ kind, key, facts: staticGateFacts({ rules: [scriptPackagesAccess.read] }) }),
    ).toBe(false);
    expect(canReadProblemOfKind({ kind, key, facts: staticGateFacts({}) })).toBe(false);
    expect(canReadProblemOfKind({ kind, key, facts: staticGateFacts({ isService: true }) })).toBe(true);
    expect(kind.defaultFollowers).toBe("gate-rule-holders");
    expect(kind.recovery).toEqual({ defaultMs: 0, clear: "edge" });
  });
});
