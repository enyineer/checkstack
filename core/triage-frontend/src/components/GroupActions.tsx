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
  MenuCloseContext,
  Popover,
  PopoverContent,
  PopoverTrigger,
} from "@checkstack/ui";
import { SNOOZE_PRESETS, snoozeUntil } from "../logic/snooze.logic";

/**
 * Acknowledge / un-acknowledge a system (shared, UI-only, PLAN.md M9). The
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
    toast: { fail: "Could not remove the acknowledgement" },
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
        Unacknowledge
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
 * Personal snooze (1 h / 4 h / 24 h / until tomorrow 9:00). Hides the system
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
    toast: { fail: "Could not snooze" },
    gateInput: { systemId },
  });
  const unsnooze = client.unsnoozeSystem.useGatedMutation({
    toast: { fail: "Could not end the snooze" },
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
          data-triage-action="snooze"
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
          <MenuCloseContext.Provider value={{ onClose: () => setOpen(false) }}>
            {SNOOZE_PRESETS.map((preset) => (
              <DropdownMenuItem
                key={preset.id}
                dense
                onClick={() =>
                  snooze.mutate({
                    systemId,
                    until: snoozeUntil({
                      preset: preset.id,
                      now: new Date(),
                    }).toISOString(),
                  })
                }
              >
                {preset.label}
              </DropdownMenuItem>
            ))}
          </MenuCloseContext.Provider>
        </div>
      </PopoverContent>
    </Popover>
  );
};
