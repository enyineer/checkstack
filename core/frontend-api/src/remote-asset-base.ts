/**
 * The asset base a federation remote is built with. Deliberately free of
 * imports: `federation.ts` runs inside a plugin's `vite.config.ts`, which Vite
 * loads through Node without bundling other packages, and `@checkstack/common`
 * ships TypeScript source Node cannot load from there.
 *
 * Must match `pluginAssetBase` in `@checkstack/common` (the backend serves and
 * parses this format); `remote-asset-base.test.ts` pins the two together.
 */
export function remoteAssetBase({
  packageName,
  version,
}: {
  packageName: string;
  version?: string;
}): string {
  const base = `/assets/plugins/${packageName}/`;
  return version ? `${base}@${encodeURIComponent(version)}/` : base;
}
