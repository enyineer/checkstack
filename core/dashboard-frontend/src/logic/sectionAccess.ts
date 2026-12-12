/**
 * How a home section treats the visitor's access to its data.
 *
 * - `checking`: the verdict is still loading; render the section's skeleton.
 * - `hidden`: the visitor may not see the data (e.g. an anonymous visitor
 *   without the rule). Render NOTHING, not even the header: an empty section
 *   reads as broken, and the dashboard grid collapses a widget that renders
 *   nothing.
 * - `shown`: render the section, including its own empty state when there is
 *   simply no data yet.
 */
export type SectionAccess = "checking" | "hidden" | "shown";

export function sectionAccess({
  allowed,
  loading,
}: {
  allowed: boolean;
  loading: boolean;
}): SectionAccess {
  if (loading) return "checking";
  return allowed ? "shown" : "hidden";
}
