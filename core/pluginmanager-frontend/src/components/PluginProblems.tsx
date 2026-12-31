import React from "react";
import { Alert, AlertContent, Disclosure, standaloneLinkClass } from "@checkstack/ui";
import { PLUGIN_ERRORS_DOC_PATH } from "@checkstack/common";
import type {
  InstalledPlugin,
  PluginFeature,
} from "@checkstack/pluginmanager-common";
import { pluginProblems, type PluginProblem } from "./pluginDisplay.logic";

/** What the server said word for word, and the page that explains the rule. */
export const ProblemReport: React.FC<{
  report: string | undefined;
  code: string | undefined;
}> = ({ report, code }) =>
  report === undefined && code === undefined ? null : (
    <Disclosure label="Details" className="mt-1 text-sm">
      <div className="mt-1 space-y-1 text-xs">
        {report ? (
          <p className="whitespace-pre-line [overflow-wrap:anywhere]">{report}</p>
        ) : undefined}
        {code ? (
          <a
            className={standaloneLinkClass}
            href={`${PLUGIN_ERRORS_DOC_PATH}#${code.toLowerCase()}`}
            target="_blank"
            rel="noreferrer"
          >
            What this means and how to fix it
          </a>
        ) : undefined}
      </div>
    </Disclosure>
  );

/** A problem in words, with the server's own report behind "Details". */
export const PluginProblemAlert: React.FC<{ problem: PluginProblem }> = ({
  problem,
}) => (
  <Alert tone={problem.tone} className="mt-2">
    <AlertContent className="min-w-0 text-sm">
      <strong>{problem.headline}</strong>
      <p className="[overflow-wrap:anywhere]">{problem.reason}</p>
      <ProblemReport report={problem.report} code={problem.code} />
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
        key={`${problem.headline}${problem.report}`}
        problem={problem}
      />
    ))}
  </>
);
