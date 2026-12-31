import React from "react";
import { countLabel } from "@checkstack/common";
import type { Automation } from "@checkstack/automation-common";
import { Alert, AlertDescription, Button, DateTimeText } from "@checkstack/ui";

/**
 * Says that the automation turned events away because it was busy. They leave
 * no run of their own, so without this a person cannot tell why nothing ran.
 */
export function SkippedEventsNotice({
  skippedEvents: { count, lastAt },
  onShowSetting,
}: {
  skippedEvents: NonNullable<Automation["skippedEvents"]>;
  onShowSetting: () => void;
}): React.ReactElement {
  return (
    <Alert tone="info" className="mb-2">
      <AlertDescription>
        Skipped {countLabel({ count, singular: "event" })} while a run was
        active, last at <DateTimeText value={lastAt} mode="datetime" />. See{" "}
        <Button type="button" variant="link" size="inline" onClick={onShowSetting}>
          If it is already running
        </Button>
        .
      </AlertDescription>
    </Alert>
  );
}
