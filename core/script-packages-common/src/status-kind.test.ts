import { describe, expect, it } from "bun:test";
import { statusOrNeutralSchema } from "@checkstack/common";
import {
  installStatusToKind,
  migrationStatusToKind,
  hostSyncStatusToKind,
  auditSeverityToKind,
} from "./status-kind";
import {
  InstallStatusSchema,
  MigrationStatusSchema,
  HostSyncStatusSchema,
  AuditSeveritySchema,
} from ".";

describe("installStatusToKind", () => {
  it("maps every value to a status kind or neutral", () => {
    for (const value of InstallStatusSchema.options) {
      const kind = installStatusToKind({ status: value });
      expect(statusOrNeutralSchema.safeParse(kind).success).toBe(true);
    }
  });

  const expected = {"ready": "up", "error": "down", "installing": "neutral", "idle": "neutral"} as const;
  for (const [value, kind] of Object.entries(expected)) {
    it(`${value} -> ${kind}`, () => {
      expect(installStatusToKind({ status: value as keyof typeof expected })).toBe(kind);
    });
  }
});

describe("migrationStatusToKind", () => {
  it("maps every value to a status kind or neutral", () => {
    for (const value of MigrationStatusSchema.options) {
      const kind = migrationStatusToKind({ status: value });
      expect(statusOrNeutralSchema.safeParse(kind).success).toBe(true);
    }
  });

  const expected = {"completed": "up", "error": "down", "migrating": "neutral", "idle": "neutral"} as const;
  for (const [value, kind] of Object.entries(expected)) {
    it(`${value} -> ${kind}`, () => {
      expect(migrationStatusToKind({ status: value as keyof typeof expected })).toBe(kind);
    });
  }
});

describe("hostSyncStatusToKind", () => {
  it("maps every value to a status kind or neutral", () => {
    for (const value of HostSyncStatusSchema.options) {
      const kind = hostSyncStatusToKind({ status: value });
      expect(statusOrNeutralSchema.safeParse(kind).success).toBe(true);
    }
  });

  const expected = {"ready": "up", "error": "down", "pending": "neutral", "syncing": "neutral"} as const;
  for (const [value, kind] of Object.entries(expected)) {
    it(`${value} -> ${kind}`, () => {
      expect(hostSyncStatusToKind({ status: value as keyof typeof expected })).toBe(kind);
    });
  }
});

describe("auditSeverityToKind", () => {
  it("maps every value to a status kind or neutral", () => {
    for (const value of AuditSeveritySchema.options) {
      const kind = auditSeverityToKind({ severity: value });
      expect(statusOrNeutralSchema.safeParse(kind).success).toBe(true);
    }
  });

  const expected = {"critical": "down", "high": "degraded", "moderate": "neutral", "low": "neutral"} as const;
  for (const [value, kind] of Object.entries(expected)) {
    it(`${value} -> ${kind}`, () => {
      expect(auditSeverityToKind({ severity: value as keyof typeof expected })).toBe(kind);
    });
  }
});
