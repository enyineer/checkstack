import React from "react";
import type { AssistantDetails } from "@checkstack/voice-common";
import { CopyButton, Disclosure, FactList, Panel } from "@checkstack/ui";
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
        <FactList
          size="sm"
          layout="stacked"
          facts={detailRows({ details }).map(({ label, value }, index) => ({
            key: String(index),
            label: <span className="font-medium text-foreground">{label}</span>,
            value: (
              <span className="whitespace-pre-wrap text-muted-foreground [overflow-wrap:anywhere]">
                {value}
              </span>
            ),
          }))}
        />
      </Panel>
    </Disclosure>
  );
}
