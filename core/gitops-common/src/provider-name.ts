/**
 * The name a GitOps provider is shown under: the `displayName` its type-specific
 * config carries (for example the Backstage import provider's "Acme Backstage"),
 * else the target (repository, owner/name or catalog URL). The target is the
 * secondary line, so a provider is read by its name and still identified by
 * where it syncs from.
 */
export function providerDisplayName({
  config,
  target,
}: {
  config?: Record<string, unknown> | null;
  target: string;
}): { name: string; secondary: string | undefined } {
  const raw = config === undefined || config === null ? undefined : config["displayName"];
  const name = typeof raw === "string" ? raw.trim() : "";
  if (name === "" || name === target) return { name: target, secondary: undefined };
  return { name, secondary: target };
}
