import { describe, expect, it } from "bun:test";
import { z } from "zod";
import { unregisterAllRegistriesByOwner } from "@checkstack/backend-api/host";
import type { PluginInstaller } from "@checkstack/backend-api";
import type { PluginArtifactStore } from "@checkstack/backend-api/host";
import { npmPluginSourceSchema } from "@checkstack/common/host";
import { DefaultPluginInstallerRegistry } from "./installer-registry";
import { parseInstallerSource } from "./parse-source";
import { PluginInstallError } from "./plugin-install-error";

const artifactStore = {} as PluginArtifactStore;

function registry() {
  return new DefaultPluginInstallerRegistry({
    runtimeDir: "/tmp/does-not-matter",
    artifactStore,
  });
}

function fakeInstaller(id: string): PluginInstaller {
  return {
    id,
    label: "Fake",
    input: "form",
    fields: z.object({ repo: z.string() }),
    fetchTarball: async () => {
      throw new Error("not used");
    },
    installFromArtifact: async () => {
      throw new Error("not used");
    },
  };
}

describe("DefaultPluginInstallerRegistry", () => {
  it("lists the built-in sources and no dead catalog source", () => {
    const ids = registry()
      .list()
      .map((installer) => installer.id);
    expect(ids).toEqual(["npm", "tarball", "github"]);
  });

  it("every installer describes itself for the install UI", () => {
    for (const installer of registry().list()) {
      expect(String(installer.label).length).toBeGreaterThan(0);
      if (installer.input === "form") expect(installer.fields).toBeDefined();
    }
    const tarball = registry().forSource("tarball");
    expect(tarball.input).toBe("upload");
  });

  it("routes an open, contributed source id to its installer", () => {
    const r = registry();
    r.register({
      owner: { pluginId: "acme" },
      installer: fakeInstaller("acme.artifactory"),
    });
    expect(r.forSource("acme.artifactory").id).toBe("acme.artifactory");
    expect(() => r.forSource("nope")).toThrow(/No plugin installer registered/);
  });

  it("rejects a duplicate source id naming both contributors", () => {
    const r = registry();
    r.register({
      owner: { pluginId: "acme" },
      installer: fakeInstaller("acme.x"),
    });
    expect(() =>
      r.register({
        owner: { pluginId: "evil" },
        installer: fakeInstaller("acme.x"),
      }),
    ).toThrow(/acme.*evil|evil.*acme/);
  });

  it("removes a plugin's installer when the plugin is uninstalled", () => {
    const r = registry();
    r.register({
      owner: { pluginId: "gone-installer-plugin" },
      installer: fakeInstaller("gone-installer-plugin.x"),
    });
    unregisterAllRegistriesByOwner({ pluginId: "gone-installer-plugin" });
    expect(r.list().map((i) => i.id)).toEqual(["npm", "tarball", "github"]);
  });
});

describe("parseInstallerSource", () => {
  it("returns the typed source for a valid envelope", () => {
    const source = parseInstallerSource({
      source: { type: "npm", packageName: "@acme/p" },
      type: "npm",
      schema: npmPluginSourceSchema,
    });
    expect(source.packageName).toBe("@acme/p");
  });

  it("turns invalid fields into a BAD_REQUEST naming the field", () => {
    try {
      parseInstallerSource({
        source: { type: "npm" },
        type: "npm",
        schema: npmPluginSourceSchema,
      });
      throw new Error("expected a throw");
    } catch (error) {
      expect(error).toBeInstanceOf(PluginInstallError);
      expect((error as PluginInstallError).kind).toBe("BAD_REQUEST");
      expect((error as Error).message).toContain("packageName");
    }
  });

  it("a type mismatch is a routing bug, not user input", () => {
    expect(() =>
      parseInstallerSource({
        source: { type: "github" },
        type: "npm",
        schema: npmPluginSourceSchema,
      }),
    ).toThrow(/cannot handle source type 'github'/);
  });
});
