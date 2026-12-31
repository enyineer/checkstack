import React from "react";
import type { AssistantDetails } from "@checkstack/voice-common";
import { CopyButton, Disclosure, Panel } from "@checkstack/ui";
import { detailRows, detailsText } from "../assistant-details.logic";

/**
 * "Details" of one assistant turn: model, requests, lookups, what the model
 * wrote and why it was not spoken. The values are untrusted model and provider
 * output, rendered as plain text only.
 */
export function AssistantDetailsView({
  details,
}: {
  details: AssistantDetails;
}): React.ReactElement {
  return (
    <Disclosure label="Details">
      <Panel className="mt-1 space-y-2 text-xs">
        <div className="flex justify-end">
          <CopyButton
            value={detailsText({ details })}
            noun="Details"
            text="Copy details"
          />
        </div>
        <dl className="space-y-1.5">
          {detailRows({ details }).map(({ label, value }, index) => (
            <div key={index}>
              <dt className="font-medium text-foreground">{label}</dt>
              <dd className="whitespace-pre-wrap break-words text-muted-foreground [overflow-wrap:anywhere]">
                {value}
              </dd>
            </div>
          ))}
        </dl>
      </Panel>
    </Disclosure>
  );
}
