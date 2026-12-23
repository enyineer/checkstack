import { useMemo, useState } from "react";
import { Link } from "react-router";
import { Bell, BellOff, BellRing, ChevronDown } from "lucide-react";
import {
  Button,
  Checkbox,
  Popover,
  PopoverContent,
  PopoverTrigger,
  SegmentedControl,
  Tooltip,
  cn,
  Label,
  linkClass,
} from "@checkstack/ui";
import { accessApiRef, readyData, useApi, usePluginClient } from "@checkstack/frontend-api";
import { resolveRoute } from "@checkstack/common";
import {
  FOLLOW_EVERYTHING,
  NotificationApi,
  followButtonStatus,
  notificationRoutes,
  type AlertType,
  type AnyNotificationTarget,
  type FollowImportance,
  type FollowRef,
  type FollowSetting,
  type FollowSubject,
} from "@checkstack/notification-common";
import { useFollowState } from "./FollowStates";
import { FollowEnvironmentsSection } from "./FollowEnvironmentsSection";
import { TeamFollowSection } from "./TeamFollowSection";
import { NoChannelHint } from "./NoChannelHint";
import type { FollowEnvironmentOption } from "./followEnvironments.logic";
import { useFollowDetails } from "./followDetails";
import {
  alertTypeOn,
  type AlertTypeEntry,
  followButtonLabel,
  followViaPhrase,
  followMenuAction,
  followStatusLine,
  followEverythingSetting,
  muteSetting,
  toggleAlertType,
  withImportance,
} from "./followMenu.logic";

/**
 * The one control for "tell me about this". Put it wherever a followable
 * thing is shown: a system row, a group header, an incident page, a
 * satellite, or a list page ("Follow incidents" follows everything for one
 * alert type).
 *
 * ```tsx
 * <FollowButton target={catalogSystemTarget} resourceKey={system.id} label={system.name} compact />
 * <FollowButton target={incidentTarget} resourceKey={incident.id} label={incident.title}
 *   parents={incident.systemIds.map((id) => followRef(catalogSystemTarget, id))} />
 * <FollowButton everything alertType={incidentAlertType} />
 * ```
 *
 * Rows rendering many buttons wrap the list in `FollowStatesProvider`.
 */
export type FollowButtonProps =
  | {
      /** The target definition (only its id is read). */
      target: Pick<AnyNotificationTarget, "targetTypeId">;
      resourceKey: string;
      /** The resource's name, for the menu title and your follow list. */
      label: string;
      /** What it belongs to, when that is not a stored edge (an incident's systems). */
      parents?: readonly FollowRef[];
      /**
       * The resource's environments. When given, the menu lets the user
       * narrow their follow to some of them; omit for resources without
       * environments (the picker is hidden).
       */
      environments?: readonly FollowEnvironmentOption[];
      /** Icon only, for table rows and headers. */
      compact?: boolean;
      className?: string;
    }
  | {
      everything: true;
      /** Follow this alert type everywhere ("Follow incidents"). */
      alertType?: AlertType;
      /** Every environment of the instance, to narrow "everything" to some. */
      environments?: readonly FollowEnvironmentOption[];
      compact?: boolean;
      className?: string;
    };

const IMPORTANCE_OPTIONS: Array<{ value: FollowImportance; label: string }> = [
  { value: "info", label: "Everything" },
  { value: "warning", label: "Warnings+" },
  { value: "critical", label: "Critical" },
];

export function FollowButton(props: FollowButtonProps) {
  const accessApi = useApi(accessApiRef);
  const { isAuthenticated } = accessApi.useIsAuthenticated();
  if (!isAuthenticated) return null;
  return <FollowButtonInner {...props} />;
}

