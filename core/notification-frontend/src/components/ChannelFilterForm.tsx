import { useState } from "react";
import {
  ChannelSendScopeSchema,
  FollowImportanceSchema,
  type ChannelFilter,
} from "@checkstack/notification-common";
import {
  FormRow,
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
  SettingsSaveBar,
  Toggle,
} from "@checkstack/ui";
import { sameChannelFilter } from "./channelFilter.logic";
import { IMPORTANCE_OPTIONS } from "./importanceOptions";

/** What one channel receives, as part of the channel's card. */
export function ChannelFilterForm({
  strategyId,
  filter,
  saving,
  onSave,
}: {
  strategyId: string;
  /** What the server applies now. */
  filter: ChannelFilter;
  saving?: boolean;
  onSave: (filter: ChannelFilter) => Promise<void>;
}) {
  // Unset until something is changed, so the server's value shows through.
  const [draft, setDraft] = useState<ChannelFilter>();
  const value = draft ?? filter;
  const change = (patch: Partial<ChannelFilter>) => setDraft({ ...value, ...patch });
  const recoveriesId = `channel-recoveries-${strategyId}`;
  const sendId = `channel-send-${strategyId}`;
  const importanceId = `channel-importance-${strategyId}`;

  const save = async () => {
    try {
      await onSave(value);
    } catch {
      // The page's mutation reports the failure; the choice stays.
    }
  };

  return (
    <div className="space-y-4">
      <div className="space-y-4">
        <FormRow
          label="What to send here"
          htmlFor={sendId}
          hint="On-call alerts always come through. The bell shows everything."
        >
          <Select
            value={value.send}
            onValueChange={(send) => change({ send: ChannelSendScopeSchema.parse(send) })}
          >
            <SelectTrigger id={sendId}>
              <SelectValue />
            </SelectTrigger>
            <SelectContent>
              <SelectItem value="on-call">On-call alerts only</SelectItem>
              <SelectItem value="everything">On-call alerts and everything you follow</SelectItem>
            </SelectContent>
          </Select>
        </FormRow>
        {value.send === "everything" && (
          <>
            <FormRow label="Minimum importance" htmlFor={importanceId}>
              <Select
                value={value.minImportance}
                onValueChange={(importance) =>
                  change({ minImportance: FollowImportanceSchema.parse(importance) })
                }
              >
                <SelectTrigger id={importanceId}>
                  <SelectValue />
                </SelectTrigger>
                <SelectContent>
                  {IMPORTANCE_OPTIONS.map((option) => (
                    <SelectItem key={option.value} value={option.value}>
                      {option.label}
                    </SelectItem>
                  ))}
                </SelectContent>
              </Select>
            </FormRow>
            <FormRow
              label="Also tell me when it is over"
              htmlFor={recoveriesId}
              inline
            >
              <Toggle
                id={recoveriesId}
                checked={value.includeRecoveries}
                onCheckedChange={(includeRecoveries) => change({ includeRecoveries })}
              />
            </FormRow>
          </>
        )}
      </div>
      {/* Only once something changed: the channel's settings below have their own bar. */}
      {!sameChannelFilter({ a: value, b: filter }) && (
        <SettingsSaveBar
          dirty
          pending={saving}
          onSave={() => void save()}
          onDiscard={() => setDraft(undefined)}
        />
      )}
    </div>
  );
}
