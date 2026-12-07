/**
 * Porcelain status mappers for this package's domain vocabularies
 * (see `@checkstack/common` `status.ts` and the status-model docs page).
 * Pure and exhaustive: each table is typed against the domain enum, so a
 * new enum value fails to compile until it is mapped.
 */
import type { StatusOrNeutral } from "@checkstack/common";
import type { AuditSeverity, HostSyncStatus, InstallStatus, MigrationStatus } from "./schemas";

const INSTALL_STATUS_KIND: Readonly<Record<InstallStatus, StatusOrNeutral>> = {
  ready: "up",
  error: "down",
  installing: "neutral",
  idle: "neutral",
};

/**
 * Script-package install status.
 */
export function installStatusToKind({ status }: { status: InstallStatus }): StatusOrNeutral {
  return INSTALL_STATUS_KIND[status];
}

const MIGRATION_STATUS_KIND: Readonly<Record<MigrationStatus, StatusOrNeutral>> = {
  completed: "up",
  error: "down",
  migrating: "neutral",
  idle: "neutral",
};

/**
 * Script-package storage migration status.
 */
export function migrationStatusToKind({ status }: { status: MigrationStatus }): StatusOrNeutral {
  return MIGRATION_STATUS_KIND[status];
}

const HOST_SYNC_STATUS_KIND: Readonly<Record<HostSyncStatus, StatusOrNeutral>> = {
  ready: "up",
  error: "down",
  pending: "neutral",
  syncing: "neutral",
};

/**
 * Script-package host sync status.
 */
export function hostSyncStatusToKind({ status }: { status: HostSyncStatus }): StatusOrNeutral {
  return HOST_SYNC_STATUS_KIND[status];
}

const AUDIT_SEVERITY_KIND: Readonly<Record<AuditSeverity, StatusOrNeutral>> = {
  critical: "down",
  high: "degraded",
  moderate: "neutral",
  low: "neutral",
};

/**
 * A dependency-audit finding's severity.
 */
export function auditSeverityToKind({ severity }: { severity: AuditSeverity }): StatusOrNeutral {
  return AUDIT_SEVERITY_KIND[severity];
}
