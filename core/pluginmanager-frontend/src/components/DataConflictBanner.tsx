import React from "react";
import { AlertTriangle } from "lucide-react";
import { readyData, usePluginClient } from "@checkstack/frontend-api";
import {
  PluginManagerApi,
  type PluginDataConflict,
} from "@checkstack/pluginmanager-common";
import {
  Alert,
  AlertDescription,
  AlertIcon,
  AlertTitle,
  Button,
} from "@checkstack/ui";

type Choice = "current" | "previous";

/**
 * Asks an administrator which data a renamed plugin should use, when both its
 * old and its new id hold some. Shown on every page to whoever may decide, and
 * gone for everybody once one of them did. Whatever is chosen, the other data
 * stays in the database.
 */
export const DataConflictBanner: React.FC = () => {
  const client = usePluginClient(PluginManagerApi);
  // false-all-clear-safe: the banner only ever adds a question. A failed read
  // claims nothing.
  const conflicts =
    readyData(client.listDataConflicts.useGatedQuery())?.conflicts ?? [];
  const resolve = client.resolveDataConflict.useMutation({
    toast: { ok: "Saved. The other data was kept.", fail: "Could not switch the data" },
  });

  const choose = (conflict: PluginDataConflict, choice: Choice) =>
    resolve.mutate({
      pluginId: conflict.pluginId,
      previousPluginId: conflict.previousPluginId,
      choice,
    });

  if (conflicts.length === 0) return null;
  return (
    <div className="space-y-2 p-3">
      {conflicts.map((conflict) => (
        <Alert
          key={`${conflict.pluginId}/${conflict.previousPluginId}`}
          tone="warning"
        >
          <AlertIcon>
            <AlertTriangle className="h-5 w-5" />
          </AlertIcon>
          <div className="min-w-0 flex-1">
            <AlertTitle>{conflict.title} has two sets of data</AlertTitle>
            <AlertDescription>
              This plugin was renamed, and there is data from before and from
              after the rename. It uses the data from after the rename now.
              Choose what it should use from now on, for everyone. The other
              data stays in the database.
            </AlertDescription>
            <div className="mt-3 flex flex-wrap gap-2">
              <Button
                size="sm"
                disabled={resolve.isPending}
                onClick={() => choose(conflict, "previous")}
              >
                Use the data from before the rename
              </Button>
              <Button
                size="sm"
                variant="secondary"
                disabled={resolve.isPending}
                onClick={() => choose(conflict, "current")}
              >
                Keep the current data
              </Button>
            </div>
          </div>
        </Alert>
      ))}
    </div>
  );
};
