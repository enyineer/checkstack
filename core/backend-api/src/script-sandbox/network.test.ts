import { networkPolicySchema } from "@checkstack/common";
import { describe, expect, it } from "bun:test";
import type { SandboxCapabilities } from "./capabilities";
import {
  ALWAYS_BLOCKED_CIDRS,
  buildEgressNftRules,
  buildNetworkLayer,
} from "./network";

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

// bwrap host with the slirp4netns path available: allowlist + metadata block
// are deliverable here without root, an uplink or operator addressing.
const LINUX_BWRAP_ROOTLESS: SandboxCapabilities = {
  ...LINUX_BWRAP,
  netEgressRootless: true,
};

const LINUX_NO_NETNS: SandboxCapabilities = {
  ...LINUX_BWRAP,
  wrapper: null,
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

function net(input: unknown) {
  return networkPolicySchema.parse(input);
}

describe("buildEgressNftRules — always-on metadata/link-local block", () => {
  it("drops the metadata/link-local ranges in allowlist mode", () => {
    const rules = buildEgressNftRules({
      mode: "allowlist",
      allow: ["10.0.0.0/8"],
      denyMetadata: true,
    });
    // The block is emitted BEFORE any accept so it cannot be re-opened.
    expect(rules).toContain("169.254.0.0/16");
    expect(rules).toContain("fe80::/10");
    expect(rules).toContain("fc00::/7");
    const dropIdx = rules.indexOf("169.254.0.0/16");
    const allowIdx = rules.indexOf("10.0.0.0/8");
    expect(dropIdx).toBeLessThan(allowIdx);
    // Allowed CIDR + a final default drop.
    expect(rules).toContain("ip daddr { 10.0.0.0/8 } accept");
    expect(rules.trimEnd().split("\n").some((l) => l.trim() === "drop")).toBe(
      true,
    );
  });

  it("separates IPv4 and IPv6 allow entries onto ip / ip6 rules", () => {
    const rules = buildEgressNftRules({
      mode: "allowlist",
      allow: ["10.0.0.0/8", "2001:db8::/32"],
      denyMetadata: true,
    });
    expect(rules).toContain("ip daddr { 10.0.0.0/8 } accept");
    expect(rules).toContain("ip6 daddr { 2001:db8::/32 } accept");
  });

  it("metadata-only mode default-accepts but still drops the blocked ranges", () => {
    const rules = buildEgressNftRules({
      mode: "metadata-only",
      allow: [],
      denyMetadata: true,
    });
    expect(rules).toContain("policy accept");
    expect(rules).toContain("169.254.0.0/16");
    // No final default drop — everything except the blocked ranges is allowed.
    expect(rules.trimEnd().split("\n").some((l) => l.trim() === "drop")).toBe(
      false,
    );
  });

  it("the always-blocked set covers IPv4 link-local + IPv6 link/unique-local", () => {
    expect(ALWAYS_BLOCKED_CIDRS).toContain("169.254.0.0/16");
    expect(ALWAYS_BLOCKED_CIDRS).toContain("fe80::/10");
    expect(ALWAYS_BLOCKED_CIDRS).toContain("fc00::/7");
  });
});

describe("buildNetworkLayer — deny (routeless netns is the goal)", () => {
  it("takes a fresh routeless namespace, no ruleset, no iface (bwrap)", () => {
    const d = buildNetworkLayer({ policy: net({ mode: "deny" }), caps: LINUX_BWRAP });
    expect(d.kind).toBe("namespaced");
    if (d.kind !== "namespaced") throw new Error("expected namespaced");
    expect(d.mode).toBe("deny");
    expect(d.nftRuleset).toBeUndefined();
  });

  it("degrades deny on a host without net namespaces", () => {
    const d = buildNetworkLayer({
      policy: net({ mode: "deny" }),
      caps: LINUX_NO_NETNS,
    });
    expect(d.kind).toBe("degrade");
  });

  it("degrades deny on macOS", () => {
    const d = buildNetworkLayer({ policy: net({ mode: "deny" }), caps: MACOS });
    expect(d.kind).toBe("degrade");
    if (d.kind !== "degrade") throw new Error("expected degrade");
    expect(d.reason).toContain("platform=darwin");
  });
});

describe("buildNetworkLayer — EMPTY allowlist == deny (routeless, no plumbing)", () => {
  it("resolves the secure-default empty allowlist to a routeless deny netns", () => {
    // The shipped secure default: `allowlist` with an EMPTY allow list = no
    // egress at all. It must take the routeless deny path (loopback only), which
    // needs NO macvlan/slirp4netns plumbing and NO nftables ruleset, so it
    // enforces on any netns-capable host - even where in-namespace nft is denied.
    for (const caps of [LINUX_BWRAP, LINUX_BWRAP_ROOTLESS]) {
      const d = buildNetworkLayer({
        policy: net({ mode: "allowlist", allow: [] }),
        caps,
      });
      expect(d.kind).toBe("namespaced");
      if (d.kind !== "namespaced") throw new Error("expected namespaced");
      expect(d.mode).toBe("deny");
      expect(d.nftRuleset).toBeUndefined();
    }
  });

  it("still degrades an empty allowlist where no netns wrapper exists", () => {
    const d = buildNetworkLayer({
      policy: net({ mode: "allowlist", allow: [] }),
      caps: MACOS,
    });
    expect(d.kind).toBe("degrade");
  });
});

describe("buildNetworkLayer — allowlist (needs plumbed egress, never blackhole)", () => {
  it("degrades (surfaced) when egress cannot be plumbed - NOT a blackhole", () => {
    const d = buildNetworkLayer({
      policy: net({ mode: "allowlist", allow: ["10.0.0.0/8"] }),
      caps: LINUX_BWRAP,
    });
    expect(d.kind).toBe("degrade");
    if (d.kind !== "degrade") throw new Error("expected degrade");
    expect(d.reason).toContain("slirp4netns");
    expect(d.reason).toContain("blackhole");
    expect(d.reason).toContain("unrestricted");
  });

  it("plumbs the slirp4netns path with the nftables filter", () => {
    const d = buildNetworkLayer({
      policy: net({ mode: "allowlist", allow: ["10.0.0.0/8"] }),
      caps: LINUX_BWRAP_ROOTLESS,
    });
    expect(d.kind).toBe("namespaced");
    if (d.kind !== "namespaced") throw new Error("expected namespaced");
    expect(d.mode).toBe("allowlist");
    expect(d.nftRuleset).toContain("10.0.0.0/8");
    expect(d.nftRuleset).toContain("169.254.0.0/16");
  });

});

describe("buildNetworkLayer — unrestricted + metadata block (never sever egress)", () => {
  it("reports the metadata block unenforceable on bwrap with no egress path", () => {
    const d = buildNetworkLayer({
      policy: net({ mode: "unrestricted", denyLinkLocalAndMetadata: true }),
      caps: LINUX_BWRAP,
    });
    expect(d.kind).toBe("host");
    if (d.kind !== "host") throw new Error("expected host");
    expect(d.metadataBlockUnenforceable).toBe(true);
  });

  it("enforces the metadata block via the ROOTLESS path when available", () => {
    const d = buildNetworkLayer({
      policy: net({ mode: "unrestricted", denyLinkLocalAndMetadata: true }),
      caps: LINUX_BWRAP_ROOTLESS,
    });
    expect(d.kind).toBe("namespaced");
    if (d.kind !== "namespaced") throw new Error("expected namespaced");
    expect(d.nftRuleset).toContain("169.254.0.0/16");
  });

  it("stays on the host net with nothing to do when the block is disabled", () => {
    const d = buildNetworkLayer({
      policy: net({ mode: "unrestricted", denyLinkLocalAndMetadata: false }),
      caps: LINUX_BWRAP_ROOTLESS,
    });
    expect(d.kind).toBe("host");
    if (d.kind !== "host") throw new Error("expected host");
    expect(d.metadataBlockUnenforceable).toBe(false);
  });
});

describe("extra deny CIDRs (denyCidrs)", () => {
  it("drops the extra ranges in the metadata-only (unrestricted) ruleset before any accept", () => {
    const rules = buildEgressNftRules({
      mode: "metadata-only",
      allow: [],
      denyMetadata: true,
      extraDeny: ["10.0.0.0/8", "fd00:1::/32"],
    });
    expect(rules).toContain("ip daddr { 169.254.0.0/16, 10.0.0.0/8 } drop");
    expect(rules).toContain("ip6 daddr { fe80::/10, fc00::/7, fd00:1::/32 } drop");
  });

  it("a deny entry beats an allow entry in allowlist mode (drop comes first)", () => {
    const rules = buildEgressNftRules({
      mode: "allowlist",
      allow: ["10.0.0.0/8"],
      denyMetadata: false,
      extraDeny: ["10.1.0.0/16"],
    });
    expect(rules.indexOf("10.1.0.0/16 } drop")).toBeLessThan(
      rules.indexOf("10.0.0.0/8 } accept"),
    );
  });

  it("engages the namespaced filter for denyCidrs alone, with the metadata block off", () => {
    const decision = buildNetworkLayer({
      policy: networkPolicySchema.parse({
        mode: "unrestricted",
        denyLinkLocalAndMetadata: false,
        denyCidrs: ["203.0.113.0/24"],
      }),
      caps: LINUX_BWRAP_ROOTLESS,
    });
    expect(decision.kind).toBe("namespaced");
    if (decision.kind === "namespaced") {
      expect(decision.nftRuleset).toContain("203.0.113.0/24");
      expect(decision.nftRuleset).not.toContain("169.254.0.0/16");
    }
  });

  it("stays on the host net when nothing is blocked and no range is denied", () => {
    expect(
      buildNetworkLayer({
        policy: networkPolicySchema.parse({
          mode: "unrestricted",
          denyLinkLocalAndMetadata: false,
          denyCidrs: [],
        }),
        caps: LINUX_BWRAP_ROOTLESS,
      }),
    ).toEqual({ kind: "host", metadataBlockUnenforceable: false });
  });

  it("refuses an entry that is not an address or CIDR (it would rewrite the ruleset)", () => {
    for (const bad of ["10.0.0.0/8 } accept #", "10.0.0.0/33", "not-an-ip", "10.0.0.0/8\n"]) {
      expect(() =>
        buildEgressNftRules({
          mode: "metadata-only",
          allow: [],
          denyMetadata: true,
          extraDeny: [bad],
        }),
      ).toThrow(/Invalid network entry/);
      expect(() =>
        buildEgressNftRules({
          mode: "allowlist",
          allow: [bad],
          denyMetadata: true,
        }),
      ).toThrow(/Invalid network entry/);
    }
  });
});
