import React, { useState } from "react";
import {
  accessApiRef,
  useApi,
  usePluginClient,
} from "@checkstack/frontend-api";
import { TriageApi } from "@checkstack/triage-common";
import {
  Button,
  DropdownMenuItem,
  MenuList,
  Popover,
  PopoverContent,
  PopoverTrigger,
} from "@checkstack/ui";
import { SNOOZE_PRESETS, snoozePresetLabel, snoozeUntil } from "../logic/snooze.logic";

/**
 * Say that you are handling a system, or that you no longer are (shared, UI-only, PLAN.md M9). The
 * gate is derived from the contract (the operate rule "Acknowledge problems" plus
 * `parent` READ on the system), so a user who may not acknowledge never
 * sees the button.
 */
export const AcknowledgeButton: React.FC<{
  systemId: string;
  acknowledged: boolean;
}> = ({ systemId, acknowledged }) => {
  const client = usePluginClient(TriageApi);
  const acknowledge = client.acknowledgeSystem.useGatedMutation({
    toast: { fail: "Could not acknowledge" },
    gateInput: { systemId },
  });
  const unacknowledge = client.unacknowledgeSystem.useGatedMutation({
    toast: { fail: "Could not change who is handling it" },
    gateInput: { systemId },
  });

  if (acknowledged) {
    if (!unacknowledge.allowed) return null;
    return (
      <Button
        variant="secondary"
        size="sm"
        disabled={unacknowledge.isPending}
        onClick={() => unacknowledge.mutate({ systemId })}
      >
        Stop handling it
      </Button>
    );
  }
  if (!acknowledge.allowed) return null;
  return (
    <Button
      variant="secondary"
      size="sm"
      data-triage-action="acknowledge"
      disabled={acknowledge.isPending}
      onClick={() => acknowledge.mutate({ systemId })}
    >
      Acknowledge
    </Button>
  );
};

/**
 * "Remind me later", a personal snooze (1 h / 4 h / 24 h / until tomorrow 9:00). Hides the system
 * from the caller's own Home and badge; it returns early if it gets worse.
 */
export const SnoozeMenu: React.FC<{
  systemId: string;
  systemName: string;
  snoozed: boolean;
}> = ({ systemId, systemName, snoozed }) => {
  const client = usePluginClient(TriageApi);
  // Snooze is per-person state: a guest (anonymous visitor who may see issues)
  // has no Home to hide a system from.
  const { isAuthenticated } = useApi(accessApiRef).useIsAuthenticated();
  const [open, setOpen] = useState(false);
  const snooze = client.snoozeSystem.useGatedMutation({
    toast: { fail: "Could not hide the system" },
    gateInput: { systemId },
  });
  const unsnooze = client.unsnoozeSystem.useGatedMutation({
    toast: { fail: "Could not show the system again" },
    gateInput: { systemId },
  });

  if (!isAuthenticated) return null;
  if (snoozed) {
    if (!unsnooze.allowed) return null;
    return (
      <Button
        variant="secondary"
        size="sm"
        disabled={unsnooze.isPending}
        onClick={() => unsnooze.mutate({ systemId })}
      >
        Show it again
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
          data-triage-action="snooze"
          disabled={snooze.isPending}
          aria-label={`Remind me later about ${systemName}`}
        >
          Remind me later
        </Button>
      </PopoverTrigger>
      <PopoverContent className="w-52 p-1">
        <p className="px-2 py-1.5 text-xs text-muted-foreground">
          Hide it from your Home for
        </p>
        <MenuList ariaLabel={`Remind me later about ${systemName}`} onClose={() => setOpen(false)}>
            {SNOOZE_PRESETS.map((preset) => (
              <DropdownMenuItem
                key={preset}
                dense
                onClick={() =>
                  snooze.mutate({
                    systemId,
                    until: snoozeUntil({
                      preset,
                      now: new Date(),
                    }).toISOString(),
                  })
                }
              >
                {snoozePresetLabel({ preset, now: new Date() })}
              </DropdownMenuItem>
            ))}
        </MenuList>
      </PopoverContent>
    </Popover>
  );
};
