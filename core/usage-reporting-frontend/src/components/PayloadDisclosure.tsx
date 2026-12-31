import React, { useState } from "react";
import { Disclosure } from "@checkstack/ui";
import type { ReportLevel } from "@checkstack/usage-reporting-common";
import { ReportPreview } from "./ReportPreview";

/**
 * "See exactly what would be sent": an expandable, read-only view of the
 * report for `level`. The preview is only requested once it is expanded.
 */
export function PayloadDisclosure({
  level,
}: {
  /** `undefined` (nothing chosen yet) disables the disclosure. */
  level: ReportLevel | undefined;
}): React.ReactElement {
  const [open, setOpen] = useState(false);

  return (
    <Disclosure
      label="See exactly what would be sent"
      summary={level === undefined ? "(choose what to share first)" : undefined}
      open={open && level !== undefined}
      onOpenChange={(next) => {
        if (level !== undefined) setOpen(next);
      }}
      className="space-y-2"
    >
      {level !== undefined && <ReportPreview level={level} />}
    </Disclosure>
  );
}
