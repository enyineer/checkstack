import React from "react";
import { AlertTriangle } from "lucide-react";
import { countLabel } from "@checkstack/common";
import type { PolicyWarning } from "@checkstack/oncall-common";
import {
  Alert,
  AlertContent,
  AlertDescription,
  AlertIcon,
  AlertTitle,
} from "@checkstack/ui";

/** The people one kind of warning is about, by name. */
export const PeopleWarnings: React.FC<{
  warnings: PolicyWarning[];
  /** Follows the number of people. */
  title: string;
  description: string;
}> = ({ warnings, title, description }) =>
  warnings.length > 0 ? (
    <Alert tone="warning" role="status">
      <AlertIcon>
        <AlertTriangle />
      </AlertIcon>
      <AlertContent>
        <AlertTitle>
          {`${countLabel({ count: warnings.length, singular: "person", plural: "people" })} ${title}`}
        </AlertTitle>
        <AlertDescription>{description}</AlertDescription>
        <ul className="mt-1 list-disc pl-5 text-sm">
          {warnings.map((warning) => (
            <li key={warning.userId} className="break-words">
              {warning.name ?? "Unknown person"}
            </li>
          ))}
        </ul>
      </AlertContent>
    </Alert>
  ) : null;

/** The people an alert reaches only while they look at the app. */
export const UnreachablePeople: React.FC<{ warnings: PolicyWarning[] }> = ({
  warnings,
}) => (
  <PeopleWarnings
    warnings={warnings.filter((w) => w.kind === "no-alert-channel")}
    title="can only be reached in the app"
    description="They have no working notification channel outside Checkstack, so an alert at night goes unnoticed. Ask them to set one up in their notification settings."
  />
);
