import { filesystemPolicySchema } from "@checkstack/common";
import { describe, expect, it } from "bun:test";
import type { SandboxCapabilities } from "./capabilities";
import { buildFilesystemLayer } from "./filesystem";

const LINUX_BWRAP: SandboxCapabilities = {
  platform: "linux",
  euidIsRoot: false,
  hasPrlimit: true,
  rlimitNative: true,
  wrapper: "bwrap",
  userNamespaces: true,
  userNsCreatable: true,
  netNamespaces: true,
  netEgressRootless: false,
};

const LINUX_NO_WRAPPER: SandboxCapabilities = {
  ...LINUX_BWRAP,
  wrapper: null,
  netNamespaces: false,
};

const LINUX_FIREJAIL: SandboxCapabilities = {
  ...LINUX_BWRAP,
  wrapper: "firejail",
};

const LINUX_NO_USERNS: SandboxCapabilities = {
  ...LINUX_BWRAP,
  userNamespaces: false,
  userNsCreatable: false,
  netNamespaces: false,
};

const MACOS: SandboxCapabilities = {
  platform: "darwin",
  euidIsRoot: false,
  hasPrlimit: false,
  rlimitNative: false,
  wrapper: null,
  userNamespaces: false,
  userNsCreatable: false,
  netNamespaces: false,
  netEgressRootless: false,
};

// All paths exist by default; tests override per-case.
const allExist = () => true;

function fsPolicy(input: unknown) {
  return filesystemPolicySchema.parse(input);
}

describe("buildFilesystemLayer — off", () => {
  it("returns off (no prelude) for mode=off regardless of host", () => {
    const r = buildFilesystemLayer({
      policy: fsPolicy({ mode: "off" }),
      caps: MACOS,
      inputs: {},
      pathExists: allExist,
    });
    expect(r.kind).toBe("off");
  });
});

describe("buildFilesystemLayer — bwrap scratch-only", () => {
  const r = buildFilesystemLayer({
    policy: fsPolicy({ mode: "scratch-only" }),
    caps: LINUX_BWRAP,
    inputs: { scratchDir: "/tmp/run-1" },
    pathExists: allExist,
  });

  it("builds a bwrap prelude", () => {
    expect(r.kind).toBe("enforced");
    if (r.kind !== "enforced") throw new Error("expected enforced");
    expect(r.prelude[0]).toBe("bwrap");
    expect(r.prelude).toContain("--unshare-all");
    // Network is a SEPARATE layer; FS isolation must keep host net.
    expect(r.prelude).toContain("--share-net");
  });

  it("binds the scratch dir read-write and chdirs into it", () => {
    if (r.kind !== "enforced") throw new Error("expected enforced");
    const joined = r.prelude.join(" ");
    expect(joined).toContain("--bind /tmp/run-1 /tmp/run-1");
    expect(joined).toContain("--chdir /tmp/run-1");
    expect(r.prelude[r.prelude.length - 1]).toBe("--");
  });

  it("ro-binds the base system but NOT node_modules under scratch-only", () => {
    if (r.kind !== "enforced") throw new Error("expected enforced");
    const joined = r.prelude.join(" ");
    expect(joined).toContain("--ro-bind /usr /usr");
    expect(joined).not.toContain("node_modules");
  });
});

describe("buildFilesystemLayer — privilege drop carried by the wrapper", () => {
  it("emits bwrap --uid/--gid when a drop target is supplied", () => {
    const r = buildFilesystemLayer({
      policy: fsPolicy({ mode: "scratch-only" }),
      caps: LINUX_BWRAP,
      inputs: { scratchDir: "/tmp/run-uid", dropUid: 65532, dropGid: 65532 },
      pathExists: allExist,
    });
    if (r.kind !== "enforced") throw new Error("expected enforced");
    const joined = r.prelude.join(" ");
    expect(joined).toContain("--uid 65532");
    expect(joined).toContain("--gid 65532");
  });

  it("omits the uid drop when no target is supplied", () => {
    const r = buildFilesystemLayer({
      policy: fsPolicy({ mode: "scratch-only" }),
      caps: LINUX_BWRAP,
      inputs: { scratchDir: "/tmp/run-nouid" },
      pathExists: allExist,
    });
    if (r.kind !== "enforced") throw new Error("expected enforced");
    expect(r.prelude).not.toContain("--uid");
  });
});

