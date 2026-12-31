import { useMemo } from "react";
import { Checkbox, SegmentedControl, Label } from "@checkstack/ui";
import { readyData, usePluginClient } from "@checkstack/frontend-api";
import {
  NotificationApi,
  type FollowSetting,
  type FollowSubject,
} from "@checkstack/notification-common";
import {
  environmentChoiceOf,
  stillReachesLines,
  toggleEnvironment,
  withEnvironments,
  type EnvironmentChoice,
  type FollowEnvironmentOption,
} from "./followEnvironments.logic";

const SCOPE_OPTIONS: Array<{ value: "all" | "only"; label: string }> = [
  { value: "all", label: "All" },
  { value: "only", label: "Only" },
];

/**
 * The Environments part of the follow menu: All / Only some, plus "Also
 * problems not tied to an environment". A narrowed follow does not cover
 * the other environments; it does not mute them, so the section says which
 * left-out environments still reach the user through a broader follow.
 */
export function FollowEnvironmentsSection({
  subject,
  direct,
  environments,
  open,
  disabled,
  onChange,
}: {
  subject: FollowSubject;
  direct: FollowSetting;
  environments: readonly FollowEnvironmentOption[];
  /** Only ask for the per-environment answer while the menu is open. */
  open: boolean;
  disabled: boolean;
  onChange: (setting: FollowSetting) => void;
}) {
  const client = usePluginClient(NotificationApi);
  const environmentIds = useMemo(() => environments.map((e) => e.id), [environments]);
  // A hint only: without a readable answer the lines omit what is inherited.
  const data = readyData(client.getFollowStates.useGatedQuery(
    { items: [{ ...subject, environmentIds }] },
    { enabled: open, staleTime: 30_000 },
  ));
  const choice = environmentChoiceOf({ direct });
  const set = (next: EnvironmentChoice) => onChange(withEnvironments({ direct, choice: next }));
  const lines = stillReachesLines({
    choice,
    environments,
    inherited: data?.[0]?.inheritedByEnvironment,
  });
  const only = choice.environmentIds !== null;

  return (
    <div className="border-t border-border px-4 py-3" data-testid="follow-environments">
      <p className="mb-1.5 text-xs font-medium text-muted-foreground">Environments</p>
      <SegmentedControl
        value={only ? "only" : "all"}
        options={SCOPE_OPTIONS}
        onValueChange={(value: "all" | "only") =>
          set(
            value === "all"
              ? { environmentIds: null, includeUnscoped: true }
              : { ...choice, environmentIds: [environments[0]?.id ?? ""].filter(Boolean) },
          )
        }
        size="sm"
        ariaLabel="Environments"
      />
      {only && (
        <ul className="mt-2 space-y-1">
          {environments.map((environment) => {
            const checked = choice.environmentIds?.includes(environment.id) ?? false;
            const last = checked && (choice.environmentIds?.length ?? 0) === 1;
            return (
              <li key={environment.id}>
                <Label className="font-normal leading-normal flex items-center gap-2 text-sm">
                  <Checkbox
                    checked={checked}
                    disabled={disabled || last}
                    onCheckedChange={(on: boolean) =>
                      set(toggleEnvironment({ choice, environmentId: environment.id, on }))
                    }
                  />
                  <span className="truncate">{environment.label}</span>
                </Label>
              </li>
            );
          })}
          <li className="pt-1">
            <Label className="font-normal leading-normal flex items-center gap-2 text-sm">
              <Checkbox
                checked={choice.includeUnscoped}
                disabled={disabled}
                onCheckedChange={(on: boolean) => set({ ...choice, includeUnscoped: on })}
              />
              <span>Also problems not tied to an environment</span>
            </Label>
          </li>
        </ul>
      )}
      <p className="mt-2 text-xs text-muted-foreground">
        You&apos;ll be notified about the environments you pick here. This doesn&apos;t stop other
        environments: if you also follow something broader (like Everything), those still reach
        you. To stop an environment, mute it.
      </p>
      {lines.map((line) => (
        <p key={line} className="mt-1 text-xs text-foreground">
          {line}
        </p>
      ))}
    </div>
  );
}
