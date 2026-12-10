import { z } from "zod";

const PackageJsonSchema = z.object({
  name: z.string(),
  private: z.boolean().optional(),
  scripts: z.record(z.string(), z.string()).optional(),
});

/**
 * The packages the release validates with `plugin-pack --validate-only`
 * before publishing: exactly those with a `pack` script (see
 * `validatePluginPackageMetadata` in scripts/publish-packages.ts).
 */
export function isValidatedOnPublish({
  packageJson,
}: {
  packageJson: unknown;
}): { name: string } | undefined {
  const parsed = PackageJsonSchema.safeParse(packageJson);
  if (!parsed.success || parsed.data.private) return undefined;
  return parsed.data.scripts?.pack ? { name: parsed.data.name } : undefined;
}
