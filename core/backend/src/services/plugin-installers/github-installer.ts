
import { type PluginSource } from "@checkstack/common";
import { githubPluginSourceSchema } from "@checkstack/common/host";
import { resolveGithubToken } from "./github-token";
import { parseInstallerSource } from "./parse-source";
import { type PluginInstaller, type FetchedTarball, type InstalledArtifact } from "@checkstack/backend-api";
import { createExternalFetch } from "@checkstack/backend-api/host";
import {
  extractPackageJson,
  tryExtractBundle,
  MAX_TARBALL_SIZE_BYTES,
} from "./tarball-utils";
import { installFromArtifact } from "./install-from-tarball";
import { rootLogger } from "../../logger";
import { extractErrorMessage } from "@checkstack/common";
import { PluginInstallError } from "./plugin-install-error";
import {
  githubReleaseSchema,
  verifyGithubTarballIntegrity,
  type githubReleaseAssetSchema,
} from "./integrity";
import type { z } from "zod";

/**
 * Plugin tarballs and registry metadata come from the public internet, so they
 * go through the outbound network settings (proxy, trusted certificates) like
 * every other download. Large tarballs get a generous timeout.
 */
const downloadFetch = createExternalFetch({
  timeoutMs: 600_000,
  maxResponseBytes: MAX_TARBALL_SIZE_BYTES,
});

type GithubReleaseAsset = z.infer<typeof githubReleaseAssetSchema>;

/**
 * Install a plugin from a GitHub release.
 *
 * Convention (enforced by the `@checkstack/scripts plugin-pack` CLI):
 *   - The release for tag `vX.Y.Z` includes exactly one `.tgz` asset.
 *   - For multi-package plugins (`checkstack.bundle` set on the primary),
 *     that asset is a `--bundle`-mode outer tarball with `bundle.json`.
 *
 * Building never happens at install time — the CLI runs at release time.
 */
export class GithubPluginInstaller implements PluginInstaller {
  readonly id = "github";
  readonly label = "GitHub release";
  readonly description = "Install the plugin file attached to a GitHub release.";
  readonly input = "form" as const;
  readonly fields = githubPluginSourceSchema.omit({ type: true });
  constructor(private readonly runtimeDir: string) {}

