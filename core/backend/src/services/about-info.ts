import { pluginPackageTypeSchema } from "@checkstack/common";
import { groupPackagesByFeature } from "@checkstack/pluginmanager-common";
import { z } from "zod";

const packageMetadataSchema = z.object({
  checkstack: z.object({ pluginId: z.string().optional() }),
});

/** A plugin as the About page names it. */
interface AboutPlugin {
  title: string;
  /** Absent when the plugin has no real version. */
  version?: string;
  /** An administrator installed it; otherwise it is part of the release. */
  installed: boolean;
}

/**
 * The answer of `GET /api/about`. It is grouped with the same helper as the
 * Plugins page, so both show the same name and version for the same plugin.
 */
export function aboutInfo({
  packages,
  titles,
  releaseVersion,
}: {
  packages: ReadonlyArray<{
    name: string;
    version: string | null;
    type: string;
    isUninstallable: boolean;
    metadata: unknown;
  }>;
  /** Titles by plugin id; an id as its own title means there is none. */
  titles: ReadonlyMap<string, string>;
  /**
   * The number of the GitHub release, the Docker image tag and the release
   * announcement. Baked in at version time.
   */
  releaseVersion: string;
}): { releaseVersion: string; plugins: AboutPlugin[] } {
  const features = groupPackagesByFeature({
    packages: packages.map(({ metadata, type, version, ...rest }) => ({
      ...rest,
      version: version ?? "",
      type: pluginPackageTypeSchema.safeParse(type).data ?? "backend",
      metadata: packageMetadataSchema.safeParse(metadata).data,
    })),
    titles: Object.fromEntries([...titles].filter(([id, title]) => id !== title)),
    releaseVersion,
  });
  return {
    releaseVersion,
    plugins: features.map(({ title, version, installedByYou }) => ({
      title,
      ...(version === undefined ? {} : { version }),
      installed: installedByYou,
    })),
  };
}
