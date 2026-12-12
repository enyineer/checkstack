/**
 * Path navigation utilities for the action tree.
 *
 * Action paths are serialized as strings like
 * `actions[1].choose[0].sequence[2]` and parsed back into structured
 * `ActionPath` arrays.
 */
import type { ActionPath } from "./types";

/**
 * Parse a path string emitted by `formatActionPath`.
 *
 *   "actions[1].choose[0].sequence[2]"
 *      → ["actions", 1, "choose", 0, "sequence", 2]
 */
export function parseActionPath(serialized: string): ActionPath {
  const segments: Array<string | number> = [];
  // Either a `word` (key segment) or `[42]` (index segment); the literal
  // `.` separators between them are intentionally ignored.
  const pattern = /([a-z_]+)|\[(\d+)\]/gi;
  let match: RegExpExecArray | null;
  while ((match = pattern.exec(serialized)) !== null) {
    if (match[1] !== undefined) {
      segments.push(match[1]);
    } else if (match[2] !== undefined) {
      segments.push(Number(match[2]));
    }
  }
  return segments;
}