describe("buildFilesystemLayer — bwrap scratch-plus-ro", () => {
  it("ro-binds the reconciled node_modules tree", () => {
    const r = buildFilesystemLayer({
      policy: fsPolicy({ mode: "scratch-plus-ro" }),
      caps: LINUX_BWRAP,
      inputs: {
        scratchDir: "/tmp/run-2",
        nodeModulesDir: "/store/current/node_modules",
      },
      pathExists: allExist,
    });
    expect(r.kind).toBe("enforced");
    if (r.kind !== "enforced") throw new Error("expected enforced");
    expect(r.prelude.join(" ")).toContain(
      "--ro-bind /store/current/node_modules /store/current/node_modules",
    );
  });

  it("skips the node_modules bind when the tree does not exist on disk", () => {
    const r = buildFilesystemLayer({
      policy: fsPolicy({ mode: "scratch-plus-ro" }),
      caps: LINUX_BWRAP,
      inputs: {
        scratchDir: "/tmp/run-3",
        nodeModulesDir: "/store/missing/node_modules",
      },
      pathExists: (p) => p !== "/store/missing/node_modules",
    });
    expect(r.kind).toBe("enforced");
    if (r.kind !== "enforced") throw new Error("expected enforced");
    expect(r.prelude.join(" ")).not.toContain("/store/missing/node_modules");
  });

  it("skips a base path that is absent on this distro (e.g. /lib64)", () => {
    const r = buildFilesystemLayer({
      policy: fsPolicy({ mode: "scratch-only" }),
      caps: LINUX_BWRAP,
      inputs: { scratchDir: "/tmp/run-4" },
      pathExists: (p) => p !== "/lib64",
    });
    if (r.kind !== "enforced") throw new Error("expected enforced");
    expect(r.prelude.join(" ")).not.toContain("--ro-bind /lib64");
  });
});

describe("buildFilesystemLayer — interpreter bind (P2 fix)", () => {
  it("ro-binds the realpath-resolved interpreter when outside the base paths", () => {
    const r = buildFilesystemLayer({
      policy: fsPolicy({ mode: "scratch-only" }),
      caps: LINUX_BWRAP,
      inputs: {
        scratchDir: "/tmp/run-int",
        interpreterPath: "/home/u/.bun/bin/bun",
      },
      pathExists: allExist,
      realpath: (p) => p, // identity for the test
    });
    if (r.kind !== "enforced") throw new Error("expected enforced");
    expect(r.prelude.join(" ")).toContain(
      "--ro-bind /home/u/.bun/bin/bun /home/u/.bun/bin/bun",
    );
  });

  it("does NOT double-bind an interpreter already under a base path", () => {
    const r = buildFilesystemLayer({
      policy: fsPolicy({ mode: "scratch-only" }),
      caps: LINUX_BWRAP,
      inputs: {
        scratchDir: "/tmp/run-int2",
        interpreterPath: "/usr/local/bin/bun",
      },
      pathExists: allExist,
      realpath: (p) => p,
    });
    if (r.kind !== "enforced") throw new Error("expected enforced");
    // /usr/local/bin/bun is under /usr (a RO base path) → no extra bind.
    const joined = r.prelude.join(" ");
    expect(joined).not.toContain("--ro-bind /usr/local/bin/bun");
  });

});

