import React, { useState } from "react";
import {
  accessApiRef,
  useApi,
  usePluginClient,
} from "@checkstack/frontend-api";
import { TriageApi } from "@checkstack/triage-common";
import {
  Button,
  Popover,
  PopoverContent,
  PopoverTrigger,
  toastError,
  useToast,
} from "@checkstack/ui";
import { SNOOZE_PRESETS, snoozeUntil } from "../logic/snooze.logic";

/**
 * Acknowledge / un-acknowledge a system (shared, UI-only, PLAN.md M9). The
 * gate is derived from the contract (the operate rule "Acknowledge issues" plus
 * `parentScope` READ on the system), so a user who may not acknowledge never
 * sees the button.
 */
export const AcknowledgeButton: React.FC<{
  systemId: string;
  acknowledged: boolean;
}> = ({ systemId, acknowledged }) => {
  const client = usePluginClient(TriageApi);
  const toast = useToast();
  const acknowledge = client.acknowledgeSystem.useGatedMutation({
    gateInput: { systemId },
    onError: (error) => toastError(toast, "Could not acknowledge", error),
  });
  const unacknowledge = client.unacknowledgeSystem.useGatedMutation({
    gateInput: { systemId },
    onError: (error) =>
      toastError(toast, "Could not remove the acknowledgement", error),
  });

  if (acknowledged) {
    if (!unacknowledge.allowed) return null;
    return (
      <Button
        variant="ghost"
        size="sm"
        disabled={unacknowledge.isPending}
        onClick={() => unacknowledge.mutate({ systemId })}
      >
        Unacknowledge
      </Button>
    );
  }
  if (!acknowledge.allowed) return null;
  return (
    <Button
      variant="secondary"
      size="sm"
      disabled={acknowledge.isPending}
      onClick={() => acknowledge.mutate({ systemId })}
    >
      Acknowledge
    </Button>
  );
};

/**
 * Personal snooze (1 h / 4 h / 24 h / until tomorrow 9:00). Hides the system
 * from the caller's own Home and badge; it returns early if it gets worse.
 */
export const SnoozeMenu: React.FC<{
  systemId: string;
  systemName: string;
  snoozed: boolean;
}> = ({ systemId, systemName, snoozed }) => {
  const client = usePluginClient(TriageApi);
  const toast = useToast();
  // Snooze is per-person state: a guest (anonymous visitor who may see issues)
  // has no Home to hide a system from.
  const { isAuthenticated } = useApi(accessApiRef).useIsAuthenticated();
  const [open, setOpen] = useState(false);
  const snooze = client.snoozeSystem.useGatedMutation({
    onError: (error) => toastError(toast, "Could not snooze", error),
  });
  const unsnooze = client.unsnoozeSystem.useGatedMutation({
    onError: (error) => toastError(toast, "Could not end the snooze", error),
  });

  if (!isAuthenticated) return null;
  if (snoozed) {
    if (!unsnooze.allowed) return null;
    return (
      <Button
        variant="ghost"
        size="sm"
        disabled={unsnooze.isPending}
        onClick={() => unsnooze.mutate({ systemId })}
      >
        Unsnooze
      </Button>
    );
  }
  if (!snooze.allowed) return null;
  return (
    <Popover open={open} onOpenChange={setOpen}>
      <PopoverTrigger asChild>
        <Button
          variant="secondary"
          size="sm"
          disabled={snooze.isPending}
          aria-label={`Snooze ${systemName}`}
        >
          Snooze
        </Button>
      </PopoverTrigger>
      <PopoverContent className="w-52 p-1">
        <p className="px-2 py-1.5 text-xs text-muted-foreground">
          Hide from your Home for
        </p>
        <div role="menu" aria-label={`Snooze ${systemName}`}>
          {SNOOZE_PRESETS.map((preset) => (
            <button
              key={preset.id}
              type="button"
              role="menuitem"
              className="flex h-8 w-full items-center rounded px-2 text-left text-sm text-foreground hover:bg-hover focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
              onClick={() => {
                setOpen(false);
                snooze.mutate({
                  systemId,
                  until: snoozeUntil({
                    preset: preset.id,
                    now: new Date(),
                  }).toISOString(),
                });
              }}
            >
              {preset.label}
            </button>
          ))}
        </div>
      </PopoverContent>
    </Popover>
  );
};
