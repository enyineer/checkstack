import { countLabel } from "@checkstack/common";

/** The delete-group confirmation: says what happens to the group's systems. */
export function groupDeleteDescription({
  name,
  systemCount,
}: {
  name: string | undefined;
  systemCount: number;
}): string {
  const effect =
    systemCount === 0
      ? ""
      : ` Its ${countLabel({ count: systemCount, singular: "system" })} ${systemCount === 1 ? "stays, it just leaves" : "stay, they just leave"} this group.`;
  return `Delete "${name ?? "this group"}"?${effect} This cannot be undone.`;
}