describe("buildFilesystemLayer — network composition (Phase 3)", () => {
  it("emits --unshare-net when the network decision is namespaced (bwrap)", () => {
    const r = buildFilesystemLayer({
      policy: fsPolicy({ mode: "scratch-only" }),
      caps: LINUX_BWRAP,
      inputs: { scratchDir: "/tmp/run-net1" },
      network: { kind: "namespaced", mode: "deny" },
      pathExists: allExist,
    });
    if (r.kind !== "enforced") throw new Error("expected enforced");
    expect(r.prelude).toContain("--unshare-net");
    expect(r.prelude).not.toContain("--share-net");
  });

  it("emits --share-net when the network decision keeps the host net", () => {
    const r = buildFilesystemLayer({
      policy: fsPolicy({ mode: "scratch-only" }),
      caps: LINUX_BWRAP,
      inputs: { scratchDir: "/tmp/run-net2" },
      network: { kind: "host", metadataBlockUnenforceable: false },
      pathExists: allExist,
    });
    if (r.kind !== "enforced") throw new Error("expected enforced");
    expect(r.prelude).toContain("--share-net");
  });

  it("builds a network-only bwrap wrapper (FS off) binding the host root", () => {
    const r = buildFilesystemLayer({
      policy: fsPolicy({ mode: "off" }),
      caps: LINUX_BWRAP,
      inputs: {},
      network: { kind: "namespaced", mode: "deny" },
      pathExists: allExist,
    });
    if (r.kind !== "enforced") throw new Error("expected enforced");
    expect(r.prelude.join(" ")).toContain("--bind / /");
    expect(r.prelude).toContain("--unshare-net");
  });

  it("returns off when neither FS nor network needs a wrapper", () => {
    const r = buildFilesystemLayer({
      policy: fsPolicy({ mode: "off" }),
      caps: LINUX_BWRAP,
      inputs: {},
      network: { kind: "host", metadataBlockUnenforceable: false },
      pathExists: allExist,
    });
    expect(r.kind).toBe("off");
  });
});

describe("buildFilesystemLayer — degrade paths", () => {
  it("degrades on macOS (no Linux namespaces)", () => {
    const r = buildFilesystemLayer({
      policy: fsPolicy({ mode: "scratch-only" }),
      caps: MACOS,
      inputs: { scratchDir: "/tmp/x" },
      pathExists: allExist,
    });
    expect(r.kind).toBe("degrade");
    if (r.kind !== "degrade") throw new Error("expected degrade");
    expect(r.reason).toContain("platform=darwin");
  });

  it("degrades when unprivileged user namespaces are disabled", () => {
    const r = buildFilesystemLayer({
      policy: fsPolicy({ mode: "scratch-only" }),
      caps: LINUX_NO_USERNS,
      inputs: { scratchDir: "/tmp/x" },
      pathExists: allExist,
    });
    expect(r.kind).toBe("degrade");
    if (r.kind !== "degrade") throw new Error("expected degrade");
    expect(r.reason).toContain("user namespaces");
  });

  it("degrades when no namespace wrapper is on PATH", () => {
    const r = buildFilesystemLayer({
      policy: fsPolicy({ mode: "scratch-only" }),
      caps: LINUX_NO_WRAPPER,
      inputs: { scratchDir: "/tmp/x" },
      pathExists: allExist,
    });
    expect(r.kind).toBe("degrade");
    if (r.kind !== "degrade") throw new Error("expected degrade");
    expect(r.reason).toContain("bwrap wrapper");
  });

  it("degrades on a firejail-only host (profile model unsupported)", () => {
    const r = buildFilesystemLayer({
      policy: fsPolicy({ mode: "scratch-only" }),
      caps: LINUX_FIREJAIL,
      inputs: { scratchDir: "/tmp/x" },
      pathExists: allExist,
    });
    expect(r.kind).toBe("degrade");
    if (r.kind !== "degrade") throw new Error("expected degrade");
    expect(r.reason).toContain("firejail");
  });

  it("degrades when the runner supplies no scratch dir", () => {
    const r = buildFilesystemLayer({
      policy: fsPolicy({ mode: "scratch-only" }),
      caps: LINUX_BWRAP,
      inputs: {},
      pathExists: allExist,
    });
    expect(r.kind).toBe("degrade");
    if (r.kind !== "degrade") throw new Error("expected degrade");
    expect(r.reason).toContain("scratch dir");
  });
});

