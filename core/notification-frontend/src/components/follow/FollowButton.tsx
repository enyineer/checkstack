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
  standaloneLinkClass,
} from "@checkstack/ui";
import { accessApiRef, readyData, useApi, usePluginClient } from "@checkstack/frontend-api";
import { resolveRoute, resolveText } from "@checkstack/common";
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
import { ScrollHint } from "./ScrollHint";
import type { FollowEnvironmentOption } from "./followEnvironments.logic";
import { useFollowDetails } from "./followDetails";
import {
  alertTypeOn,
  type AlertTypeEntry,
  alertTypeReason,
  followButtonLabel,
  followMenuAction,
  followMenuTitle,
  followStatusLine,
  followEverythingSetting,
  muteSetting,
  showsFollowSettings,
  type FollowMenuStatus,
  type FollowScope,
  type NamedAlertType,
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
      target: Pick<AnyNotificationTarget, "id">;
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
  { value: "info", label: "All" },
  { value: "warning", label: "Warnings and critical" },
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
        targetTypeId: props.target.id,
        resourceKey: props.resourceKey,
        ...(props.parents ? { parents: [...props.parents] } : {}),
      };
  const presetAlertType = isEverything ? props.alertType : undefined;
  const everythingScope: FollowScope = presetAlertType
    ? {
        kind: "all",
        things: presetAlertType.things
          ? resolveText(presetAlertType.things)
          : resolveText(presetAlertType.label).toLowerCase(),
      }
    : { kind: "everything" };
  const scope: FollowScope = isEverything
    ? everythingScope
    : { kind: "one", label: props.label };
  const title = followMenuTitle({ scope });

  const { state, loading } = useFollowState(subject);
  // Names only: the menu works without them.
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
        ...(scope.kind === "one" ? { label: scope.label } : {}),
      });
    }
  };

  const direct = state?.direct ?? null;
  const applicable = (state?.alertTypes ?? []).map((t) => t.alertTypeId);

  // A list page's button is about one alert type on "everything".
  const presetEntry = presetAlertType
    ? state?.alertTypes.find((t) => t.alertTypeId === presetAlertType.id)
    : undefined;
  const presetOn = presetAlertType
    ? alertTypeOn({ state, alertTypeId: presetAlertType.id })
    : false;
  const status: FollowMenuStatus = presetAlertType
    ? { kind: presetOn ? "following" : "off" }
    : state
      ? followButtonStatus({ state })
      : { kind: "off" };
  const { kind } = status;
  const text = followButtonLabel({ kind, scope });
  const named: NamedAlertType[] = (state?.alertTypes ?? []).map((t) => ({
    ...t,
    title: titleOf.get(t.alertTypeId) ?? "Other alerts",
  }));
  // A list page's menu is about its own alerts, not about every kind there is.
  const listed = presetAlertType
    ? named.filter((t) => t.alertTypeId === presetAlertType.id)
    : named;

  const toggle = ({ entry, on }: { entry: AlertTypeEntry; on: boolean }) => {
    const result = toggleAlertType({ direct, entry, on, applicable });
    if (result.kind === "set") store(result.setting);
  };

  const togglePreset = (alertType: AlertType) =>
    toggle({
      entry: presetEntry ?? { alertTypeId: alertType.id, state: "off" },
      on: !presetOn,
    });

  const primaryClick = () => {
    if (presetAlertType) {
      togglePreset(presetAlertType);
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

  const statusLine = followStatusLine({ status, direct, scope, alertTypes: named });
  const action = followMenuAction({ status, direct, scope });
  const ownSettings = showsFollowSettings({ scope, direct, alertTypeId: presetAlertType?.id });
  const runAction = () => {
    // Only this page's alerts: removing the stored follow would also turn off
    // every other kind of alert.
    if (presetAlertType) {
      togglePreset(presetAlertType);
      return;
    }
    store(
      action.kind === "follow"
        ? followEverythingSetting()
        : action.kind === "mute"
          ? muteSetting()
          : null,
    );
  };

  const menu = (
    <PopoverContent
      className="flex max-h-[min(32rem,var(--radix-popover-content-available-height))] w-[min(20rem,calc(100vw-1.5rem))] flex-col overflow-hidden p-0"
      align="end"
      collisionPadding={12}
    >
      <div className="flex items-start gap-3 border-b border-border px-4 py-3">
        <FollowGlyph kind={kind} className="mt-0.5" />
        <div className="min-w-0 flex-1">
          <p className="text-sm font-medium [overflow-wrap:anywhere]">{title}</p>
          <p className="mt-0.5 text-xs text-muted-foreground [overflow-wrap:anywhere]">
            {statusLine}
          </p>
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
        {action.hint && (
          <p className="min-w-0 text-xs text-muted-foreground [overflow-wrap:anywhere]">
            {action.hint}
          </p>
        )}
      </div>

      {(kind === "following" || kind === "inherited") && (
        <NoChannelHint onNavigate={() => setOpen(false)} />
      )}

      <ScrollHint>
        {listed.length > 0 && (
          <div className="px-4 py-3">
            <p className="mb-1.5 text-xs font-medium text-muted-foreground">Notify me about</p>
            <ul className="-mx-2">
              {listed.map((t) => {
                const Details = details.get(t.alertTypeId);
                const on = t.state === "following";
                const locked = toggleAlertType({ direct, entry: t, on: !on, applicable });
                const lockReason = locked.kind === "locked" ? locked.reason : undefined;
                const reason = lockReason ?? alertTypeReason({ entry: t, status, alertTypes: named });
                const showDetails = Details && on && !isEverything && expanded === t.alertTypeId;
                return (
                  <li key={t.alertTypeId} className="rounded px-2 hover:bg-hover">
                    <div className="flex min-h-8 items-center gap-2 text-sm">
                      <Label className="font-normal leading-normal flex min-w-0 flex-1 items-center gap-2">
                        <Checkbox
                          checked={on}
                          disabled={pending || lockReason !== undefined}
                          onCheckedChange={(checked: boolean) => toggle({ entry: t, on: checked })}
                        />
                        <span className="min-w-0 [overflow-wrap:anywhere]">{t.title}</span>
                      </Label>
                      {Details && on && !isEverything && (
                        <Button
                          size="sm"
                          variant="ghost"
                          className="h-6 shrink-0 px-1.5 text-xs"
                          aria-expanded={showDetails}
                          aria-label={`Choose what about ${t.title}`}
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
                    {reason && <p className="pb-1.5 pl-6 text-xs text-muted-foreground [overflow-wrap:anywhere]">{reason}</p>}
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

        {direct && ownSettings && (props.environments?.length ?? 0) > 0 && (
          <FollowEnvironmentsSection
            subject={subject}
            direct={direct}
            environments={props.environments ?? []}
            open={open}
            disabled={pending}
            onChange={store}
          />
        )}

        {direct && ownSettings && (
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
        {scope.kind === "one" && <TeamFollowSection subject={subject} label={scope.label} />}
      </ScrollHint>

      <div className="border-t border-border px-4 py-2">
        <Link
          to={resolveRoute(notificationRoutes.routes.subscriptions)}
          className={cn(standaloneLinkClass, "text-xs")}
          onClick={() => setOpen(false)}
        >
          All my notification settings
        </Link>
      </div>
    </PopoverContent>
  );

  const ariaLabel = scope.kind === "one" ? `${text}: ${scope.label}` : text;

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
          <span>{text}</span>
        </Button>
        <PopoverTrigger asChild>
          <Button
            variant="secondary"
            className="rounded-l-none border-l border-l-border px-1.5"
            aria-label={`Follow settings: ${title}`}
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
 * filled bell in the neutral ink color (a blue bell next to gray row
 * actions read as a link), covered by something else you follow an outlined ringing bell, muted a struck-through bell, off a faint outline.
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
