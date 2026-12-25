import { existsSync } from "node:fs";
import type { SandboxCapabilities } from "@checkstack/backend-api/sandbox";

/**
 * Whether THIS node can run browser checks. A node can: it has a Chromium
 * (the `-browser` image variants ship one) AND the kernel-level sandbox the
 * browser runs in (user namespaces, bubblewrap, slirp4netns, nftables). A node
 * that cannot says why, in words an operator can act on; a run never starts a
 * browser outside the sandbox, and Chromium's own sandbox is never turned off.
 */

/** Env var that points at the Chromium binary (the browser images set it). */
export const BROWSER_EXECUTABLE_ENV = "CHECKSTACK_BROWSER_EXECUTABLE";

/** Where distributions put Chromium, tried when the env var is not set. */
const CANDIDATE_EXECUTABLES = [
  "/usr/bin/chromium",
  "/usr/bin/chromium-browser",
  "/usr/lib/chromium/chromium",
  "/usr/lib/chromium-browser/chromium-browser",
] as const;

export type BrowserAvailability =
  | { available: true; executablePath: string }
  | {
      available: false;
      /** For the failed run: one short sentence, no deployment internals. */
      reason: string;
      /** What an operator needs (images, env vars, kernel features): logs and docs. */
      detail: string;
      code: "no-browser" | "no-sandbox";
    };

/** The Chromium binary to run, or undefined when this node has none. */
export function resolveBrowserExecutable({
  env = process.env,
  exists = existsSync,
}: {
  env?: Record<string, string | undefined>;
  exists?: (path: string) => boolean;
} = {}): string | undefined {
  const configured = env[BROWSER_EXECUTABLE_ENV]?.trim();
  if (configured) return exists(configured) ? configured : undefined;
  return CANDIDATE_EXECUTABLES.find((candidate) => exists(candidate));
}

/** The sandbox primitives a browser run needs that this host lacks. */
export function missingSandboxPrimitives({
  caps,
}: {
  caps: SandboxCapabilities;
}): string[] {
  if (caps.platform !== "linux") {
    return [`Linux (this node is ${caps.platform})`];
  }
  const missing: string[] = [];
  if (caps.wrapper !== "bwrap") missing.push("bubblewrap (bwrap)");
  if (!caps.userNsCreatable) {
    missing.push(
      caps.isolationError === undefined
        ? "unprivileged user namespaces (blocked by the kernel or the container's seccomp profile)"
        : `permission to build the sandbox (${caps.isolationError}; on a host with AppArmor add --security-opt apparmor=unconfined)`,
    );
  }
  if (!caps.netEgressRootless) {
    missing.push("slirp4netns and nftables (the filtered network the browser runs in)");
  }
  if (!caps.hasPrlimit) missing.push("prlimit (util-linux)");
  return missing;
}

export function assessBrowserAvailability({
  caps,
  env,
  exists,
}: {
  caps: SandboxCapabilities;
  env?: Record<string, string | undefined>;
  exists?: (path: string) => boolean;
}): BrowserAvailability {
  const executablePath = resolveBrowserExecutable({ env, exists });
  if (executablePath === undefined) {
    return {
      available: false,
      code: "no-browser",
      reason: "No browser is installed here.",
      detail:
        "This node has no browser. Run Checkstack from the checkstack-browser image (or the satellite from checkstack-satellite-browser), or set CHECKSTACK_BROWSER_EXECUTABLE to a Chromium binary.",
    };
  }
  const missing = missingSandboxPrimitives({ caps });
  if (missing.length > 0) {
    return {
      available: false,
      code: "no-sandbox",
      reason: "The browser cannot run safely here yet.",
      detail: `The browser only runs inside the kernel sandbox, and this node lacks ${missing.join(", ")}. Browser checks never run unsandboxed and Chromium's own sandbox is never turned off. See the script sandbox documentation for the container settings.`,
    };
  }
  return { available: true, executablePath };
}
