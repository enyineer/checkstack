import type { StatusOrNeutral } from "@checkstack/common";

/**
 * Flex `order` classes for the per-system state badges
 * (`SystemStateBadgesSlot`). Every render site wraps the fillers in one flex
 * row, so giving each badge an order class by its status kind keeps the most
 * urgent signal leftmost regardless of plugin registration order:
 * down, degraded, maintenance, no data, neutral, paused, up.
 */
const ORDER_CLASS: Readonly<Record<StatusOrNeutral, string>> = {
  down: "order-1",
  degraded: "order-2",
  maintenance: "order-3",
  nodata: "order-4",
  neutral: "order-5",
  paused: "order-6",
  up: "order-7",
};

export function systemBadgeOrderClass({
  status,
}: {
  status: StatusOrNeutral;
}): string {
  return ORDER_CLASS[status];
}
