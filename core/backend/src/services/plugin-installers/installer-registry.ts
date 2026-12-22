import {
  createOwnedRegistry,
  type OwnedRegistry,
} from "@checkstack/backend-api";
import { type PluginSource } from "@checkstack/common";
import { type PluginInstaller, type PluginInstallerRegistry, type FetchedTarball, type PluginArtifactStore } from "@checkstack/backend-api/host";
import { NpmPluginInstaller } from "./npm-installer";
import { TarballPluginInstaller } from "./tarball-installer";
import { GithubPluginInstaller } from "./github-installer";
import { PluginInstallError } from "./plugin-install-error";

/** The owner of the built-in installers (the host itself, not a plugin). */
export const CORE_INSTALLER_OWNER = { pluginId: "core" } as const;

/**
 * Registry that routes a `PluginSource` to its installer, by the source's open
 * `type` string.
 *
 * One instance is registered against `hostServices.pluginInstallerRegistry`
 * at boot with the built-ins (`npm`, `tarball`, `github`); plugins contribute
 * more through `pluginInstallerExtensionPoint`. The install UI lists whatever
 * is registered. The built-in ids are stored unqualified on installed plugin
 * rows (`plugins.source.type`), so the registry id mode is "global" and the
 * extension point qualifies a plugin's ids itself.
 */
export class DefaultPluginInstallerRegistry
  implements PluginInstallerRegistry
{
  private readonly installers: OwnedRegistry<PluginInstaller> =
    createOwnedRegistry<PluginInstaller>({
      name: "pluginmanager.installer",
      idMode: "global", notNamespaced: "the extension point qualifies the id",
    });

  constructor({
    runtimeDir,
    artifactStore,
  }: {
    runtimeDir: string;
    artifactStore: PluginArtifactStore;
  }) {
    for (const installer of [
      new NpmPluginInstaller(runtimeDir),
      new TarballPluginInstaller(runtimeDir, artifactStore),
      new GithubPluginInstaller(runtimeDir),
    ]) {
      this.register({ installer, owner: CORE_INSTALLER_OWNER });
    }
  }

  register({
    installer,
    owner,
  }: {
    installer: PluginInstaller;
    owner: { pluginId: string };
  }): void {
    this.installers.register({ owner, definition: installer });
  }

  list(): PluginInstaller[] {
    return this.installers.list();
  }

  forSource(type: PluginSource["type"]): PluginInstaller {
    const installer = this.installers.get(type);
    if (!installer) {
      throw new PluginInstallError(
        "NOT_FOUND",
        `No plugin installer registered for source type '${type}'. Use one of: ${this.installers
          .list()
          .map((entry) => entry.id)
          .join(", ")}.`,
      );
    }
    return installer;
  }

  fetchTarball(source: PluginSource): Promise<FetchedTarball> {
    return this.forSource(source.type).fetchTarball(source);
  }
}
