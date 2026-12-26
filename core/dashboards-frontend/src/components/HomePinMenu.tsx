import React, { useState } from "react";
import { Pin, PinOff, Users } from "lucide-react";
import {
  Button,
  DropdownMenuItem,
  MenuList,
  Popover,
  PopoverContent,
  PopoverTrigger,
  toastSuccess,
  useToast,
} from "@checkstack/ui";
import { HOME_MAX_PINS } from "@checkstack/dashboards-common";
import { useHomePins } from "../hooks/useHomePins";
import { addPins, canAddPins, removePin } from "../lib/home-pins";

/**
 * Pin the dashboard on screen to Home: for you, and (holders of the home
 * rule) for everyone who has not pinned their own. Only signed-in users have
 * Home pins, so guests get nothing.
 */
export const HomePinMenu: React.FC<{ dashboardId: string }> = ({ dashboardId }) => {
  const home = useHomePins();
  const toast = useToast();
  const [open, setOpen] = useState(false);
  if (!home.signedIn || home.loading) return null;

  const pinnedForMe = home.pinnedIds.includes(dashboardId);
  const pinnedForAll = home.globalIds.includes(dashboardId);
  const run = (action: () => Promise<void>, ok: string, allowed = true) => {
    setOpen(false);
    if (home.pending || !allowed) return;
    void action().then(
      () => toastSuccess(toast, ok),
      () => {},
    );
  };

  return (
    <Popover open={open} onOpenChange={setOpen}>
      <PopoverTrigger asChild>
        <Button variant="secondary" size="sm" className="gap-1.5">
          <Pin className="h-4 w-4" />
          {pinnedForMe ? "Pinned to home" : "Pin to home"}
        </Button>
      </PopoverTrigger>
      <PopoverContent align="end" className="w-64 p-1">
        <MenuList ariaLabel="Pin to home" onClose={() => setOpen(false)}>
          {pinnedForMe ? (
            <DropdownMenuItem
              icon={<PinOff className="h-4 w-4" />}
              onClick={() =>
                run(
                  () => home.saveMine(removePin({ ids: home.pinnedIds, id: dashboardId })),
                  "Unpinned from your Home",
                )
              }
            >
              {home.canSetGlobal ? "Unpin for me" : "Unpin from home"}
            </DropdownMenuItem>
          ) : (
            <DropdownMenuItem
              icon={<Pin className="h-4 w-4" />}
              description={
                canAddPins({ ids: home.pinnedIds })
                  ? undefined
                  : `Up to ${HOME_MAX_PINS} pins: unpin one first.`
              }
              onClick={() =>
                run(
                  () => home.saveMine(addPins({ ids: home.pinnedIds, add: [dashboardId] })),
                  "Pinned to your Home",
                  canAddPins({ ids: home.pinnedIds }),
                )
              }
            >
              {home.canSetGlobal ? "Only for me" : "Pin to home"}
            </DropdownMenuItem>
          )}
          {home.canSetGlobal &&
            (pinnedForAll ? (
              <DropdownMenuItem
                icon={<Users className="h-4 w-4" />}
                onClick={() =>
                  run(
                    () => home.saveGlobal(removePin({ ids: home.globalIds, id: dashboardId })),
                    "Unpinned for everyone",
                  )
                }
              >
                Unpin for everyone
              </DropdownMenuItem>
            ) : (
              <DropdownMenuItem
                icon={<Users className="h-4 w-4" />}
                description={
                  canAddPins({ ids: home.globalIds })
                    ? undefined
                    : `Up to ${HOME_MAX_PINS} pins: unpin one first.`
                }
                onClick={() =>
                  run(
                    () => home.saveGlobal(addPins({ ids: home.globalIds, add: [dashboardId] })),
                    "Pinned to Home for everyone",
                    canAddPins({ ids: home.globalIds }),
                  )
                }
              >
                For everyone
              </DropdownMenuItem>
            ))}
        </MenuList>
      </PopoverContent>
    </Popover>
  );
};