describe("extraReadOnlyPaths", () => {
  const policy = filesystemPolicySchema.parse({ mode: "scratch-only" });
  const exists = (path: string) => !path.includes("missing");

  it("binds extra paths read-only after the /tmp tmpfs, skipping base-covered, missing and duplicate paths", () => {
    const result = buildFilesystemLayer({
      policy,
      caps: LINUX_BWRAP,
      inputs: {
        scratchDir: "/tmp/run",
        extraReadOnlyPaths: [
          "/opt/chromium",
          "/usr/lib/chromium",
          "/opt/missing",
          "/opt/chromium",
        ],
      },
      pathExists: exists,
      realpath: (path) => path,
    });
    expect(result.kind).toBe("enforced");
    if (result.kind !== "enforced") return;
    const argv = result.prelude;
    const binds = argv.flatMap((arg, index) =>
      arg === "--ro-bind" && argv[index + 1] === "/opt/chromium" ? [index] : [],
    );
    expect(binds).toHaveLength(1);
    expect(argv).not.toContain("/opt/missing");
    // The usr base root already covers /usr/lib/chromium.
    expect(argv.filter((arg) => arg === "/usr/lib/chromium")).toHaveLength(0);
    expect(binds[0]!).toBeGreaterThan(argv.indexOf("--tmpfs"));
  });

  it("carries the extra binds into the rootless egress bwrap argv too", () => {
    const result = buildFilesystemLayer({
      policy,
      caps: { ...LINUX_BWRAP, netEgressRootless: true },
      inputs: { scratchDir: "/tmp/run", extraReadOnlyPaths: ["/opt/chromium"] },
      network: { kind: "namespaced", mode: "allowlist", nftRuleset: "x" },
      nftRulesetPath: "/tmp/run/egress.nft",
      pathExists: exists,
      realpath: (path) => path,
    });
    expect(result.kind).toBe("enforced-rootless-egress");
    if (result.kind === "enforced-rootless-egress") {
      expect(result.bwrapArgv).toContain("/opt/chromium");
    }
  });
});

describe("buildFilesystemLayer - requested working directory", () => {
  const build = (cwd: string | undefined, mode = "scratch-only") =>
    buildFilesystemLayer({
      policy: fsPolicy({ mode }),
      caps: LINUX_BWRAP,
      inputs: { scratchDir: "/tmp/run-cwd", ...(cwd === undefined ? {} : { cwd }) },
      pathExists: allExist,
      realpath: (p) => p,
    });
  const chdirOf = (result: ReturnType<typeof build>) => {
    if (result.kind !== "enforced") throw new Error("expected enforced");
    return result.prelude[result.prelude.indexOf("--chdir") + 1];
  };

  it("starts in the scratch dir when no folder is requested", () => {
    expect(chdirOf(build(undefined))).toBe("/tmp/run-cwd");
  });

  it("starts in a requested folder the sandbox shows", () => {
    expect(chdirOf(build("/usr/share"))).toBe("/usr/share");
    expect(chdirOf(build("/tmp/run-cwd/sub"))).toBe("/tmp/run-cwd/sub");
  });

  it("refuses a folder the sandbox hides, naming it", () => {
    for (const hidden of ["/opt/deploy", "/tmp/other", "/usr/../opt", "/usrx"]) {
      const result = build(hidden);
      expect(result.kind).toBe("refused");
      if (result.kind === "refused") {
        expect(result.reason).toContain("not visible in the script sandbox");
      }
    }
  });
});
