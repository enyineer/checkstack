import type { EscalationPolicy, OnCallUser } from "@checkstack/oncall-common";

/** The distinct user ids of every `person` target in a policy. */
export function personTargetIds({
  policy,
}: {
  policy: Pick<EscalationPolicy, "levels">;
}): string[] {
  const ids = new Set<string>();
  for (const level of policy.levels) {
    for (const target of level.targets) {
      if (target.kind === "user") ids.add(target.id);
    }
  }
  return [...ids];
}

/**
 * Name every person a policy reaches. A deleted user keeps an entry with a
 * null name so the editor can say "Unknown person" instead of showing an id.
 */
export async function resolvePolicyPeople({
  policy,
  userNames,
}: {
  policy: Pick<EscalationPolicy, "levels">;
  userNames: (args: { ids: string[] }) => Promise<Map<string, string | null>>;
}): Promise<OnCallUser[]> {
  const ids = personTargetIds({ policy });
  if (ids.length === 0) return [];
  const names = await userNames({ ids });
  return ids.map((id) => ({ userId: id, name: names.get(id) ?? null }));
}
