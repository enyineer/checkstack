import React from "react";
import { Alert, AlertContent, linkClass } from "@checkstack/ui";
import { PLUGIN_ERRORS_DOC_PATH } from "@checkstack/common";
import type {
  InstalledPlugin,
  PluginFeature,
} from "@checkstack/pluginmanager-common";
import { codeIn, pluginProblems, type PluginProblem } from "./pluginDisplay.logic";

/** A problem in the platform's own words, with a link to the rule behind it. */
export const PluginProblemAlert: React.FC<{ problem: PluginProblem }> = ({
  problem,
}) => (
  <Alert tone={problem.tone} className="mt-2">
    <AlertContent className="min-w-0 text-sm">
      <strong>{problem.headline}</strong>
      <p className="break-words">{problem.message}</p>
      {problem.code ? (
        <a
          className={linkClass}
          href={`${PLUGIN_ERRORS_DOC_PATH}#${problem.code.toLowerCase()}`}
          target="_blank"
          rel="noreferrer"
        >
          What {problem.code} means
        </a>
      ) : undefined}
    </AlertContent>
  </Alert>
);

/** Why an installed plugin does not run, or runs with a warning. */
export const PluginProblems: React.FC<{
  feature: PluginFeature<InstalledPlugin>;
}> = ({ feature }) => (
  <>
    {pluginProblems(feature).map((problem) => (
      <PluginProblemAlert
        key={`${problem.headline}${problem.message}`}
        problem={problem}
      />
    ))}
  </>
);

/** A failed preview or install: it stays on the page, unlike a toast. */
export const InstallFailure: React.FC<{ headline: string; message: string }> = ({
  headline,
  message,
}) => (
  <PluginProblemAlert
    problem={{ tone: "danger", headline, message, code: codeIn(message) }}
  />
);
