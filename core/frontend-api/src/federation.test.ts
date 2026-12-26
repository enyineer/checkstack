import { describe, expect, it } from "bun:test";
import { mkdtempSync, rmSync, writeFileSync } from "node:fs";
import os from "node:os";
import path from "node:path";
import {
  defineFederationRemote,
  federationRemoteName,
  hostShared,
  remoteShared,
} from "./federation";
import { FEDERATION_EDITOR_KEY, FEDERATION_SHARED } from "./federation-shared";
import { mfRemoteName } from "@checkstack/common/host";
import { remoteEntryFor } from "./mf-remote";

describe("federation shared set (single source for host and remotes)", () => {
  it("the host shares exactly the declared singletons, all eager", () => {
    const shared = hostShared({ command: "serve" });
    expect(Object.keys(shared).toSorted()).toEqual(
      Object.keys(FEDERATION_SHARED).toSorted(),
    );
    for (const share of Object.values(shared)) {
      expect(share.eager).toBe(true);
      expect(share.singleton).toBe(true);
    }
  });

  it("shares the editor only on a production build, eagerly", () => {
    expect(FEDERATION_EDITOR_KEY in hostShared({ command: "serve" })).toBe(
      false,
    );
    expect(hostShared({ command: "build" })[FEDERATION_EDITOR_KEY]).toEqual({
      singleton: true,
      eager: true,
      requiredVersion: false,
    });
  });

  it("a full remote shares every host singleton with the host's ranges", () => {
    const remote = remoteShared();
    for (const [key, share] of Object.entries(FEDERATION_SHARED)) {
      expect(remote[key]?.requiredVersion).toBe(share.requiredVersion);
      expect(remote[key]?.singleton).toBe(true);
    }
  });

  it("every remote consumes the editor without bundling a fallback", () => {
    for (const sharedSet of ["full", "lean"] as const) {
      expect(remoteShared({ sharedSet })[FEDERATION_EDITOR_KEY]).toEqual({
        singleton: true,
        requiredVersion: false,
        import: false,
      });
    }
  });

  it("a lean remote shares only react and the framework API", () => {
    expect(Object.keys(remoteShared({ sharedSet: "lean" })).toSorted()).toEqual(
      ["@checkstack/frontend-api", FEDERATION_EDITOR_KEY, "react"].toSorted(),
    );
  });

  it("never shares a package a remote could not resolve from the host", () => {
    // The router is `react-router`, not `react-router-dom`: a plugin that still
    // imports the old name would load a second router.
    expect(Object.keys(FEDERATION_SHARED)).not.toContain("react-router-dom");
  });
});

describe("remote naming", () => {
  it("derives an identifier-safe name the host agrees with", () => {
    const packageName = "@acme/widget-frontend";
    expect(federationRemoteName({ packageName })).toBe("acme_widget_frontend");
    expect(mfRemoteName({ packageName })).toBe(
      federationRemoteName({ packageName }),
    );
    expect(remoteEntryFor({ packageName })).toBe(
      "/assets/plugins/@acme/widget-frontend/mf-manifest.json",
    );
    expect(remoteEntryFor({ packageName, version: "1.2.0" })).toBe(
      "/assets/plugins/@acme/widget-frontend/@1.2.0/mf-manifest.json",
    );
  });
});

describe("defineFederationRemote", () => {
  function withPackage({ pkg }: { pkg: Record<string, unknown> }) {
    const root = mkdtempSync(path.join(os.tmpdir(), "mf-remote-"));
    writeFileSync(path.join(root, "package.json"), JSON.stringify(pkg));
    return root;
  }

  it("bakes the host asset base and the entry from the package", () => {
    const root = withPackage({
      pkg: { name: "@acme/widget-frontend", version: "1.2.0" },
    });
    try {
      const config = defineFederationRemote({ root });
      expect(config.base).toBe("/assets/plugins/@acme/widget-frontend/@1.2.0/");
      expect(config.build?.outDir).toBe("dist");
      expect(config.build?.rollupOptions?.input).toBe("./src/index.tsx");
    } finally {
      rmSync(root, { recursive: true, force: true });
    }
  });

  it("builds a lean remote around an alternative entry", () => {
    const root = withPackage({ pkg: { name: "@acme/status-frontend" } });
    try {
      const config = defineFederationRemote({
        root,
        entry: "./src/public-plugin.tsx",
        sharedSet: "lean",
      });
      expect(config.build?.rollupOptions?.input).toBe(
        "./src/public-plugin.tsx",
      );
    } finally {
      rmSync(root, { recursive: true, force: true });
    }
  });

  it("fails clearly without a package name", () => {
    const root = withPackage({ pkg: {} });
    try {
      expect(() => defineFederationRemote({ root })).toThrow(/no "name"/);
    } finally {
      rmSync(root, { recursive: true, force: true });
    }
  });
});
