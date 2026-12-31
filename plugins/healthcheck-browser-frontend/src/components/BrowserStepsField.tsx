import React from "react";
import type { FieldRendererProps } from "@checkstack/frontend-api";
import { useCollectorEditorHost } from "@checkstack/healthcheck-common";
import type { BrowserStep } from "@checkstack/healthcheck-browser-common";
import { clientIssues } from "../logic/step-issues.logic";
import { BrowserStepsEditor } from "./BrowserStepsEditor";

const EMPTY_ENV: Readonly<Record<string, string>> = {};
const EMPTY_STEPS: readonly BrowserStep[] = [];

function asEnvMapping(value: unknown): Readonly<Record<string, string>> {
  if (typeof value !== "object" || value === null || Array.isArray(value)) return EMPTY_ENV;
  const entries = Object.entries(value).filter(
    (entry): entry is [string, string] => typeof entry[1] === "string",
  );
  return Object.fromEntries(entries);
}

function milliseconds(value: unknown): number | undefined {
  return typeof value === "number" ? value : undefined;
}

/**
 * The `healthcheck-browser.steps` field renderer: the check's steps, edited as cards. It
 * reads the sibling `secretEnv` mapping and writes it together with the steps
 * (binding a secret changes both in one edit), takes the stored secret names
 * and the template completion from the form, tells the form what only the
 * editor can see (references to later steps, secrets nothing binds) so Save is
 * blocked until it is fixed, and takes Test now and the "this server has no
 * browser" reason from the health check editor.
 */
export const BrowserStepsField: React.FC<FieldRendererProps<BrowserStep[]>> = ({
  value,
  onChange,
  onFormChange,
  issues,
  formValues,
  hostValues,
  secretNames,
  completionProvider,
  reportIssues,
  disabled,
}) => {
  const host = useCollectorEditorHost();
  const secretEnv = asEnvMapping(formValues.secretEnv);
  const ownIssues = React.useMemo(
    () => clientIssues({ steps: value ?? EMPTY_STEPS, secretEnv }),
    [value, secretEnv],
  );
  // `ownIssues` is a new array every edit; the form ignores a repeat.
  React.useEffect(() => {
    reportIssues?.(ownIssues);
  }, [reportIssues, ownIssues]);
  React.useEffect(
    () => () => {
      reportIssues?.([]);
    },
    [reportIssues],
  );
  return (
    <BrowserStepsEditor
      steps={value}
      secretEnv={secretEnv}
      secretNames={secretNames}
      issues={issues}
      device={hostValues.device}
      limits={{ check: milliseconds(hostValues.timeout), step: milliseconds(hostValues.stepTimeoutMs) }}
      itemId={host?.entryId ?? "item"}
      {...(host?.test ? { test: host.test } : {})}
      {...(host?.unavailableReason ? { unavailableReason: host.unavailableReason } : {})}
      {...(completionProvider ? { hostCompletion: completionProvider } : {})}
      {...(disabled ? { disabled } : {})}
      onEdit={({ steps, secretEnv: nextEnv }) => {
        if (nextEnv !== undefined && onFormChange) {
          onFormChange({ patch: { steps, secretEnv: nextEnv } });
        } else {
          onChange(steps);
        }
      }}
    />
  );
};
