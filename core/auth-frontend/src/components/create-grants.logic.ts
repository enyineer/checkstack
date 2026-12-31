/** The kinds whose switch differs from what is stored, as the calls to send. */
export function createGrantChanges({
  stored,
  allowed,
}: {
  stored: readonly string[];
  allowed: ReadonlySet<string>;
}): Array<{ objectType: string; allowed: boolean }> {
  return [
    ...stored.filter((type) => !allowed.has(type)).map((objectType) => ({ objectType, allowed: false })),
    ...[...allowed]
      .filter((type) => !stored.includes(type))
      .map((objectType) => ({ objectType, allowed: true })),
  ];
}
