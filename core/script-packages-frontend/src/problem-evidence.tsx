import { defineProblemEvidenceRenderer } from "@checkstack/problems-common";
import { EvidenceFacts } from "@checkstack/problems-frontend";
import { scriptPackageVulnerabilityProblem } from "@checkstack/script-packages-common";

/** "Script package vulnerability" evidence: the package and its advisory. */
export const scriptPackageVulnerabilityEvidence = defineProblemEvidenceRenderer(
  scriptPackageVulnerabilityProblem,
  ({ evidence }) => (
    <EvidenceFacts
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
            <a href={evidence.url} target="_blank" rel="noreferrer" className="underline">
              {evidence.title || evidence.advisoryId}
            </a>
          ) : (
            evidence.title || evidence.advisoryId
          ),
        },
        { label: "Severity", value: evidence.advisorySeverity },
        evidence.cvssScore !== null && { label: "CVSS", value: evidence.cvssScore },
        evidence.vulnerableVersions !== "" && {
          label: "Affected versions",
          value: <code className="text-xs">{evidence.vulnerableVersions}</code>,
        },
      ]}
    />
  ),
);
