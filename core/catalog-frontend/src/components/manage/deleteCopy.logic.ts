import { countLabel } from "@checkstack/common";

/** What a group delete does to its systems: they stay. */
export function groupDeleteLoses({ systemCount }: { systemCount: number }): string {
  if (systemCount === 0) return "No system is in it.";
  return `Its ${countLabel({ count: systemCount, singular: "system" })} ${
    systemCount === 1 ? "stays, it just leaves" : "stay, they just leave"
  } this group.`;
}
