import { extensionScope } from "@checkstack/frontend-api";
import { pluginMetadata } from "@checkstack/script-packages-common";
import { defineProblemEvidenceRenderer } from "@checkstack/problems-common";
import { FactList, IdText, standaloneLinkClass } from "@checkstack/ui";
import { scriptPackageVulnerabilityProblem } from "@checkstack/script-packages-common";
import { AUDIT_SEVERITY_LABELS } from "@checkstack/script-packages-common";

const scope = extensionScope({ plugin: pluginMetadata });

/** "Script package vulnerability" evidence: the package and its advisory. */
export const scriptPackageVulnerabilityEvidence = defineProblemEvidenceRenderer(
  {
    scope,
    kind: scriptPackageVulnerabilityProblem,
    component: ({ evidence }) => (
      <FactList
        facts={[
          {
            label: "Package",
            value: evidence.installedVersion
              ? `${evidence.packageName}@${evidence.installedVersion}`
              : evidence.packageName,
          },
          {
            label: "Advisory",
            value: evidence.url ? (
              <a
                href={evidence.url}
                target="_blank"
                rel="noreferrer"
                className={standaloneLinkClass}
              >
                {evidence.title || <IdText value={evidence.advisoryId} />}
              </a>
            ) : (
              evidence.title || <IdText value={evidence.advisoryId} />
            ),
          },
          { label: "Severity", value: AUDIT_SEVERITY_LABELS[evidence.advisorySeverity] },
          evidence.cvssScore !== null && {
            label: "CVSS",
            value: evidence.cvssScore,
          },
          evidence.vulnerableVersions !== "" && {
            label: "Affected versions",
            value: (
              <code className="text-xs">{evidence.vulnerableVersions}</code>
            ),
          },
        ]}
      />
    ),
  },
);
