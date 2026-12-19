import React from "react";
import {
  useFormHost,
} from "@checkstack/ui";
import type { FieldRendererProps } from "@checkstack/frontend-api";
import type { BrowserStep } from "@checkstack/healthcheck-browser-common";
import { useSecretNames } from "@checkstack/secrets-frontend";
import { BrowserStepsEditor } from "./BrowserStepsEditor";

const EMPTY_ENV: Readonly<Record<string, string>> = {};

function asEnvMapping(value: unknown): Readonly<Record<string, string>> {
  if (typeof value !== "object" || value === null || Array.isArray(value)) return EMPTY_ENV;
  const entries = Object.entries(value).filter(
    (entry): entry is [string, string] => typeof entry[1] === "string",
  );
  return Object.fromEntries(entries);
}

/**
 * The `browserSteps` field renderer: the check's steps, edited as cards. It
 * reads the sibling `secretEnv` mapping and writes it together with the steps
 * (binding a secret changes both in one edit), and takes Test now and the
 * "this server has no browser" reason from the host (the health-check editor).
 */
export const BrowserStepsField: React.FC<FieldRendererProps<BrowserStep[]>> = ({
  value,
  onChange,
  issues,
  formValues,
  hostValues,
  onFormValuesChange,
  disabled,
}) => {
  const host = useFormHost();
  const { secretNames } = useSecretNames();
  const secretEnv = asEnvMapping(formValues.secretEnv);
  return (
    <BrowserStepsEditor
      steps={value}
      secretEnv={secretEnv}
      secretNames={secretNames}
      issues={issues}
      device={hostValues.device}
      itemId={host.item?.id ?? "item"}
      {...(host.item?.test ? { test: host.item.test } : {})}
      {...(host.item?.unavailableReason ? { unavailableReason: host.item.unavailableReason } : {})}
      {...(disabled ? { disabled } : {})}
      onEdit={({ steps, secretEnv: nextEnv }) => {
        if (nextEnv !== undefined && onFormValuesChange) {
          onFormValuesChange({ steps, secretEnv: nextEnv });
        } else {
          onChange(steps);
        }
      }}
    />
  );
};
