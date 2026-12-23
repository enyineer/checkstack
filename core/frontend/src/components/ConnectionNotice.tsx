import React, { useEffect, useState } from "react";
import { CloudOff } from "lucide-react";
import { userFacingError } from "@checkstack/common";
import { Button, Panel } from "@checkstack/ui";
import { BOOT_SHELL_Z_INDEX } from "../boot/boot-shell";

/** When the loading frame starts to talk, counted from the moment it appears. */
export const STILL_LOADING_AFTER_MS = 3000;
export const NOT_REACHED_AFTER_MS = 5000;

/**
 * Above the boot frame it speaks over, which covers everything else
 * (`BOOT_SHELL_Z_INDEX`).
 */
const NOTICE_LAYER = { zIndex: BOOT_SHELL_Z_INDEX + 1 };

/** Whether `ms` have passed since the component appeared. */
function useElapsed(ms: number): boolean {
  const [elapsed, setElapsed] = useState(false);
  useEffect(() => {
    const timer = setTimeout(() => setElapsed(true), ms);
    return () => clearTimeout(timer);
  }, [ms]);
  return elapsed;
}

function failureText({
  publicPage,
  serverFault,
}: {
  publicPage: boolean;
  serverFault: boolean;
}): string {
  if (publicPage) return "This status page is not available right now. Trying again...";
  return serverFault
    ? "Something went wrong on the server. Trying again..."
    : "Checkstack cannot be reached. Trying again...";
}

/**
 * The words over the loading frame of the whole app. Nothing for three seconds,
 * then "Still loading...", and after five seconds, once a request has failed,
 * what is wrong and a way to try again at once. The app keeps trying by itself
 * all the time.
 */
export function ConnectionNotice({
  error,
  onRetry,
  publicPage = false,
}: {
  /** Why the app cannot start yet. Omit it while nothing has failed. */
  error?: Error;
  onRetry?: () => void;
  /** A public status page: its readers do not know what Checkstack is. */
  publicPage?: boolean;
}): React.ReactElement {
  const slow = useElapsed(STILL_LOADING_AFTER_MS);
  const late = useElapsed(NOT_REACHED_AFTER_MS);
  const failed = late && error !== undefined;
  const serverFault = error !== undefined && userFacingError({ error }).kind === "server";
  return (
    <div
      role="status"
      style={NOTICE_LAYER}
      className="pointer-events-none fixed inset-0 flex items-center justify-center p-4"
    >
      {failed ? (
        <Panel
          padding="lg"
          className="pointer-events-auto flex w-full max-w-sm flex-col items-center gap-3 text-center"
        >
          <CloudOff aria-hidden className="size-6 text-muted-foreground" />
          <p className="text-sm font-medium text-foreground">
            {failureText({ publicPage, serverFault })}
          </p>
          {onRetry && (
            <Button variant="secondary" size="sm" onClick={onRetry}>
              Try again now
            </Button>
          )}
        </Panel>
      ) : slow ? (
        <Panel className="text-sm text-muted-foreground">Still loading...</Panel>
      ) : null}
    </div>
  );
}
