import type { FollowImportance } from "@checkstack/notification-common";

/** The importance floors a person can pick, for a follow and for a channel. */
export const IMPORTANCE_OPTIONS: Array<{ value: FollowImportance; label: string }> = [
  { value: "info", label: "All" },
  { value: "warning", label: "Warnings and critical" },
  { value: "critical", label: "Critical" },
];
