/**
 * The paths of the upgrade test and how they share a stack. No Docker or test
 * code here: the preflight guard (scripts/release-preflight-order.test.ts) reads
 * it too.
 */
export const PATHS = ["direct", "rolling", "candidate", "candidate-fresh", "new-satellite", "history"] as const;
export type PathName = (typeof PATHS)[number];

/**
 * A lane is one stack (Postgres, Redis, outside world) with its own seed. Lanes
 * run at the same time; the paths of one lane run one after another, each from a
 * snapshot of the same seed. Longest first.
 */
export const LANES: readonly (readonly PathName[])[] = [
  ["candidate"],
  ["direct"],
  ["rolling"],
  ["candidate-fresh"],
  ["new-satellite", "history"],
];

/** The lanes that run the chosen paths. */
export function lanesFor({ paths }: { paths: readonly PathName[] }): PathName[][] {
  return LANES.map((lane) => lane.filter((name) => paths.includes(name))).filter((lane) => lane.length > 0);
}

/** candidate-fresh starts on an empty database; every other path on 0.x data. */
export const needsOldSeed = ({ lane }: { lane: readonly PathName[] }): boolean =>
  lane.some((name) => name !== "candidate-fresh");