function FollowButtonInner(props: FollowButtonProps) {
  const client = usePluginClient(NotificationApi);
  const [open, setOpen] = useState(false);
  const [expanded, setExpanded] = useState<string>();

  const isEverything = "everything" in props;
  const subject: FollowSubject = isEverything
    ? FOLLOW_EVERYTHING
    : {
        targetTypeId: props.target.targetTypeId,
        resourceKey: props.resourceKey,
        ...(props.parents ? { parents: [...props.parents] } : {}),
      };
  const label = isEverything ? "everything" : props.label;
  const presetAlertType = isEverything ? props.alertType : undefined;

  const { state, loading } = useFollowState(subject);
  // Labels only: unreadable alert types show their raw id.
  const alertTypes = readyData(
    client.listAlertTypes.useGatedQuery(undefined, { staleTime: 5 * 60_000 }),
  );
  const titleOf = useMemo(
    () => new Map((alertTypes ?? []).map((t) => [t.alertTypeId, t.title])),
    [alertTypes],
  );
  const details = useFollowDetails(subject.targetTypeId);

  const setFollow = client.setFollow.useMutation({
    toast: { fail: "Could not update what you follow" },
  });
  const unfollow = client.unfollow.useMutation({
    toast: { fail: "Could not update what you follow" },
  });
  const pending = setFollow.isPending || unfollow.isPending;

  const store = (setting: FollowSetting | null) => {
    if (setting === null) {
      unfollow.mutate({ targetTypeId: subject.targetTypeId, resourceKey: subject.resourceKey });
    } else {
      setFollow.mutate({
        targetTypeId: subject.targetTypeId,
        resourceKey: subject.resourceKey,
        setting,
        ...(isEverything ? {} : { label }),
      });
    }
  };

  const direct = state?.direct ?? null;
  const applicable = (state?.alertTypes ?? []).map((t) => t.alertTypeId);
  const status = state ? followButtonStatus({ state }) : { kind: "off" as const };

  // A list page's button is about one alert type on "everything".
  const presetEntry = presetAlertType
    ? state?.alertTypes.find((t) => t.alertTypeId === presetAlertType.alertTypeId)
    : undefined;
  const presetOn = presetAlertType
    ? alertTypeOn({ state, alertTypeId: presetAlertType.alertTypeId })
    : false;
  const kind = presetAlertType ? (presetOn ? "following" : "off") : status.kind;
  const text = followButtonLabel({
    kind,
    viaLabel: status.kind === "inherited" ? status.via.label : undefined,
    alertTypeTitle: presetAlertType?.display.title,
  });

  const toggle = ({ entry, on }: { entry: AlertTypeEntry; on: boolean }) => {
    const result = toggleAlertType({ direct, entry, on, applicable });
    if (result.kind === "set") store(result.setting);
  };

  const primaryClick = () => {
    if (presetAlertType) {
      toggle({
        entry: presetEntry ?? { alertTypeId: presetAlertType.alertTypeId, state: "off" },
        on: !presetOn,
      });
      return;
    }
    if (kind === "off" || kind === "inherited") {
      store(followEverythingSetting());
      // Show what following now means (and, without a connected channel,
      // that it only reaches the bell) instead of switching silently.
      setOpen(true);
      return;
    }
    setOpen(true);
  };

  const statusLine = followStatusLine({ status, direct });
  const action = followMenuAction({ status, direct, isEverything });
  const runAction = () =>
    store(
      action.kind === "follow"
        ? followEverythingSetting()
        : action.kind === "mute"
          ? muteSetting()
          : null,
    );

  const menu = (
    <PopoverContent
      className="flex max-h-[min(32rem,var(--radix-popover-content-available-height))] w-80 flex-col overflow-hidden p-0"
      align="end"
      collisionPadding={12}
    >
      <div className="flex items-start gap-3 border-b border-border px-4 py-3">
        <FollowGlyph kind={kind} className="mt-0.5" />
        <div className="min-w-0 flex-1">
          <p className="truncate text-sm font-medium">
            {isEverything ? "Everything" : label}
          </p>
          <p className="mt-0.5 text-xs text-muted-foreground">{statusLine}</p>
        </div>
      </div>

      <div className="flex items-center gap-3 border-b border-border px-4 py-2.5">
        <Button
          size="sm"
          variant={action.kind === "follow" ? "primary" : "secondary"}
          disabled={pending}
          onClick={runAction}
        >
          {action.kind === "follow" ? (
            <BellRing className="size-3.5" aria-hidden />
          ) : action.kind === "mute" ? (
            <BellOff className="size-3.5" aria-hidden />
          ) : null}
          {action.label}
        </Button>
        {action.hint && <p className="text-xs text-muted-foreground">{action.hint}</p>}
      </div>

      {(kind === "following" || kind === "inherited") && (
        <NoChannelHint onNavigate={() => setOpen(false)} />
      )}

      <div className="min-h-0 flex-1 overflow-y-auto">
        {(state?.alertTypes.length ?? 0) > 0 && (
          <div className="px-4 py-3">
            <p className="mb-1.5 text-xs font-medium text-muted-foreground">Notify me about</p>
            <ul className="-mx-2">
              {state?.alertTypes.map((t) => {
                const Details = details.get(t.alertTypeId);
                const on = t.state === "following";
                const locked = toggleAlertType({ direct, entry: t, on: !on, applicable });
                const reason = locked.kind === "locked" ? locked.reason : undefined;
                const showDetails = Details && on && !isEverything && expanded === t.alertTypeId;
                return (
                  <li key={t.alertTypeId} className="rounded px-2 hover:bg-hover">
                    <div className="flex min-h-8 items-center gap-2 text-sm">
                      <Label className="font-normal leading-normal flex min-w-0 flex-1 items-center gap-2" title={reason}>
                        <Checkbox
                          checked={on}
                          disabled={pending || reason !== undefined}
                          onCheckedChange={(checked: boolean) => toggle({ entry: t, on: checked })}
                        />
                        <span className="truncate">{titleOf.get(t.alertTypeId) ?? "Unknown alert type"}</span>
                      </Label>
                      {t.via && (
                        <span className="max-w-28 shrink-0 truncate text-xs text-muted-foreground">
                          {t.state === "muted" ? "muted at" : "via"} {followViaPhrase({ label: t.via.label })}
                        </span>
                      )}
                      {Details && on && !isEverything && (
                        <Button
                          size="sm"
                          variant="ghost"
                          className="h-6 shrink-0 px-1.5 text-xs"
                          aria-expanded={showDetails}
                          aria-label={`Choose what about ${titleOf.get(t.alertTypeId) ?? "Unknown alert type"}`}
                          onClick={() =>
                            setExpanded(expanded === t.alertTypeId ? undefined : t.alertTypeId)
                          }
                        >
                          Choose
                          <ChevronDown
                            className={cn("size-3", showDetails && "rotate-180")}
                            aria-hidden
                          />
                        </Button>
                      )}
                    </div>
                    {reason && <p className="pb-1.5 pl-6 text-xs text-muted-foreground">{reason}</p>}
                    {showDetails && (
                      // A plugin's panel can list many items (anomaly fields):
                      // it scrolls in its own box so the menu keeps its size.
                      <div className="mb-2 ml-6 max-h-48 overflow-y-auto rounded border border-border bg-card p-2">
                        <Details resourceKey={subject.resourceKey} />
                      </div>
                    )}
                  </li>
                );
              })}
            </ul>
          </div>
        )}

        {direct && (props.environments?.length ?? 0) > 0 && (
          <FollowEnvironmentsSection
            subject={subject}
            direct={direct}
            environments={props.environments ?? []}
            open={open}
            disabled={pending}
            onChange={store}
          />
        )}

        {direct?.mode === "follow" && (
          <div className="border-t border-border px-4 py-3">
            <p className="mb-1.5 text-xs font-medium text-muted-foreground">Only when at least</p>
            <SegmentedControl
              value={direct.minImportance}
              options={IMPORTANCE_OPTIONS}
              onValueChange={(minImportance: FollowImportance) =>
                store(withImportance({ direct, minImportance }))
              }
              size="sm"
              ariaLabel="Minimum importance"
            />
          </div>
        )}

        {/* Teams never follow "everything": only what they can read. */}
        {!isEverything && <TeamFollowSection subject={subject} label={label} />}
      </div>

      <div className="border-t border-border px-4 py-2">
        <Link
          to={resolveRoute(notificationRoutes.routes.subscriptions)}
          className={cn(linkClass, "text-xs")}
          onClick={() => setOpen(false)}
        >
          Everything you follow
        </Link>
      </div>
    </PopoverContent>
  );

  const ariaLabel = isEverything ? text : `${text}: ${label}`;

  if (props.compact) {
    return (
      <Popover open={open} onOpenChange={setOpen}>
        <Tooltip content={ariaLabel}>
          <PopoverTrigger asChild>
            <Button
              size="icon"
              variant="ghost"
              aria-label={ariaLabel}
              disabled={loading}
              className={cn("size-7", props.className)}
              data-follow-state={kind}
            >
              <FollowGlyph kind={kind} />
            </Button>
          </PopoverTrigger>
        </Tooltip>
        {menu}
      </Popover>
    );
  }

  return (
    <Popover open={open} onOpenChange={setOpen}>
      <div className={cn("inline-flex", props.className)} data-follow-state={kind}>
        {/* Default size: page-header actions share one 32px height. The not-yet-
            followed state is outlined, so the page's create action stays the
            one filled button. */}
        <Button
          variant="secondary"
          className="rounded-r-none"
          disabled={loading || pending}
          onClick={primaryClick}
          aria-label={ariaLabel}
        >
          <FollowGlyph kind={kind} size="sm" />
          <span className="max-w-48 truncate">{text}</span>
        </Button>
        <PopoverTrigger asChild>
          <Button
            variant="secondary"
            className="rounded-l-none border-l border-l-border px-1.5"
            aria-label={`Follow settings: ${label}`}
            disabled={loading}
          >
            <ChevronDown className="size-3.5" aria-hidden />
          </Button>
        </PopoverTrigger>
      </div>
      {menu}
    </Popover>
  );
}

/**
 * The bell for each follow state, distinguishable at a glance: following is a
 * filled bell in the neutral ink colour (a blue bell next to grey row
 * actions read as a link), covered-by-a-parent an outlined ringing bell, muted a struck-through bell, off a faint outline.
 */
function FollowGlyph({
  kind,
  size = "md",
  className,
}: {
  kind: "following" | "inherited" | "muted" | "off";
  size?: "sm" | "md";
  className?: string;
}) {
  const sizeClass = size === "sm" ? "size-3.5" : "size-4";
  if (kind === "following") {
    return <Bell className={cn(sizeClass, "fill-current text-foreground", className)} aria-hidden />;
  }
  if (kind === "inherited") {
    return <BellRing className={cn(sizeClass, "text-foreground", className)} aria-hidden />;
  }
  if (kind === "muted") {
    return <BellOff className={cn(sizeClass, "text-muted-foreground", className)} aria-hidden />;
  }
  return (
    <Bell
      className={cn(sizeClass, "text-muted-foreground/60", className)}
      aria-hidden
    />
  );
}