  async fetchTarball(raw: PluginSource): Promise<FetchedTarball> {
    const source = parseInstallerSource({
      source: raw,
      type: this.id,
      schema: githubPluginSourceSchema,
    });

    // Determine API base. Defaults to public github.com; for GitHub
    // Enterprise the source carries an explicit `apiBaseUrl` like
    // `https://github.example.com/api/v3`. We strip a trailing slash so
    // either form (`/api/v3` or `/api/v3/`) is accepted.
    const apiBase = (
      source.apiBaseUrl ?? "https://api.github.com"
    ).replace(/\/$/, "");
    const releaseUrl = `${apiBase}/repos/${source.owner}/${source.repo}/releases/tags/${source.tag}`;
    rootLogger.info(`📦 Resolving GitHub release: ${releaseUrl}`);

    // Different deployments may need to talk to several GitHub instances
    // (public + enterprise), so the source says which env var holds the right
    // PAT. Where that PAT may go is for the operator to say, not the source.
    const { token, tokenEnvVar, withheld } = resolveGithubToken({
      tokenEnvVar: source.tokenEnvVar,
      apiUrl: releaseUrl,
      env: process.env,
    });

    const headers: Record<string, string> = {
      Accept: "application/vnd.github+json",
      "X-GitHub-Api-Version": "2022-11-28",
    };
    if (token) {
      headers.Authorization = `Bearer ${token}`;
    }

    const repoLabel = `${source.owner}/${source.repo}@${source.tag}`;

    let meta: Response;
    try {
      meta = await downloadFetch(releaseUrl, { headers });
    } catch (error) {
      throw new PluginInstallError(
        "BAD_GATEWAY",
        `Could not reach GitHub at ${apiBase}: ${extractErrorMessage(error)}`,
      );
    }
    if (!meta.ok) {
      if (meta.status === 404) {
        throw new PluginInstallError(
          "NOT_FOUND",
          `GitHub release '${repoLabel}' not found. Verify the owner, repo, and tag, ` +
            `and (for private repos) that the platform's PAT in '${tokenEnvVar}' has access.` +
            (withheld ? ` ${withheld}` : ""),
        );
      }
      if (meta.status === 401) {
        throw new PluginInstallError(
          "UNAUTHORIZED",
          token
            ? `GitHub rejected the token in '${tokenEnvVar}' (HTTP 401). The token may be expired.`
            : `GitHub release '${repoLabel}' requires authentication. ${withheld ?? `Set a PAT in '${tokenEnvVar}'.`}`,
        );
      }
      if (meta.status === 403) {
        throw new PluginInstallError(
          "FORBIDDEN",
          `GitHub returned 403 for '${repoLabel}'. Either rate-limited or the token in '${tokenEnvVar}' lacks access.`,
        );
      }
      throw new PluginInstallError(
        "BAD_GATEWAY",
        `GitHub release lookup returned HTTP ${meta.status} for ${repoLabel}.`,
      );
    }
    const releaseResult = githubReleaseSchema.safeParse(await meta.json());
    if (!releaseResult.success) {
      throw new PluginInstallError(
        "BAD_GATEWAY",
        `GitHub release metadata for '${repoLabel}' had an unexpected shape: ${releaseResult.error.message}`,
      );
    }
    const release = releaseResult.data;

    const tgzAssets = release.assets.filter((a) => a.name.endsWith(".tgz"));
    let asset: GithubReleaseAsset | undefined;
    if (source.assetName) {
      asset = release.assets.find((a) => a.name === source.assetName);
      if (!asset) {
        throw new PluginInstallError(
          "NOT_FOUND",
          `Release '${repoLabel}' has no asset named '${source.assetName}'. ` +
            `Available .tgz assets: ${
              tgzAssets.map((a) => a.name).join(", ") || "(none)"
            }.`,
        );
      }
    } else if (tgzAssets.length === 1) {
      asset = tgzAssets[0];
    } else if (tgzAssets.length === 0) {
      throw new PluginInstallError(
        "NOT_FOUND",
        `Release '${repoLabel}' has no .tgz asset. ` +
          `Run 'bunx @checkstack/scripts plugin-pack' in the plugin repo and attach the produced tarball to the release.`,
      );
    } else {
      throw new PluginInstallError(
        "BAD_REQUEST",
        `Release '${repoLabel}' has ${tgzAssets.length} .tgz assets (${tgzAssets
          .map((a) => a.name)
          .join(", ")}) — set 'assetName' on the source to disambiguate.`,
      );
    }

    if (asset.size > MAX_TARBALL_SIZE_BYTES) {
      throw new PluginInstallError(
        "PAYLOAD_TOO_LARGE",
        `Release asset '${asset.name}' is ${(asset.size / 1024 / 1024).toFixed(
          1,
        )}MB, which exceeds the ${(MAX_TARBALL_SIZE_BYTES / 1024 / 1024).toFixed(
          0,
        )}MB platform limit.`,
      );
    }

    // The browser address of a private repository needs a signed-in browser and
    // ignores tokens; a token works on the asset in the API, which redirects to
    // the storage host (fetch drops the header there). The response names both
    // addresses, so the token only goes to the host it was sent to before.
    const apiAssetUrl =
      token !== undefined &&
      asset.url !== undefined &&
      new URL(asset.url).origin === new URL(releaseUrl).origin
        ? asset.url
        : undefined;
    const downloadUrl = apiAssetUrl ?? asset.browser_download_url;
    rootLogger.info(`📦 Downloading: ${downloadUrl}`);
    let tarResp: Response;
    try {
      tarResp = await downloadFetch(downloadUrl, {
        headers: apiAssetUrl
          ? {
              Accept: "application/octet-stream",
              Authorization: `Bearer ${token}`,
              "X-GitHub-Api-Version": "2022-11-28",
            }
          : undefined,
      });
    } catch (error) {
      throw new PluginInstallError(
        "BAD_GATEWAY",
        `Could not download release asset '${asset.name}': ${extractErrorMessage(error)}`,
      );
    }
    if (!tarResp.ok) {
      throw new PluginInstallError(
        "BAD_GATEWAY",
        `Failed to download release asset '${asset.name}': HTTP ${tarResp.status} ${tarResp.statusText}.`,
      );
    }
    const buf = new Uint8Array(await tarResp.arrayBuffer());

    // Integrity pinning: always RECORD the SHA-256 of the downloaded bytes,
    // and when GitHub exposes an asset `digest` (`sha256:<hex>`), verify
    // against it and fail CLOSED on mismatch.
    const { sha256, verified } = verifyGithubTarballIntegrity({
      tarball: buf,
      digest: asset.digest,
      assetName: asset.name,
    });
    if (verified) {
      rootLogger.info(
        `🔐 Integrity verified for release asset '${asset.name}' (sha256:${sha256}).`,
      );
    } else {
      rootLogger.info(
        `🔐 Recorded sha256:${sha256} for release asset '${asset.name}' ` +
          `(GitHub did not expose an asset digest to verify against).`,
      );
    }

    const bundle = await tryExtractBundle(buf);
    if (bundle) {
      const primary = bundle.siblings.find(
        (s) => s.packageJson.name === bundle.manifest.primary,
      );
      if (!primary) {
        throw new PluginInstallError(
          "VALIDATION_FAILED",
          `Bundle manifest in '${asset.name}' names primary '${bundle.manifest.primary}' but no matching sibling tarball was found.`,
        );
      }
      // Persist/install the primary's INNER package tarball (a plain
      // `package/package.json` tarball), not the outer bundle archive `buf`;
      // the bundle is exposed via `bundle` for sibling resolution only.
      return { tarball: primary.tarball, packageJson: primary.packageJson, bundle };
    }

    let packageJson;
    try {
      packageJson = await extractPackageJson(buf);
    } catch (error) {
      throw new PluginInstallError(
        "VALIDATION_FAILED",
        `Release asset '${asset.name}' is not a valid Checkstack plugin tarball: ${extractErrorMessage(error)}`,
      );
    }
    return { tarball: buf, packageJson };
  }

  async installFromArtifact(input: {
    tarball: Uint8Array;
    pluginName: string;
    allowInstallScripts?: boolean;
  }): Promise<InstalledArtifact> {
    return installFromArtifact({ ...input, runtimeDir: this.runtimeDir });
  }
}
