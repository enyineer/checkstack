import { Link } from "react-router";
import { resolveRoute } from "@checkstack/common";
import { notificationRoutes } from "@checkstack/notification-common";
import { Button, DynamicIcon, FormError, StatusBadge } from "@checkstack/ui";
import { channelRows, type DeliveryStrategy } from "./deliveryChannels.logic";

/**
 * The delivery channels as a compact list: one row per installed strategy with
 * its icon, name, one-line description, whether it works, and a link to its setup
 * page (`Set up` while required settings are missing, otherwise `Edit`). No
 * settings are edited here.
 */
export function DeliveryChannelList({
  strategies,
}: {
  strategies: readonly DeliveryStrategy[];
}) {
  const rows = channelRows({ strategies });
  return (
    <ul className="divide-y divide-border rounded-lg border border-border bg-card">
      {rows.map((row) => {
        const href = resolveRoute(notificationRoutes.routes.channelSetup, {
          strategyId: row.strategyId,
        });
        return (
          <li
            key={row.strategyId}
            className="flex flex-wrap items-center gap-x-3 gap-y-2 p-3"
          >
            {row.icon && (
              <DynamicIcon
                name={row.icon}
                className="size-5 shrink-0 text-muted-foreground"
              />
            )}
            <div className="min-w-0 flex-1 basis-48">
              <p className="font-medium">{row.name}</p>
              <p className="text-sm text-muted-foreground">{row.description}</p>
              {row.reason && (
                <FormError live={false} className="mt-1 [overflow-wrap:anywhere]">
                  Last delivery: {row.reason}
                </FormError>
              )}
            </div>
            <div className="flex shrink-0 items-center gap-3">
              <StatusBadge
                size="sm"
                status={row.badge.status}
                label={row.badge.label}
              />
              <Button
                asChild
                size="sm"
                variant="secondary"
                className="min-h-9"
              >
                <Link to={href} aria-label={`${row.actionLabel} ${row.name}`}>
                  {row.actionLabel}
                </Link>
              </Button>
            </div>
          </li>
        );
      })}
    </ul>
  );
}
