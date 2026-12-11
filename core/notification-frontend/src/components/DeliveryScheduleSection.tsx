import { useMemo } from "react";
import {
  Alert,
  Button,
  Card,
  Label,
  LoadingSpinner,
  QueryErrorState,
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
  SettingsSection,
  TimeOfDayInput,
  Toggle,
  useEditorForm,
} from "@checkstack/ui";
import { usePluginClient } from "@checkstack/frontend-api";
import {
  NotificationApi,
  type ChannelSchedule,
  type DeliveryMode,
  type DeliverySchedule,
} from "@checkstack/notification-common";
import {
  browserTimeZone,
  describeChannelMode,
  describeQuietWindow,
  diffDraft,
  listTimeZones,
  MODE_LABEL,
  toDraft,
  validateDraft,
  type ScheduleDraft,
} from "./deliverySchedule.logic";

/** Placeholder until the saved schedule seeds the draft (`isSeeded` gates it). */
const EMPTY_QUIET_HOURS: ScheduleDraft["quietHours"] = {
  enabled: false,
  timeZone: "UTC",
  start: "22:00",
  end: "07:00",
  criticalBypass: true,
};

const MODES: DeliveryMode[] = ["instant", "hourly", "daily"];

/**
 * Settings > Personal > Notifications > Delivery schedule: quiet hours (held
 * notifications arrive as ONE digest when the window ends) and, per external
 * channel, instant delivery or an hourly / daily digest.
 */
