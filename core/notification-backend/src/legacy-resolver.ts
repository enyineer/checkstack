/**
 * Substitute `{resourceKey}` in a stored legacy template to get the
 * actual legacy groupId to seed from.
 */
export function makeLegacyResolver(
  template: string,
): (resourceKey: string) => string {
  return (resourceKey: string) =>
    template.replaceAll("{resourceKey}", resourceKey);
}
