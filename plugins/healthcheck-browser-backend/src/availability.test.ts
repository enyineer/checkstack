import { describe, expect, it } from "bun:test";
import type { SandboxCapabilities } from "@checkstack/backend-api/sandbox";
import {
  assessBrowserAvailability,
  missingSandboxPrimitives,
  resolveBrowserExecutable,
} from "./availability";

const LINUX_READY: SandboxCapabilities = {
  platform: "linux",
  euidIsRoot: false,
  hasPrlimit: true,
  rlimitNative: true,
  wrapper: "bwrap",
  userNamespaces: true,
  userNsCreatable: true,
  netNamespaces: true,
  netEgressIface: null,
  netEgressAddressing: null,
  netEgressRootless: true,
};

describe("resolveBrowserExecutable", () => {
  it("prefers the configured path when it exists", () => {
    expect(
      resolveBrowserExecutable({
        env: { CHECKSTACK_BROWSER_EXECUTABLE: "/opt/chrome" },
        exists: (path) => path === "/opt/chrome" || path === "/usr/bin/chromium",
      }),
    ).toBe("/opt/chrome");
  });

  it("a configured path that does not exist is NOT replaced by a guess", () => {
    expect(
      resolveBrowserExecutable({
        env: { CHECKSTACK_BROWSER_EXECUTABLE: "/opt/missing" },
        exists: (path) => path === "/usr/bin/chromium",
      }),
    ).toBeUndefined();
  });

  it("falls back to the distribution paths", () => {
    expect(
      resolveBrowserExecutable({ env: {}, exists: (path) => path === "/usr/bin/chromium" }),
    ).toBe("/usr/bin/chromium");
    expect(resolveBrowserExecutable({ env: {}, exists: () => false })).toBeUndefined();
  });
});

describe("assessBrowserAvailability", () => {
  const exists = () => true;

  it("is available with a browser and every sandbox primitive", () => {
    expect(assessBrowserAvailability({ caps: LINUX_READY, env: {}, exists })).toEqual({
      available: true,
      executablePath: "/usr/bin/chromium",
    });
  });

  it("reports a missing browser in words that name the image", () => {
    const verdict = assessBrowserAvailability({
      caps: LINUX_READY,
      env: {},
      exists: () => false,
    });
    expect(verdict.available).toBe(false);
    if (!verdict.available) {
      expect(verdict.code).toBe("no-browser");
      expect(verdict.detail).toContain("checkstack-browser");
      expect(verdict.detail).toContain("checkstack-satellite-browser");
      // Users never see image names or environment variables.
      expect(verdict.reason).not.toContain("checkstack-browser");
      expect(verdict.reason).not.toContain("CHECKSTACK_");
    }
  });

  it("refuses when user namespaces are missing (never --no-sandbox)", () => {
    const verdict = assessBrowserAvailability({
      caps: { ...LINUX_READY, userNsCreatable: false, userNamespaces: false, netNamespaces: false },
      env: {},
      exists,
    });
    expect(verdict.available).toBe(false);
    if (!verdict.available) {
      expect(verdict.code).toBe("no-sandbox");
      expect(verdict.detail).toContain("unprivileged user namespaces");
      expect(verdict.detail).toContain("never run unsandboxed");
      expect(verdict.reason).not.toContain("namespaces");
    }
  });

  it("names every missing primitive at once", () => {
    expect(
      missingSandboxPrimitives({
        caps: { ...LINUX_READY, wrapper: null, netEgressRootless: false, hasPrlimit: false },
      }),
    ).toEqual([
      "bubblewrap (bwrap)",
      "slirp4netns and nftables (the filtered network the browser runs in)",
      "prlimit (util-linux)",
    ]);
  });

  it("macOS is unavailable (the sandbox is Linux only)", () => {
    expect(
      missingSandboxPrimitives({ caps: { ...LINUX_READY, platform: "darwin" } }),
    ).toEqual(["Linux (this node is darwin)"]);
  });
});