export function DeliveryScheduleSection() {
  const client = usePluginClient(NotificationApi);
  // Seeded once (the loader never serves a stale cache); background refetches
  // do not reset what the user is editing.
  const editor = useEditorForm<DeliverySchedule, ScheduleDraft>({
    useLoader: (options) =>
      client.getMyDeliverySchedule.useGatedQuery({}, options),
    toForm: (schedule) => toDraft({ schedule }),
    initial: { quietHours: EMPTY_QUIET_HOURS, channels: {} },
  });
  const { data: saved, isLoading, setForm: setDraft } = editor;
  const draft = editor.isSeeded ? editor.form : undefined;

  const save = client.setMyDeliverySchedule.useMutation({
    toast: { ok: "Delivery schedule saved", fail: "Could not save the delivery schedule" },
  });

  const zones = useMemo(
    () => listTimeZones({ include: draft?.quietHours.timeZone }),
    [draft?.quietHours.timeZone],
  );

  if (editor.isError) {
    return (
      <SettingsSection
        id="schedule"
        title="Delivery schedule"
        description="Quiet hours and digests for your external channels."
      >
        <QueryErrorState
          error={editor.error}
          resource="your delivery schedule"
          onRetry={() => editor.refetch()}
        />
      </SettingsSection>
    );
  }

  if (isLoading || !saved || !draft) {
    return (
      <SettingsSection
        id="schedule"
        title="Delivery schedule"
        description="Quiet hours and digests for your external channels."
      >
        <LoadingSpinner />
      </SettingsSection>
    );
  }

  const problem = validateDraft({ draft });
  const diff = diffDraft({ saved, draft });
  const { quietHours } = draft;
  const setQuiet = (patch: Partial<typeof quietHours>) =>
    setDraft({ ...draft, quietHours: { ...quietHours, ...patch } });
  const setChannel = (strategyId: string, patch: Partial<ChannelSchedule>) => {
    const current = draft.channels[strategyId];
    if (!current) return;
    setDraft({
      ...draft,
      channels: { ...draft.channels, [strategyId]: { ...current, ...patch } },
    });
  };

  return (
    <SettingsSection
      id="schedule"
      title="Delivery schedule"
      description="Hold notifications on your external channels and get one summary instead. Your in-app inbox always shows everything right away."
    >
      <div className="space-y-4">
        <Card className="space-y-4 bg-card p-[var(--d-pad)]">
          <div className="flex items-center justify-between gap-4">
            <div>
              <Label htmlFor="quiet-hours-enabled">Quiet hours</Label>
              <p className="text-xs text-muted-foreground">
                {describeQuietWindow({ quietHours })}
              </p>
            </div>
            <Toggle
              id="quiet-hours-enabled"
              checked={quietHours.enabled}
              onCheckedChange={(enabled) => {
                // First time on: default the zone to the browser's.
                setQuiet({
                  enabled,
                  ...(enabled && quietHours.timeZone === "UTC"
                    ? { timeZone: browserTimeZone() }
                    : {}),
                });
              }}
            />
          </div>

          {quietHours.enabled && (
            <div className="grid gap-4 sm:grid-cols-2">
              <div className="space-y-1.5">
                <Label>From</Label>
                <TimeOfDayInput
                  value={quietHours.start}
                  onChange={(start) => {
                    if (start) setQuiet({ start });
                  }}
                />
              </div>
              <div className="space-y-1.5">
                <Label>Until</Label>
                <TimeOfDayInput
                  value={quietHours.end}
                  onChange={(end) => {
                    if (end) setQuiet({ end });
                  }}
                />
              </div>
              <div className="space-y-1.5 sm:col-span-2">
                <Label>Time zone</Label>
                <Select
                  value={quietHours.timeZone}
                  onValueChange={(timeZone) => {
                    setQuiet({ timeZone });
                  }}
                >
                  <SelectTrigger>
                    <SelectValue />
                  </SelectTrigger>
                  <SelectContent className="max-h-72">
                    {zones.map((zone) => (
                      <SelectItem key={zone} value={zone}>
                        {zone}
                      </SelectItem>
                    ))}
                  </SelectContent>
                </Select>
              </div>
              <div className="flex items-center justify-between gap-4 sm:col-span-2">
                <div>
                  <Label htmlFor="critical-bypass">
                    Always deliver critical notifications
                  </Label>
                  <p className="text-xs text-muted-foreground">
                    Critical notifications skip quiet hours and digests. Turn
                    this off to hold them too.
                  </p>
                </div>
                <Toggle
                  id="critical-bypass"
                  checked={quietHours.criticalBypass}
                  onCheckedChange={(criticalBypass) => {
                    setQuiet({ criticalBypass });
                  }}
                />
              </div>
            </div>
          )}
        </Card>

        {saved.channels.length === 0 ? (
          <p className="text-sm text-muted-foreground">
            No external channels are enabled yet, so there is nothing to
            schedule.
          </p>
        ) : (
          <div className="space-y-3">
            {saved.channels.map((info) => {
              const channel = draft.channels[info.strategyId];
              if (!channel) return;
              return (
                <Card
                  key={info.strategyId}
                  className="space-y-3 bg-card p-[var(--d-pad)]"
                >
                  <div className="flex flex-wrap items-center justify-between gap-3">
                    <div>
                      <p className="font-medium">{info.displayName}</p>
                      <p className="text-xs text-muted-foreground">
                        {describeChannelMode({ channel })}
                      </p>
                    </div>
                    <Select
                      value={channel.mode}
                      onValueChange={(mode) => {
                        setChannel(info.strategyId, {
                          mode: mode as DeliveryMode,
                        });
                      }}
                    >
                      <SelectTrigger className="w-44">
                        <SelectValue />
                      </SelectTrigger>
                      <SelectContent>
                        {MODES.map((mode) => (
                          <SelectItem key={mode} value={mode}>
                            {MODE_LABEL[mode]}
                          </SelectItem>
                        ))}
                      </SelectContent>
                    </Select>
                  </div>

                  {channel.mode === "daily" && (
                    <div className="space-y-1.5">
                      <Label>Send the daily digest at</Label>
                      <TimeOfDayInput
                        value={channel.dailyAt}
                        onChange={(dailyAt) => {
                          if (dailyAt) setChannel(info.strategyId, { dailyAt });
                        }}
                      />
                      <p className="text-xs text-muted-foreground">
                        In your quiet-hours time zone ({quietHours.timeZone}).
                      </p>
                    </div>
                  )}

                  {channel.mode === "instant" && (
                    <div className="flex items-center justify-between gap-4">
                      <Label htmlFor={`respect-${info.strategyId}`}>
                        Hold during quiet hours
                      </Label>
                      <Toggle
                        id={`respect-${info.strategyId}`}
                        checked={channel.respectQuietHours}
                        onCheckedChange={(respectQuietHours) => {
                          setChannel(info.strategyId, { respectQuietHours });
                        }}
                      />
                    </div>
                  )}

                  {info.pendingCount > 0 && (
                    <p className="text-xs text-muted-foreground">
                      {info.pendingCount} notification
                      {info.pendingCount === 1 ? "" : "s"} waiting for the next
                      digest.
                    </p>
                  )}
                </Card>
              );
            })}
          </div>
        )}

        {problem && <Alert variant="error">{problem}</Alert>}
        <div className="flex items-center justify-end gap-2">
          <Button
            variant="secondary"
            disabled={!diff || save.isPending}
            onClick={() => {
              setDraft(toDraft({ schedule: saved }));
            }}
          >
            Reset
          </Button>
          <Button
            disabled={!diff || Boolean(problem) || save.isPending}
            onClick={() => {
              if (diff) save.mutate(diff);
            }}
          >
            {save.isPending ? "Saving..." : "Save schedule"}
          </Button>
        </div>
      </div>
    </SettingsSection>
  );
}
