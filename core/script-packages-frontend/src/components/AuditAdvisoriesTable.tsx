import React from "react";
import {
  DataTable,
  EmptyState,
  IdText,
  linkClass,
  type ListColumns,
  StatusBadge,
} from "@checkstack/ui";
import {
  AuditSeveritySchema,
  auditSeverityToKind,
  type AuditAdvisory,
} from "@checkstack/script-packages-common";

/**
 * Advisory URLs come from an external registry response; only render them as
 * links when they are plain http(s) so a hostile `javascript:` value is inert.
 */
function isHttpUrl(raw: string | null | undefined): raw is string {
  if (!raw) return false;
  try {
    const { protocol } = new URL(raw);
    return protocol === "http:" || protocol === "https:";
  } catch {
    return false;
  }
}

/** Worst first when sorted by status. */
const SEVERITY_RANK = Object.fromEntries(
  AuditSeveritySchema.options.map((severity, index) => [severity, index]),
);

/** The known security problems of the installed packages, worst first. */
export function AuditAdvisoriesTable({
  advisories,
}: {
  advisories: readonly AuditAdvisory[];
}): React.ReactElement {
  const columns: ListColumns<AuditAdvisory> = {
    name: {
      id: "package",
      text: (advisory) => advisory.packageName,
      description: (advisory) => {
        const title = advisory.title || <IdText value={advisory.advisoryId} />;
        return isHttpUrl(advisory.url) ? (
          <a
            href={advisory.url}
            target="_blank"
            rel="noreferrer"
            className={linkClass}
          >
            {title}
          </a>
        ) : (
          title
        );
      },
    },
    facts: [
      {
        id: "severity",
        header: "Severity",
        priority: "high",
        card: true,
        sortValue: (advisory) => -(SEVERITY_RANK[advisory.severity] ?? 0),
        filterValue: (advisory) => advisory.severity,
        cell: (advisory) => <StatusBadge status={auditSeverityToKind({ severity: advisory.severity })} size="sm" label={advisory.severity} />,
      },
      {
        id: "vulnerableVersions",
        header: "Affected versions",
        priority: "high",
        card: true,
        width: "10rem",
        searchValue: (advisory) => advisory.vulnerableVersions,
        cell: (advisory) => (
          <span className="font-mono">{advisory.vulnerableVersions}</span>
        ),
      },
    ],
  };
  return (
    <DataTable
      noun={{ singular: "advisory", plural: "advisories" }}
      data={[...advisories]}
      columns={columns}
      getRowId={(advisory) => `${advisory.packageName} ${advisory.advisoryId}`}
      defaultSort={{ columnId: "severity", direction: "asc" }}
      surface={false}
      emptyState={
        <EmptyState
          embedded
          title="No known vulnerabilities"
          description="None of the installed packages has a known security problem."
        />
      }
    />
  );
}
